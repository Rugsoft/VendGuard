<?php

declare(strict_types=1);

/**
 * Dobles en memoria de BatchRecallExecutionServiceTest (T-BRC-07).
 *
 * Solo existen en tests/: nunca se cargan desde rutas de producción.
 */

use VendGuard\Core\Domain\Exception\BatchRecallValidationException;
use VendGuard\Core\Domain\Model\SanitarySpoilageRecord;
use VendGuard\Core\Domain\Repository\SanitarySpoilageRecordRepositoryInterface;

final class FakeSanitarySpoilageRecordRepository implements SanitarySpoilageRecordRepositoryInterface
{
    /** @var array<int, SanitarySpoilageRecord> */
    public array $records = [];
    /** @var array<string, mixed> */
    public array $lastCreate = [];
    /** @var array<string, mixed> */
    public array $lastLift = [];
    private int $nextId = 900;
    private int $recordSequence = 0;
    private int $certificateSequence = 0;

    public function lockAndInspectMachineQuarantineState(int $machineId): ?array
    {
        return null;
    }

    public function hasOpenCorrectiveIncident(int $machineId): bool
    {
        return false;
    }

    public function isActiveTechnician(int $userId): bool
    {
        return $userId > 0;
    }

    public function resolveLatestQuarantineEpisodeLinks(int $machineId): array
    {
        return [];
    }

    public function nextRecordCode(int $year): string
    {
        $this->recordSequence++;

        return sprintf('ACTA-MERMA-%04d-%04d', $year, $this->recordSequence);
    }

    public function nextCertificateCode(int $year): string
    {
        $this->certificateSequence++;

        return sprintf('CERT-%04d-%04d', $year, $this->certificateSequence);
    }

    public function create(array $data): SanitarySpoilageRecord
    {
        $this->lastCreate = $data;
        $id = ++$this->nextId;
        $record = new SanitarySpoilageRecord(
            $id,
            (string)$data['record_code'],
            (int)$data['machine_id'],
            $data['incident_id'] !== null ? (int)$data['incident_id'] : null,
            $data['maintenance_order_id'] !== null ? (int)$data['maintenance_order_id'] : null,
            (int)$data['technician_id'],
            (int)$data['registered_by'],
            (string)$data['quarantine_origin'],
            (int)$data['discarded_units_count'],
            (bool)($data['empty_machine_confirmed'] ?? false),
            (string)$data['affected_batch_codes'],
            (float)$data['cabin_temp_at_removal'],
            (float)$data['restored_stabilized_temp_c'],
            (string)$data['disposal_method'],
            (string)$data['evidence_photo_url'],
            (string)$data['sanitary_notes'],
            (float)($data['estimated_merchandise_loss_eur'] ?? 0.0),
            null,
            null,
            (string)$data['certificate_code'],
            '2026-12-09T16:00:00+00:00',
            '2026-12-09T16:00:00+00:00',
            ['machine_code' => 'M-001', 'location_name' => 'Sede Uno'],
            ['name' => 'Ejecutor de prueba'],
            'Actor de prueba',
            null
        );
        $this->records[$id] = $record;

        return $record;
    }

    public function findById(int $id): ?SanitarySpoilageRecord
    {
        return $this->records[$id] ?? null;
    }

    public function findByIdForUpdate(int $id): ?SanitarySpoilageRecord
    {
        return $this->findById($id);
    }

    public function findByMachineId(int $machineId): array
    {
        return array_values(array_filter(
            $this->records,
            static fn (SanitarySpoilageRecord $record): bool => $record->getMachineId() === $machineId
        ));
    }

    public function fetchKpiSummary(): array
    {
        return [
            'active_quarantined_machines_count' => 0,
            'total_records_count' => count($this->records),
            'total_discarded_units_count' => 0,
            'total_estimated_loss_eur' => 0.0,
        ];
    }

    public function fetchActiveQuarantinedMachines(): array
    {
        return [];
    }

    public function findFilteredForCoordinator(array $filters): array
    {
        return array_values($this->records);
    }

    public function updateLossEstimate(
        int $id,
        float $lossEur,
        int $adjustedByUserId,
        string $reason
    ): SanitarySpoilageRecord {
        throw new RuntimeException('No usado en la prueba.');
    }

    public function completePendingReinspectionAndRestoreMachineOk(
        int $machineId,
        int $technicianId,
        float $restoredTempC,
        string $certificateCode,
        string $notes
    ): array {
        $this->lastLift = [
            'machine_id' => $machineId,
            'technician_id' => $technicianId,
            'restored_temp_c' => $restoredTempC,
            'certificate_code' => $certificateCode,
            'notes' => $notes,
        ];

        return [
            'reinspection_orders_closed' => 0,
            'reinspection_order_id' => 500,
            'reinspection_order_code' => 'REINSP-2026-0500',
            'reinspection_order_created' => true,
            'certificate_id' => 700,
            'certificate_code' => $certificateCode,
            'valid_until' => '2027-03-09',
            'next_sanitary_inspection_due' => '2027-03-09',
            'last_sanitary_inspection_at' => '2026-12-09',
            'frequency_days' => 90,
            'machine_sanitary_status' => 'OK',
        ];
    }
}
