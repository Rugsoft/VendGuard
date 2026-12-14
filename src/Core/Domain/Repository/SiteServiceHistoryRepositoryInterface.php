<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Repository;

use DateTimeImmutable;
use VendGuard\Application\DTO\SiteServiceHistoryFilterDto;

/**
 * SiteServiceHistoryRepositoryInterface
 *
 * Contrato de lectura del Archivo Histórico de Actuaciones, SLA y Albaranes A4
 * en el Portal de Sede (Módulo 43; `RF-01.1`, `RF-01.2`, `RF-02`, `RF-03.1`,
 * `RF-04.1`, `RNF-01`, `RNF-02`, `D1`–`D3`, `D6`, `C1`, `C2`, `Q1`, `Q4`,
 * `QA-1`, `QA-2`, `QA-4`, Art. II, Art. III, Art. IV).
 *
 * **Solo lee.** No existe aquí ningún método de escritura ni ninguna migración:
 * el esquema canónico permanece intacto en 61 tablas, 67 tipos `ENUM` y 38
 * migraciones (`RNF-01`, Art. IV).
 *
 * **Siempre acotado a una sede.** Las cinco primeras lecturas reciben la
 * `location_id` autenticada y toda consulta exige además `i.deleted_at IS NULL`
 * (`QA-4`). `findServiceSheetContext()` localiza el expediente sin acotar para
 * que el servicio pueda distinguir `404 INCIDENT_NOT_FOUND` de `403
 * SITE_MISMATCH`, y es el servicio quien compara la sede.
 *
 * **Sin N+1.** La hoja vigente se resuelve con un único `LATERAL` anclado a la
 * regla `S7` (`sh.resolution_at = i.resolved_at`) y el total de hojas con una
 * subconsulta correlacionada en la misma sentencia. La detección de hojas
 * previas para tarjetas activas es una sola consulta `IN (...)` (`QA-1`).
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
interface SiteServiceHistoryRepositoryInterface
{
    /**
     * Listado histórico paginado de la sede (`RF-01.1`, `RF-01.2`, `D1`, `D2`).
     *
     * Devuelve `['items' => list<array>, 'total' => int]`. El total es el de la
     * consulta filtrada completa, no el de la página (`C3`). Cada fila usa las
     * claves que consume `SiteServiceHistoryCalculator::buildHistoryRow()`:
     * `incident_id`, `ticket_code`, `machine_id`, `machine_code`,
     * `machine_model`, `machine_type`, `machine_is_active`, `category`,
     * `urgency`, `status`, `dispatch_level`, `description`,
     * `resolution_diagnosis`, `resolution_action`, `sla_tier`,
     * `sla_target_minutes`, `created_at`, `resolved_at`, `closed_at`,
     * `cancelled_at`, `effective_activity_at`, `pending_info_seconds`,
     * `assigned_technician_id`, `technician_id`, `has_current_service_sheet`,
     * `service_sheet_signed`, `service_sheet_absent` y `service_sheets_count`.
     * `cancellation_reason` no se selecciona jamás (`Q2`).
     *
     * El filtro `month='all'` recorre todo el histórico; un mes concreto acota
     * `COALESCE(resolved_at, closed_at, cancelled_at, created_at)` al intervalo
     * semiabierto del DTO (`D2`, `C1`). Una `machine_id` ajena o inexistente
     * devuelve `items = []` y `total = 0`, nunca un error (`C2`).
     *
     * @return array{items: list<array<string, mixed>>, total: int}
     */
    public function fetchPaginatedHistory(int $locationId, SiteServiceHistoryFilterDto $filter): array;

    /**
     * Muestra elegible para el SLA mensual (`RF-02`, `D2`, `QA-4`).
     *
     * Solo `RESOLVED`/`CLOSED` con `resolved_at` dentro de
     * `[fromAt, toExclusiveAt)`. Devuelve las mismas claves de fila que
     * `fetchPaginatedHistory()`, con la hoja vigente anclada por `S7` para que
     * `SiteServiceHistoryCalculator::buildSummary()` cuente firmas y ausencias
     * sobre la resolución actual, no sobre visitas previas (`Q4`).
     *
     * @return list<array<string, mixed>>
     */
    public function fetchMonthlyResolvedRecords(int $locationId, DateTimeImmutable $fromAt, DateTimeImmutable $toExclusiveAt): array;

    /**
     * Cancelaciones del mes, fuera de todo denominador SLA (`RF-02`, `QA-4`).
     *
     * Se acotan por `COALESCE(cancelled_at, closed_at, created_at)`, porque una
     * `CANCELLED` no tiene `resolved_at`.
     */
    public function countMonthlyCancelled(int $locationId, DateTimeImmutable $fromAt, DateTimeImmutable $toExclusiveAt): int;

    /**
     * Catálogo de filtros del listado (`RF-01.2.5`, `QA-4`).
     *
     * `machines` incluye toda máquina activa de la sede y toda baja lógica con
     * al menos un expediente finalizado, con `is_active` para la insignia
     * *«Baja»* (`C2`, Art. III). `available_months` combina los últimos 12 meses
     * naturales en `Europe/Madrid` con cualquier mes previo con actividad,
     * ordenados de más reciente a más antiguo, en la forma
     * `['value' => 'YYYY-MM', 'label' => 'Diciembre 2026']`.
     *
     * @return array{
     *   machines: list<array{id: int, code: string, model: string, machine_type: string, is_active: bool}>,
     *   available_months: list<array{value: string, label: string}>
     * }
     */
    public function fetchAvailableFilters(int $locationId, DateTimeImmutable $now): array;

    /**
     * Contexto completo del albarán A4 de Sede (`RF-03.1`, `RF-03.2`, `Q1`, `C4`).
     *
     * Acepta un identificador numérico o un `ticket_code` normalizado (se
     * recortan espacios y `#` iniciales y se compara en mayúsculas). Devuelve
     * `null` si el expediente no existe o tiene baja lógica; un expediente de
     * otra sede sí se devuelve y publica `location_id` para que el servicio
     * responda `403 SITE_MISMATCH` (`C5`).
     *
     * Claves del contrato:
     *
     *   - `incident_id`, `ticket_code`, `status`, `dispatch_level`,
     *     `location_id`, `machine_is_active`.
     *   - `has_previous_service_sheet` (`bool`): existe al menos una fila en
     *     `incident_service_sheets`; habilita la lectura de hojas históricas de
     *     una reapertura (`Q1`, `QA-1`).
     *   - `requested_sheet_found` (`bool`): `true` cuando no se pidió
     *     `sheet_id` o la hoja pedida pertenece al expediente; el servicio lo
     *     usa para distinguir `404 SERVICE_SHEET_NOT_FOUND` (`RF-03.1`).
     *   - `operator_id` (`int|null`): `s.technician_id` de la hoja o
     *     `assigned_technician_id` en proyección viva (`QA-4`).
     *   - `document` (`array`): `signed_document` congelado o documento vivo.
     *   - `sheet` (`array|null`): `id`, `recorded_at`, `resolved_at`, `current`,
     *     `signed`, `signer_name`, `signer_document`, `png_base64` y
     *     `absence_reason`. Sin hoja vigente ni histórica es `null` (`C4`).
     *   - `history` (`list<array>`): `id`, `recorded_at`, `resolved_at`,
     *     `signed`, `current`.
     *
     * @return array<string, mixed>|null
     */
    public function findServiceSheetContext(string $identifier, ?int $sheetId = null): ?array;

    /**
     * Identificadores de reaperturas `L2_SAT` con al menos una hoja previa (`QA-1`).
     *
     * Resuelve la puerta *«📄 Albarán anterior»* de `MachineCard.js` en una sola
     * consulta acotada, sin abrir una consulta por máquina. Solo cuenta el
     * expediente SAT en curso (`REOPENED`, `ASSIGNED`, `IN_PROGRESS`,
     * `PENDING_PARTS`, `PENDING_INFO`) con una hoja anterior; una resolución en
     * garantía con su hoja vigente no es una reapertura.
     *
     * @param list<int> $incidentIds
     * @return list<int>
     */
    public function findIncidentIdsWithPreviousSheets(array $incidentIds): array;
}
