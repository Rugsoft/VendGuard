<?php

declare(strict_types=1);

namespace VendGuard\Infrastructure\Repository;

use DateTimeImmutable;
use DateTimeZone;
use PDO;
use VendGuard\Application\DTO\SiteServiceHistoryFilterDto;
use VendGuard\Core\Domain\Repository\SiteServiceHistoryRepositoryInterface;

/**
 * PdoSiteServiceHistoryRepository
 *
 * Implementación PostgreSQL de solo lectura del Archivo Histórico de
 * Actuaciones, SLA y Albaranes A4 en el Portal de Sede (Módulo 43; `RF-01.1`,
 * `RF-01.2`, `RF-02`, `RF-03.1`, `RF-04.1`, `RNF-01`, `RNF-02`, `D1`–`D3`,
 * `D6`, `C1`, `C2`, `Q1`, `Q4`, `QA-1`, `QA-2`, `QA-4`, Art. II, Art. III,
 * Art. IV).
 *
 * **Cero DDL.** Ninguna consulta escribe, crea, altera ni indexa: las 61 tablas,
 * los 67 tipos `ENUM` y las 38 migraciones quedan intactas (`RNF-01`, Art. IV).
 *
 * **Reglas materializadas en SQL.**
 *
 *   - Universo: `i.status IN ('RESOLVED','CLOSED','CANCELLED')`, con
 *     `i.deleted_at IS NULL` en todas las consultas (`D1`, `QA-4`).
 *   - Inclusión de correctivas derivadas de preventivo
 *     (`preventive_order_id IS NOT NULL`, `QA-2`): no se filtra por esa columna.
 *   - Ventana del mes: `COALESCE(resolved_at, closed_at, cancelled_at,
 *     created_at)` en el listado y `resolved_at` en el SLA (`D2`, `C1`).
 *   - SLA calculado con `GREATEST(0, segundos - total_pending_info_seconds)` y
 *     techo de `240` minutos para riesgo de frío (Art. II). El dictamen se
 *     calcula aquí para que el filtro `sla_outcome` pagine sobre el motor y no
 *     en PHP.
 *   - Regla `S7`: la hoja vigente se resuelve con un `LATERAL` anclado a
 *     `sh.resolution_at = i.resolved_at` (`Q4`).
 *   - Búsqueda `ILIKE` con `\`, `%` y `_` escapados (`QA-4`).
 *   - Aislamiento por `location_id` en todas las lecturas de sede; un
 *     `machine_id` ajeno o inexistente devuelve vacío sin error (`C2`).
 *
 * **Sin escrituras y sin `cancellation_reason`.** El motivo libre de
 * cancelación no se selecciona en ninguna consulta (`Q2`).
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, sin dependencias.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
final class PdoSiteServiceHistoryRepository implements SiteServiceHistoryRepositoryInterface
{
    /** Zona horaria de negocio del módulo (`D2`). */
    private const TIMEZONE = 'Europe/Madrid';

    /** Cota del mes generado en `available_months` (`QA-4`). */
    private const ROLLING_MONTHS = 12;

    /** Etiquetas legibles del selector único de mes (`Q5`). */
    private const MONTH_LABELS = [
        1 => 'Enero',
        2 => 'Febrero',
        3 => 'Marzo',
        4 => 'Abril',
        5 => 'Mayo',
        6 => 'Junio',
        7 => 'Julio',
        8 => 'Agosto',
        9 => 'Septiembre',
        10 => 'Octubre',
        11 => 'Noviembre',
        12 => 'Diciembre',
    ];

    /**
     * CTE común del listado y del SLA mensual (`D1`, `D2`, Art. II).
     */
    private const HISTORY_CTE = <<<'SQL'
        WITH history AS (
            SELECT
                i.id AS incident_id,
                i.ticket_code,
                i.machine_id,
                m.code AS machine_code,
                m.model AS machine_model,
                COALESCE(i.machine_type_snapshot, m.machine_type)::text AS machine_type,
                m.is_active AS machine_is_active,
                i.category::text AS category,
                i.urgency::text AS urgency,
                i.status::text AS status,
                i.dispatch_level::text AS dispatch_level,
                i.description,
                i.resolution_diagnosis,
                i.resolution_action,
                i.sla_tier_snapshot::text AS sla_tier,
                i.sla_target_minutes,
                i.total_pending_info_seconds AS pending_info_seconds,
                i.assigned_technician_id,
                i.created_at,
                i.resolved_at,
                i.closed_at,
                i.cancelled_at,
                COALESCE(i.resolved_at, i.closed_at, i.cancelled_at, i.created_at) AS effective_activity_at,
                CASE
                    WHEN i.status IN ('RESOLVED', 'CLOSED') AND i.resolved_at IS NOT NULL THEN
                        GREATEST(
                            0,
                            EXTRACT(EPOCH FROM (i.resolved_at - i.created_at))::bigint
                            - COALESCE(i.total_pending_info_seconds, 0)
                        )
                    ELSE NULL
                END AS net_resolution_seconds,
                CASE
                    WHEN i.status NOT IN ('RESOLVED', 'CLOSED') OR i.resolved_at IS NULL THEN 'NOT_APPLICABLE'
                    WHEN GREATEST(
                             0,
                             EXTRACT(EPOCH FROM (i.resolved_at - i.created_at))::bigint
                             - COALESCE(i.total_pending_info_seconds, 0)
                         ) <= (
                             CASE
                                 WHEN COALESCE(i.machine_type_snapshot, m.machine_type) = 'PERISHABLE_FOOD'
                                      OR (
                                          COALESCE(i.machine_type_snapshot, m.machine_type) = 'COMBO'
                                          AND (i.category = 'TEMPERATURE_COLD' OR i.urgency = 'CRITICAL')
                                      )
                                 THEN 240
                                 ELSE i.sla_target_minutes
                             END
                         ) * 60 THEN 'COMPLIANT'
                    ELSE 'BREACHED'
                END AS sla_outcome
            FROM incidents i
            JOIN machines m ON m.id = i.machine_id
            WHERE i.location_id = :location_id
              AND i.deleted_at IS NULL
              AND i.status IN ('RESOLVED', 'CLOSED', 'CANCELLED')
        )
        SQL;

    /**
     * Hoja vigente por regla `S7` (`Q4`): un único `LATERAL`, sin N+1.
     */
    private const CURRENT_SHEET_LATERAL = <<<'SQL'
        LEFT JOIN LATERAL (
            SELECT s.id, s.technician_id, s.signature_png, s.absence_reason
            FROM incident_service_sheets s
            WHERE s.incident_id = h.incident_id
              AND s.resolution_at = h.resolved_at
            ORDER BY s.recorded_at DESC, s.id DESC
            LIMIT 1
        ) sh ON TRUE
        SQL;

    /**
     * Columnas de la hoja vigente y conteo total de hojas del expediente.
     */
    private const SHEET_COLUMNS = <<<'SQL'
        (SELECT COUNT(*) FROM incident_service_sheets s WHERE s.incident_id = h.incident_id) AS service_sheets_count,
        sh.id AS current_sheet_id,
        sh.technician_id AS current_technician_id,
        (sh.signature_png IS NOT NULL) AS current_sheet_signed,
        (sh.absence_reason IS NOT NULL) AS current_sheet_absent
        SQL;

    public function __construct(private readonly PDO $pdo)
    {
    }

    /**
     * {@inheritdoc}
     */
    public function fetchPaginatedHistory(int $locationId, SiteServiceHistoryFilterDto $filter): array
    {
        [$conditions, $params] = $this->historyConditions($locationId, $filter);
        $where = $conditions === [] ? '' : ' WHERE ' . implode(' AND ', $conditions);

        $countSql = self::HISTORY_CTE . "\nSELECT COUNT(*) AS total\nFROM history h" . $where;
        $countStatement = $this->pdo->prepare($countSql);
        $countStatement->execute($params);
        $total = (int)$countStatement->fetchColumn();
        $countStatement->closeCursor();

        if ($total === 0) {
            return ['items' => [], 'total' => 0];
        }

        $pageSql = self::HISTORY_CTE . "\nSELECT h.*,\n       " . self::SHEET_COLUMNS
            . "\nFROM history h\n" . self::CURRENT_SHEET_LATERAL
            . $where
            . "\nORDER BY h.effective_activity_at DESC, h.incident_id DESC"
            . sprintf("\nLIMIT %d OFFSET %d", $filter->perPage(), ($filter->page() - 1) * $filter->perPage());

        $pageStatement = $this->pdo->prepare($pageSql);
        $pageStatement->execute($params);

        $items = [];
        foreach ($pageStatement->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $items[] = $this->mapHistoryRow($row);
        }
        $pageStatement->closeCursor();

        return ['items' => $items, 'total' => $total];
    }

    /**
     * {@inheritdoc}
     */
    public function fetchMonthlyResolvedRecords(int $locationId, DateTimeImmutable $fromAt, DateTimeImmutable $toExclusiveAt): array
    {
        $sql = self::HISTORY_CTE . "\nSELECT h.*,\n       " . self::SHEET_COLUMNS
            . "\nFROM history h\n" . self::CURRENT_SHEET_LATERAL
            . "\nWHERE h.status IN ('RESOLVED', 'CLOSED')"
            . "\n  AND h.resolved_at >= :month_from_at"
            . "\n  AND h.resolved_at < :month_to_exclusive_at"
            . "\nORDER BY h.resolved_at DESC, h.incident_id DESC";

        $statement = $this->pdo->prepare($sql);
        $statement->execute([
            ':location_id' => $locationId,
            ':month_from_at' => $fromAt->format('Y-m-d H:i:sP'),
            ':month_to_exclusive_at' => $toExclusiveAt->format('Y-m-d H:i:sP'),
        ]);

        $records = [];
        foreach ($statement->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $records[] = $this->mapHistoryRow($row);
        }
        $statement->closeCursor();

        return $records;
    }

    /**
     * {@inheritdoc}
     */
    public function countMonthlyCancelled(int $locationId, DateTimeImmutable $fromAt, DateTimeImmutable $toExclusiveAt): int
    {
        $statement = $this->pdo->prepare(
            'SELECT COUNT(*)
               FROM incidents i
              WHERE i.location_id = :location_id
                AND i.deleted_at IS NULL
                AND i.status = \'CANCELLED\'
                AND COALESCE(i.cancelled_at, i.closed_at, i.created_at) >= :cancelled_from_at
                AND COALESCE(i.cancelled_at, i.closed_at, i.created_at) < :cancelled_to_exclusive_at'
        );
        $statement->execute([
            ':location_id' => $locationId,
            ':cancelled_from_at' => $fromAt->format('Y-m-d H:i:sP'),
            ':cancelled_to_exclusive_at' => $toExclusiveAt->format('Y-m-d H:i:sP'),
        ]);
        $count = (int)$statement->fetchColumn();
        $statement->closeCursor();

        return $count;
    }

    /**
     * {@inheritdoc}
     */
    public function fetchAvailableFilters(int $locationId, DateTimeImmutable $now): array
    {
        $machinesStatement = $this->pdo->prepare(
            'SELECT m.id, m.code, m.model, m.machine_type::text AS machine_type, m.is_active
               FROM machines m
              WHERE m.location_id = :location_id
                AND (
                    (m.is_active = TRUE AND m.deleted_at IS NULL)
                    OR EXISTS (
                        SELECT 1
                          FROM incidents i
                         WHERE i.machine_id = m.id
                           AND i.location_id = :location_id_history
                           AND i.deleted_at IS NULL
                           AND i.status IN (\'RESOLVED\', \'CLOSED\', \'CANCELLED\')
                    )
                )
              ORDER BY m.code ASC'
        );
        $machinesStatement->execute([
            ':location_id' => $locationId,
            ':location_id_history' => $locationId,
        ]);

        $machines = [];
        foreach ($machinesStatement->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $machines[] = [
                'id' => (int)$row['id'],
                'code' => (string)$row['code'],
                'model' => (string)$row['model'],
                'machine_type' => (string)$row['machine_type'],
                'is_active' => self::toBool($row['is_active'] ?? false),
            ];
        }
        $machinesStatement->closeCursor();

        $monthsStatement = $this->pdo->prepare(
            'SELECT DISTINCT
                    to_char(
                        COALESCE(i.resolved_at, i.closed_at, i.cancelled_at, i.created_at) AT TIME ZONE \'Europe/Madrid\',
                        \'YYYY-MM\'
                    ) AS month
               FROM incidents i
              WHERE i.location_id = :location_id
                AND i.deleted_at IS NULL
                AND i.status IN (\'RESOLVED\', \'CLOSED\', \'CANCELLED\')
              ORDER BY month DESC'
        );
        $monthsStatement->execute([':location_id' => $locationId]);

        $months = [];
        foreach ($monthsStatement->fetchAll(PDO::FETCH_COLUMN) as $month) {
            $value = trim((string)$month);
            if ($value !== '') {
                $months[$value] = true;
            }
        }
        $monthsStatement->closeCursor();

        $timezone = new DateTimeZone(self::TIMEZONE);
        $reference = $now->setTimezone($timezone)->setTime(0, 0);
        for ($offset = 0; $offset < self::ROLLING_MONTHS; $offset++) {
            $months[$reference->modify(sprintf('-%d months', $offset))->format('Y-m')] = true;
        }

        krsort($months);

        $availableMonths = [];
        foreach (array_keys($months) as $value) {
            $availableMonths[] = [
                'value' => (string)$value,
                'label' => self::monthLabel((string)$value),
            ];
        }

        return [
            'machines' => $machines,
            'available_months' => $availableMonths,
        ];
    }

    /**
     * {@inheritdoc}
     */
    public function findServiceSheetContext(string $identifier, ?int $sheetId = null): ?array
    {
        $normalized = ltrim(strtoupper(trim($identifier)), '#');
        $numericId = preg_match('/^[0-9]+$/', $normalized) === 1 ? (int)$normalized : 0;

        $incidentStatement = $this->pdo->prepare(
            'SELECT i.id AS incident_id,
                    i.ticket_code,
                    i.status::text AS status,
                    i.dispatch_level::text AS dispatch_level,
                    i.location_id,
                    i.resolved_at,
                    i.assigned_technician_id,
                    COALESCE(i.machine_type_snapshot, m.machine_type)::text AS machine_type,
                    m.is_active AS machine_is_active,
                    (
                        SELECT COUNT(*)
                          FROM incident_service_sheets s
                         WHERE s.incident_id = i.id
                    ) AS service_sheets_count,
                    jsonb_build_object(
                        \'version\', 1,
                        \'ticket_code\', i.ticket_code,
                        \'resolved_at\', i.resolved_at,
                        \'location\', jsonb_build_object(\'name\', l.name, \'address\', l.address),
                        \'machine\', jsonb_build_object(\'code\', m.code, \'model\', m.model),
                        \'technician\', jsonb_build_object(\'name\', COALESCE(u.name, \'\')),
                        \'diagnosis\', i.resolution_diagnosis,
                        \'action\', i.resolution_action,
                        \'parts\', COALESCE((
                            SELECT jsonb_agg(
                                       jsonb_build_object(
                                           \'name\', COALESCE(sp.name, rp.custom_part_name),
                                           \'quantity\', rp.quantity
                                       )
                                       ORDER BY rp.installed_at ASC, rp.id ASC
                                   )
                              FROM incident_replaced_parts rp
                              LEFT JOIN spare_parts sp ON sp.id = rp.spare_part_id
                             WHERE rp.incident_id = i.id
                        ), \'[]\'::jsonb)
                    ) AS live_document
               FROM incidents i
               JOIN locations l ON l.id = i.location_id
               JOIN machines m ON m.id = i.machine_id
               LEFT JOIN users u ON u.id = i.assigned_technician_id
              WHERE i.deleted_at IS NULL
                AND (i.id = :incident_id OR UPPER(i.ticket_code) = :ticket_code)
              LIMIT 1'
        );
        $incidentStatement->execute([
            ':incident_id' => $numericId,
            ':ticket_code' => $normalized,
        ]);

        $incident = $incidentStatement->fetch(PDO::FETCH_ASSOC);
        $incidentStatement->closeCursor();

        if (!is_array($incident)) {
            return null;
        }

        $incidentId = (int)$incident['incident_id'];
        $status = (string)$incident['status'];

        $sheetSql = 'SELECT s.id,
                            s.technician_id,
                            s.signer_name,
                            s.signer_document,
                            s.signature_png,
                            s.absence_reason,
                            s.resolution_at,
                            s.recorded_at,
                            s.signed_document
                       FROM incident_service_sheets s
                      WHERE s.incident_id = :incident_id';

        $sheetParams = [':incident_id' => $incidentId];
        if ($sheetId !== null) {
            $sheetSql .= ' AND s.id = :sheet_id';
            $sheetParams[':sheet_id'] = $sheetId;
        }
        $sheetSql .= ' ORDER BY s.resolution_at DESC, s.recorded_at DESC, s.id DESC LIMIT 1';

        $sheetStatement = $this->pdo->prepare($sheetSql);
        $sheetStatement->execute($sheetParams);
        $sheetRow = $sheetStatement->fetch(PDO::FETCH_ASSOC);
        $sheetStatement->closeCursor();

        $sheet = null;
        $document = $this->decodeDocument($incident['live_document'] ?? null);
        $operatorId = self::nullableInt($incident['assigned_technician_id'] ?? null);

        if (is_array($sheetRow)) {
            $png = self::binaryOf($sheetRow['signature_png'] ?? null);
            $sheet = [
                'id' => (int)$sheetRow['id'],
                'recorded_at' => self::nullableTimestamp($sheetRow['recorded_at'] ?? null),
                'resolved_at' => self::nullableTimestamp($sheetRow['resolution_at'] ?? null),
                'current' => $this->isCurrentResolution($status, $incident['resolved_at'] ?? null, $sheetRow['resolution_at'] ?? null),
                'signed' => $png !== null,
                'signer_name' => self::nullableText($sheetRow['signer_name'] ?? null),
                'signer_document' => self::nullableText($sheetRow['signer_document'] ?? null),
                'png_base64' => $png === null ? null : base64_encode($png),
                'absence_reason' => self::nullableText($sheetRow['absence_reason'] ?? null),
            ];

            $document = $this->decodeDocument($sheetRow['signed_document'] ?? null);
            $operatorId = self::nullableInt($sheetRow['technician_id'] ?? null) ?? $operatorId;
        }

        $historyStatement = $this->pdo->prepare(
            'SELECT s.id,
                    s.recorded_at,
                    s.resolution_at,
                    (s.signature_png IS NOT NULL) AS signed
               FROM incident_service_sheets s
              WHERE s.incident_id = :incident_id
              ORDER BY s.recorded_at DESC, s.id DESC'
        );
        $historyStatement->execute([':incident_id' => $incidentId]);

        $history = [];
        foreach ($historyStatement->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $history[] = [
                'id' => (int)$row['id'],
                'recorded_at' => self::nullableTimestamp($row['recorded_at'] ?? null),
                'resolved_at' => self::nullableTimestamp($row['resolution_at'] ?? null),
                'signed' => self::toBool($row['signed'] ?? false),
                'current' => $this->isCurrentResolution($status, $incident['resolved_at'] ?? null, $row['resolution_at'] ?? null),
            ];
        }
        $historyStatement->closeCursor();

        return [
            'incident_id' => $incidentId,
            'ticket_code' => (string)$incident['ticket_code'],
            'status' => $status,
            'dispatch_level' => (string)$incident['dispatch_level'],
            'location_id' => (int)$incident['location_id'],
            'machine_is_active' => self::toBool($incident['machine_is_active'] ?? false),
            'has_previous_service_sheet' => (int)$incident['service_sheets_count'] > 0,
            'requested_sheet_found' => $sheetId === null || is_array($sheetRow),
            'operator_id' => $operatorId,
            'document' => $document,
            'sheet' => $sheet,
            'history' => $history,
        ];
    }

    /**
     * {@inheritdoc}
     */
    public function findIncidentIdsWithPreviousSheets(array $incidentIds): array
    {
        $ids = [];
        foreach ($incidentIds as $incidentId) {
            $value = is_int($incidentId) ? $incidentId : (int)$incidentId;
            if ($value > 0) {
                $ids[$value] = true;
            }
        }

        if ($ids === []) {
            return [];
        }

        $ids = array_keys($ids);
        $placeholders = implode(', ', array_fill(0, count($ids), '?'));

        $statement = $this->pdo->prepare(
            "SELECT DISTINCT s.incident_id
               FROM incident_service_sheets s
               JOIN incidents i ON i.id = s.incident_id
              WHERE s.incident_id IN ({$placeholders})
                AND i.deleted_at IS NULL
                AND i.dispatch_level = 'L2_SAT'
                AND i.status IN ('REOPENED', 'ASSIGNED', 'IN_PROGRESS', 'PENDING_PARTS', 'PENDING_INFO')
              ORDER BY s.incident_id ASC"
        );
        $statement->execute($ids);

        $withSheets = array_map(static fn(mixed $value): int => (int)$value, $statement->fetchAll(PDO::FETCH_COLUMN));
        $statement->closeCursor();

        return $withSheets;
    }

    /**
     * Condiciones del listado y sus parámetros (`RF-01.2`, `C1`, `C2`, `C3`).
     *
     * @return array{0: list<string>, 1: array<string, mixed>}
     */
    private function historyConditions(int $locationId, SiteServiceHistoryFilterDto $filter): array
    {
        $conditions = [];
        $params = [':location_id' => $locationId];

        if (!$filter->isAllMonths()) {
            $fromAt = $filter->fromAt();
            $toExclusiveAt = $filter->toExclusiveAt();

            if ($fromAt !== null && $toExclusiveAt !== null) {
                $conditions[] = 'h.effective_activity_at >= :from_at';
                $conditions[] = 'h.effective_activity_at < :to_exclusive_at';
                $params[':from_at'] = $fromAt->format('Y-m-d H:i:sP');
                $params[':to_exclusive_at'] = $toExclusiveAt->format('Y-m-d H:i:sP');
            }
        }

        if ($filter->machineId() !== null) {
            $conditions[] = 'h.machine_id = :machine_id';
            $params[':machine_id'] = $filter->machineId();
        }

        if ($filter->status() !== null) {
            $conditions[] = 'h.status = :status_filter';
            $params[':status_filter'] = $filter->status();
        }

        if ($filter->slaOutcome() !== null) {
            $conditions[] = 'h.sla_outcome = :sla_outcome_filter';
            $params[':sla_outcome_filter'] = $filter->slaOutcome();
        }

        if ($filter->query() !== null) {
            $conditions[] = "h.ticket_code ILIKE :ticket_pattern ESCAPE '\\'";
            $params[':ticket_pattern'] = '%' . self::escapeLike($filter->query()) . '%';
        }

        return [$conditions, $params];
    }

    /**
     * Proyección de la fila del listado y del SLA mensual (`RF-01.3`).
     *
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private function mapHistoryRow(array $row): array
    {
        $hasCurrentSheet = (int)($row['current_sheet_id'] ?? 0) > 0;

        return [
            'incident_id' => (int)$row['incident_id'],
            'ticket_code' => (string)$row['ticket_code'],
            'machine_id' => (int)$row['machine_id'],
            'machine_code' => (string)$row['machine_code'],
            'machine_model' => (string)$row['machine_model'],
            'machine_type' => (string)$row['machine_type'],
            'machine_is_active' => self::toBool($row['machine_is_active'] ?? false),
            'category' => (string)$row['category'],
            'urgency' => (string)$row['urgency'],
            'status' => (string)$row['status'],
            'dispatch_level' => (string)$row['dispatch_level'],
            'description' => self::nullableText($row['description'] ?? null),
            'resolution_diagnosis' => self::nullableText($row['resolution_diagnosis'] ?? null),
            'resolution_action' => self::nullableText($row['resolution_action'] ?? null),
            'sla_tier' => (string)$row['sla_tier'],
            'sla_target_minutes' => (int)$row['sla_target_minutes'],
            'created_at' => self::nullableTimestamp($row['created_at'] ?? null),
            'resolved_at' => self::nullableTimestamp($row['resolved_at'] ?? null),
            'closed_at' => self::nullableTimestamp($row['closed_at'] ?? null),
            'cancelled_at' => self::nullableTimestamp($row['cancelled_at'] ?? null),
            'effective_activity_at' => self::nullableTimestamp($row['effective_activity_at'] ?? null),
            'pending_info_seconds' => (int)($row['pending_info_seconds'] ?? 0),
            'assigned_technician_id' => self::nullableInt($row['assigned_technician_id'] ?? null),
            'technician_id' => self::nullableInt($row['current_technician_id'] ?? null),
            'has_current_service_sheet' => $hasCurrentSheet,
            'service_sheet_signed' => $hasCurrentSheet ? self::toBool($row['current_sheet_signed'] ?? false) : null,
            'service_sheet_absent' => $hasCurrentSheet ? self::toBool($row['current_sheet_absent'] ?? false) : null,
            'service_sheets_count' => (int)($row['service_sheets_count'] ?? 0),
        ];
    }

    /**
     * ¿La hoja documenta la resolución vigente? Regla `S7` (`Q4`).
     */
    private function isCurrentResolution(string $status, mixed $incidentResolvedAt, mixed $sheetResolutionAt): bool
    {
        if ($status !== 'RESOLVED' && $status !== 'CLOSED') {
            return false;
        }

        return self::sameInstant($incidentResolvedAt, $sheetResolutionAt);
    }

    private static function sameInstant(mixed $left, mixed $right): bool
    {
        if ($left === null || $right === null) {
            return false;
        }

        $leftTimestamp = strtotime((string)$left);
        $rightTimestamp = strtotime((string)$right);

        return $leftTimestamp !== false && $leftTimestamp === $rightTimestamp;
    }

    /**
     * @param array<string, mixed>|mixed $value
     * @return array<string, mixed>
     */
    private function decodeDocument(mixed $value): array
    {
        if (is_array($value)) {
            return $value;
        }

        if (!is_string($value) || trim($value) === '') {
            return [];
        }

        $decoded = json_decode($value, true);

        return is_array($decoded) ? $decoded : [];
    }

    /**
     * `pdo_pgsql` devuelve `bytea` como cadena o como flujo según la versión del driver.
     */
    private static function binaryOf(mixed $value): ?string
    {
        if ($value === null) {
            return null;
        }

        if (is_resource($value)) {
            $contents = stream_get_contents($value);

            return $contents === false || $contents === '' ? null : $contents;
        }

        if (!is_string($value)) {
            return null;
        }

        return $value === '' ? null : $value;
    }

    private static function escapeLike(string $term): string
    {
        return str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $term);
    }

    private static function monthLabel(string $month): string
    {
        [$year, $number] = explode('-', $month);

        return (self::MONTH_LABELS[(int)$number] ?? '') . ' ' . $year;
    }

    private static function nullableText(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }

        $normalized = trim($value);

        return $normalized === '' ? null : $normalized;
    }

    private static function nullableTimestamp(mixed $value): ?string
    {
        if ($value === null) {
            return null;
        }

        $normalized = trim((string)$value);

        return $normalized === '' ? null : $normalized;
    }

    private static function nullableInt(mixed $value): ?int
    {
        if ($value === null || $value === '') {
            return null;
        }

        $integer = (int)$value;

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
            return in_array(strtolower(trim($value)), ['1', 'true', 't', 'yes', 'on'], true);
        }

        return false;
    }
}
