<?php

declare(strict_types=1);

namespace VendGuard\Application\Service;

use InvalidArgumentException;
use PDO;
use PDOException;
use VendGuard\Core\Domain\Enum\BatchRecallMachineTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallTargetOrigin;
use VendGuard\Core\Domain\Exception\InactiveRecordCollisionException;
use VendGuard\Core\Domain\Exception\MachineNotFoundException;
use VendGuard\Core\Domain\Exception\MachineTransferBlockedException;
use VendGuard\Core\Domain\Exception\MachineTypeChangeBlockedException;
use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;
use VendGuard\Core\Domain\Model\Machine;
use VendGuard\Core\Domain\Model\MachineType;
use VendGuard\Core\Domain\Repository\LocationRepositoryInterface;
use VendGuard\Core\Domain\Repository\MachineRepositoryInterface;
use VendGuard\Core\Service\MachineTypePlanogramGuardInterface;
use VendGuard\Infrastructure\Database\UniqueViolationDetector;
use VendGuard\Infrastructure\Repository\PdoBatchRecallTargetRepository;
use VendGuard\Infrastructure\Repository\PdoMachineTypePlanogramGuard;

/**
 * AdminMachineService
 * 
 * Servicio de Aplicación responsable de orquestar la gestión del parque de máquinas dispensadoras.
 * Aplica salvaguardas de tipología sanitaria (Art. II), bloqueo ante averías abiertas o en garantía de 48h (Art. V.6),
 * traslados asistidos y auditoría inmutable en MariaDB (RF-02, RF-05).
 */
class AdminMachineService
{
    private MachineRepositoryInterface $machineRepo;
    private LocationRepositoryInterface $locationRepo;
    private AuditLogger $auditLogger;
    private ?MachineTypePlanogramGuardInterface $planogramGuard;
    private ?PDO $pdo;

    public function __construct(
        MachineRepositoryInterface $machineRepo,
        LocationRepositoryInterface $locationRepo,
        ?AuditLogger $auditLogger = null,
        ?MachineTypePlanogramGuardInterface $planogramGuard = null,
        ?PDO $pdo = null
    ) {
        $this->machineRepo = $machineRepo;
        $this->locationRepo = $locationRepo;
        $this->auditLogger = $auditLogger ?? new AuditLogger();
        // El cerrojo se instancia de forma perezosa en producción: la suite
        // unitaria de administración no abre una conexión PDO si no cambia una
        // tipología. Quien quiera aislarlo inyecta su propio guardián.
        $this->planogramGuard = $planogramGuard;
        $this->pdo = $pdo;
    }

    /**
     * Recupera el catálogo integral de máquinas con filtros de estado, sede, tipología y búsqueda (RF-02, EARS 2.2).
     *
     * @param array<string, mixed> $filters
     * @return array<array<string, mixed>>
     */
    public function listMachines(array $filters = []): array
    {
        return $this->machineRepo->findAll($filters);
    }

    /**
     * Recupera una máquina por su identificador primario (RF-02).
     *
     * @param int $id
     * @param bool $allowDeleted
     * @return Machine
     * @throws MachineNotFoundException Si no existe.
     */
    public function getMachine(int $id, bool $allowDeleted = false): Machine
    {
        $machine = $this->machineRepo->findById($id, withIncident: true, allowDeleted: $allowDeleted);
        if ($machine === null) {
            throw new MachineNotFoundException('MACHINE_NOT_FOUND', "La máquina con ID {$id} no existe.");
        }

        return $machine;
    }

    /**
     * Da de alta una nueva máquina dispensadora en una sede activa (RF-02, EARS 2.1).
     *
     * @param array<string, mixed> $data
     * @param array{id: int|null, role: string, name: string} $actor
     * @param string|null $clientIp
     * @return Machine
     * @throws InvalidArgumentException
     * @throws InactiveRecordCollisionException
     */
    public function createMachine(array $data, array $actor, ?string $clientIp = null): Machine
    {
        $code = strtoupper(trim((string)($data['code'] ?? '')));
        $model = trim((string)($data['model'] ?? ''));
        $machineTypeRaw = trim((string)($data['machine_type'] ?? ''));
        $locationId = (int)($data['location_id'] ?? 0);
        $floorWing = trim((string)($data['floor_wing'] ?? ''));
        $notes = isset($data['notes']) && $data['notes'] !== '' ? trim((string)$data['notes']) : null;

        $this->validateCode($code);
        $this->validateModel($model);
        $machineType = $this->validateMachineType($machineTypeRaw);
        $this->validateFloorWing($floorWing);

        if ($locationId <= 0) {
            throw new InvalidArgumentException('Debe indicar una sede cliente válida.');
        }

        // Comprobar que la sede existe y está activa (EARS 2.1)
        $location = $this->locationRepo->findById($locationId, allowDeleted: false);
        if ($location === null || !$location->isActive()) {
            throw new InvalidArgumentException(
                "La sede asignada (ID {$locationId}) no existe o no se encuentra activa."
            );
        }

        // Detección de colisiones de código de máquina (EARS 2.1)
        $existing = $this->machineRepo->findByCode($code, withIncident: false, allowDeleted: true);
        if ($existing !== null) {
            if ($existing->isActive()) {
                throw new InactiveRecordCollisionException(
                    'MACHINE_ALREADY_EXISTS_ACTIVE',
                    "El código de máquina '{$code}' ya se encuentra registrado y activo.",
                    $existing->getId(),
                    'MACHINE',
                    false
                );
            }

            throw new InactiveRecordCollisionException(
                'MACHINE_ALREADY_EXISTS_INACTIVE',
                "El código de máquina '{$code}' ya existe pero se encuentra dado de baja.",
                $existing->getId(),
                'MACHINE',
                true
            );
        }

        try {
            $created = $this->machineRepo->create([
                'location_id'  => $locationId,
                'code'         => $code,
                'model'        => $model,
                'machine_type' => $machineType->value,
                'floor_wing'   => $floorWing,
                'notes'        => $notes,
            ]);
        } catch (PDOException $exception) {
            // Carrera real de altas simultáneas: la comprobación previa no ve la fila
            // sin confirmar del vecino y es el índice único quien la delata. Responde
            // el mismo 409 de negocio, jamás un 500.
            if (UniqueViolationDetector::matches($exception, 'uq_machines_code', 'machines_code')) {
                throw new InactiveRecordCollisionException(
                    'MACHINE_ALREADY_EXISTS_ACTIVE',
                    "El código de máquina '{$code}' ya se encuentra registrado y activo.",
                    null,
                    'MACHINE',
                    false
                );
            }

            throw $exception;
        }

        // Auditoría inmutable sincrónica (RF-05, EARS 4.1)
        $metadata = [];
        if ($clientIp !== null && $clientIp !== '') {
            $metadata['ip'] = $clientIp;
        }

        $this->auditLogger->logMachineEvent(
            $created->getId(),
            'MACHINE_CREATED',
            $actor,
            null,
            [
                'code'         => $created->getCode(),
                'model'        => $created->getModel(),
                'machine_type' => $created->getMachineType()->value,
                'location_id'  => $created->getLocationId(),
                'floor_wing'   => $created->getFloorWing(),
                'notes'        => $created->getNotes(),
            ],
            !empty($metadata) ? $metadata : null
        );

        return $created;
    }

    /**
     * Actualiza modelo, tipología sanitaria, ubicación física interna y notas (RF-02, EARS 2.3, 2.5).
     * El código es inmutable. El cambio de tipología se bloquea si hay averías activas o en garantía.
     *
     * @param int $id
     * @param array<string, mixed> $data
     * @param array{id: int|null, role: string, name: string} $actor
     * @return Machine
     * @throws MachineNotFoundException
     * @throws MachineTypeChangeBlockedException
     * @throws InvalidArgumentException
     */
    public function updateMachine(int $id, array $data, array $actor): Machine
    {
        $machine = $this->machineRepo->findById($id, withIncident: false, allowDeleted: false);
        if ($machine === null) {
            throw new MachineNotFoundException('MACHINE_NOT_FOUND', "La máquina con ID {$id} no existe o está inactiva.");
        }

        $cleanData = [];
        $changedFields = [];

        if (array_key_exists('model', $data)) {
            $model = trim((string)$data['model']);
            $this->validateModel($model);
            $cleanData['model'] = $model;
            if ($model !== $machine->getModel()) {
                $changedFields[] = 'model';
            }
        }

        if (array_key_exists('floor_wing', $data)) {
            $floorWing = trim((string)$data['floor_wing']);
            $this->validateFloorWing($floorWing);
            $cleanData['floor_wing'] = $floorWing;
            if ($floorWing !== $machine->getFloorWing()) {
                $changedFields[] = 'floor_wing';
            }
        }

        if (array_key_exists('notes', $data)) {
            $notes = $data['notes'] !== null && $data['notes'] !== '' ? trim((string)$data['notes']) : null;
            $cleanData['notes'] = $notes;
            if ($notes !== $machine->getNotes()) {
                $changedFields[] = 'notes';
            }
        }

        // Comprobación de cambio de tipología sanitaria (EARS 2.5)
        if (array_key_exists('machine_type', $data)) {
            $newType = $this->validateMachineType((string)$data['machine_type']);
            if ($newType->value !== $machine->getMachineType()->value) {
                // Verificar si tiene tickets activos o en garantía de 48h
                $ticket = $this->machineRepo->getActiveTicketOrWarranty($id);
                if ($ticket !== null) {
                    throw new MachineTypeChangeBlockedException(
                        "No se puede modificar la tipología sanitaria de la máquina mientras tenga una avería activa o en periodo de garantía de 48 horas.",
                        $ticket['ticket_code'],
                        $ticket['status'],
                        $id
                    );
                }

                // Cerrojo inverso del planograma (QA 4): un carril activo no
                // puede quedar incompatible con la nueva tipología.
                ($this->planogramGuard ??= new PdoMachineTypePlanogramGuard())
                    ->assertMachineTypeChange($id, $newType);

                $cleanData['machine_type'] = $newType->value;
                $changedFields[] = 'machine_type';
            }
        }

        if (empty($changedFields)) {
            return $machine;
        }

        $previousState = [
            'model'        => $machine->getModel(),
            'machine_type' => $machine->getMachineType()->value,
            'floor_wing'   => $machine->getFloorWing(),
            'notes'        => $machine->getNotes(),
        ];

        $this->machineRepo->update($id, $cleanData);
        $updated = $this->machineRepo->findById($id, withIncident: false, allowDeleted: false);
        if ($updated === null) {
            throw new MachineNotFoundException('MACHINE_NOT_FOUND', "Error al recuperar la máquina {$id} tras actualizar.");
        }

        $newState = [
            'model'        => $updated->getModel(),
            'machine_type' => $updated->getMachineType()->value,
            'floor_wing'   => $updated->getFloorWing(),
            'notes'        => $updated->getNotes(),
        ];

        // Auditoría inmutable sincrónica (RF-05, EARS 4.2)
        $this->auditLogger->logMachineEvent(
            $id,
            'MACHINE_UPDATED',
            $actor,
            $previousState,
            $newState,
            ['changed_fields' => $changedFields]
        );

        return $updated;
    }

    /**
     * Traslada una máquina operativa a otra sede cliente activa (RF-02, EARS 2.7, 2.8).
     * Bloqueado si tiene averías activas o en garantía de 48h.
     *
     * @param int $id
     * @param int $targetLocationId
     * @param string $floorWing
     * @param string|null $notes
     * @param array{id: int|null, role: string, name: string} $actor
     * @return Machine
     * @throws MachineNotFoundException
     * @throws MachineTransferBlockedException
     * @throws InvalidArgumentException
     */
    public function transferMachine(
        int $id,
        int $targetLocationId,
        string $floorWing,
        ?string $notes,
        array $actor
    ): Machine {
        $machine = $this->machineRepo->findById($id, withIncident: false, allowDeleted: false);
        if ($machine === null) {
            throw new MachineNotFoundException('MACHINE_NOT_FOUND', "La máquina con ID {$id} no existe o está inactiva.");
        }

        if ($this->hasPendingBatchRecall($id)) {
            throw MachineTransferBlockedException::activeBatchRecallBlocksTransfer($id);
        }

        // Bloqueo estricto si tiene tickets activos o en garantía (EARS 2.8)
        $ticket = $this->machineRepo->getActiveTicketOrWarranty($id);
        if ($ticket !== null) {
            throw new MachineTransferBlockedException(
                "No se puede trasladar la máquina mientras tenga incidencias activas o en garantía de 48h (ticket {$ticket['ticket_code']}, estado {$ticket['status']}).",
                $ticket['ticket_code'],
                $ticket['status'],
                $id,
                'MACHINE_TRANSFER_BLOCKED'
            );
        }

        // Comprobar que la sede destino existe y está activa (EARS 2.7)
        $targetLocation = $this->locationRepo->findById($targetLocationId, allowDeleted: false);
        if ($targetLocation === null || !$targetLocation->isActive()) {
            throw new InvalidArgumentException(
                "La sede de destino (ID {$targetLocationId}) no existe o no se encuentra activa."
            );
        }

        $cleanFloorWing = trim($floorWing);
        $this->validateFloorWing($cleanFloorWing);

        $previousState = [
            'location_id' => $machine->getLocationId(),
            'floor_wing'  => $machine->getFloorWing(),
            'notes'       => $machine->getNotes(),
        ];

        $this->machineRepo->transfer($id, $targetLocationId, $cleanFloorWing, $notes);
        $transferred = $this->machineRepo->findById($id, withIncident: false, allowDeleted: false);
        if ($transferred === null) {
            throw new MachineNotFoundException('MACHINE_NOT_FOUND', "Error al recuperar máquina {$id} tras el traslado.");
        }

        $newState = [
            'location_id' => $transferred->getLocationId(),
            'floor_wing'  => $transferred->getFloorWing(),
            'notes'       => $transferred->getNotes(),
        ];

        // Auditoría inmutable sincrónica (RF-05, EARS 4.2)
        $this->auditLogger->logMachineEvent(
            $id,
            'MACHINE_TRANSFERRED',
            $actor,
            $previousState,
            $newState,
            [
                'source_location_id' => $machine->getLocationId(),
                'target_location_id' => $targetLocationId,
            ]
        );

        return $transferred;
    }

    /**
     * Da de baja lógica a una máquina operativa (RF-02, EARS 2.10, 2.11).
     * Bloqueado si tiene averías activas o en garantía de 48h.
     *
     * @param int $id
     * @param array{id: int|null, role: string, name: string} $actor
     * @return bool
     * @throws MachineNotFoundException
     * @throws MachineTransferBlockedException
     */
    public function deactivateMachine(int $id, array $actor): bool
    {
        $machine = $this->machineRepo->findById($id, withIncident: false, allowDeleted: false);
        if ($machine === null) {
            throw new MachineNotFoundException('MACHINE_NOT_FOUND', "La máquina con ID {$id} no existe o ya está dada de baja.");
        }

        // Bloqueo estricto si tiene tickets activos o en garantía (EARS 2.10)
        $ticket = $this->machineRepo->getActiveTicketOrWarranty($id);
        if ($ticket !== null) {
            throw new MachineTransferBlockedException(
                "No se puede dar de baja la máquina porque tiene la incidencia activa {$ticket['ticket_code']} en estado {$ticket['status']}.",
                $ticket['ticket_code'],
                $ticket['status'],
                $id,
                'MACHINE_DEACTIVATION_BLOCKED'
            );
        }

        $this->machineRepo->softDelete($id);

        // Auditoría inmutable sincrónica (RF-05, EARS 4.3)
        $this->auditLogger->logMachineEvent(
            $id,
            'MACHINE_DEACTIVATED',
            $actor,
            ['is_active' => true],
            ['is_active' => false],
            ['reason' => 'Baja administrativa']
        );

        return true;
    }

    /**
     * Reactiva una máquina dada de baja con reubicación obligatoria si la sede original está inactiva (RF-02, EARS 2.12, 2.13).
     *
     * @param int $id
     * @param array{id: int|null, role: string, name: string} $actor
     * @param int|null $targetLocationId Sede activa destino si se reubica.
     * @param string|null $floorWing Nueva planta/ala si se reubica.
     * @return Machine
     * @throws MachineNotFoundException
     * @throws InvalidArgumentException
     */
    public function reactivateMachine(
        int $id,
        array $actor,
        ?int $targetLocationId = null,
        ?string $floorWing = null
    ): Machine {
        $machine = $this->machineRepo->findById($id, withIncident: false, allowDeleted: true);
        if ($machine === null) {
            throw new MachineNotFoundException('MACHINE_NOT_FOUND', "La máquina con ID {$id} no existe.");
        }

        if ($machine->isActive()) {
            return $machine;
        }

        // Verificar si la sede original está activa
        $origLocation = $this->locationRepo->findById($machine->getLocationId(), allowDeleted: false);
        $origLocationActive = ($origLocation !== null && $origLocation->isActive());

        $transferredOnReactivation = false;

        if (!$origLocationActive) {
            // Sede original inactiva: reubicación obligatoria (EARS 2.13)
            if ($targetLocationId === null || $floorWing === null || trim($floorWing) === '') {
                throw new InvalidArgumentException(
                    "La sede original de la máquina está dada de baja. Debe especificar obligatoriamente una sede activa (target_location_id) y una planta/ala (floor_wing) para reactivarla."
                );
            }

            $targetLoc = $this->locationRepo->findById($targetLocationId, allowDeleted: false);
            if ($targetLoc === null || !$targetLoc->isActive()) {
                throw new InvalidArgumentException(
                    "La nueva sede de asignación (ID {$targetLocationId}) no existe o no se encuentra activa."
                );
            }

            $cleanFloorWing = trim($floorWing);
            $this->validateFloorWing($cleanFloorWing);

            $this->machineRepo->restoreWithLocation($id, $targetLocationId, $cleanFloorWing);
            $transferredOnReactivation = true;
        } else {
            // Sede original activa: reubicación opcional
            if ($targetLocationId !== null && $targetLocationId !== $machine->getLocationId()) {
                $targetLoc = $this->locationRepo->findById($targetLocationId, allowDeleted: false);
                if ($targetLoc === null || !$targetLoc->isActive()) {
                    throw new InvalidArgumentException(
                        "La nueva sede de asignación (ID {$targetLocationId}) no existe o no se encuentra activa."
                    );
                }

                $cleanFloorWing = trim((string)$floorWing);
                $this->validateFloorWing($cleanFloorWing);

                $this->machineRepo->restoreWithLocation($id, $targetLocationId, $cleanFloorWing);
                $transferredOnReactivation = true;
            } else {
                $this->machineRepo->restoreWithLocation($id, null, null);
            }
        }

        $reactivated = $this->machineRepo->findById($id, withIncident: false, allowDeleted: false);
        if ($reactivated === null) {
            throw new MachineNotFoundException('MACHINE_NOT_FOUND', "Error al recuperar la máquina {$id} tras reactivarla.");
        }

        $recallQuarantine = $this->applyReactivationRecallQuarantine($reactivated);

        // Auditoría inmutable sincrónica (RF-05, EARS 4.4)
        $this->auditLogger->logMachineEvent(
            $id,
            'MACHINE_REACTIVATED',
            $actor,
            [
                'is_active'   => false,
                'location_id' => $machine->getLocationId(),
            ],
            [
                'is_active'   => true,
                'location_id' => $reactivated->getLocationId(),
                'sanitary_status' => $recallQuarantine ? 'QUARANTINE' : ($reactivated->getSanitaryStatus() ?? 'OK'),
            ],
            [
                'transferred_on_reactivation' => $transferredOnReactivation,
                'batch_recall_cautionary_quarantine' => $recallQuarantine,
            ]
        );

        return $reactivated;
    }

    /**
     * Bloquea el traslado mientras la máquina conserve objetivos PENDING de
     * una campaña ACTIVE (Q4=A).
     */
    private function hasPendingBatchRecall(int $machineId): bool
    {
        if ($this->pdo === null || $machineId <= 0) {
            return false;
        }

        $stmt = $this->pdo->prepare(
            "SELECT 1
               FROM batch_recall_machine_targets mt
               JOIN batch_recall_campaigns c ON c.id = mt.campaign_id
              WHERE mt.machine_id = :machine_id
                AND mt.status = 'PENDING'
                AND c.status = 'ACTIVE'
              LIMIT 1"
        );
        $stmt->execute([':machine_id' => $machineId]);

        return $stmt->fetchColumn() !== false;
    }

    /**
     * Sella en cuarentena una máquina reactivada que conserva un lote
     * bloqueado en el planograma (QA-9).
     */
    private function applyReactivationRecallQuarantine(Machine $machine): bool
    {
        if ($this->pdo === null || $machine->getId() === null) {
            return false;
        }

        $stmt = $this->pdo->prepare(
            "SELECT c.id AS campaign_id, c.status, c.batch_code, c.product_id,
                    sl.slot_code, sl.current_estimated_qty, l.name AS location_name
               FROM machine_planogram_slots sl
               JOIN vending_products p ON p.id = sl.product_id
               JOIN batch_recall_campaigns c
                 ON c.product_id = sl.product_id
                AND c.batch_code = sl.current_batch_code
                AND c.status IN ('ACTIVE', 'CLOSED')
               JOIN locations l ON l.id = :location_id
              WHERE sl.machine_id = :machine_id
                AND sl.is_active = TRUE
                AND sl.current_estimated_qty > 0
              ORDER BY c.id ASC, sl.slot_code ASC"
        );
        $stmt->execute([
            ':location_id' => $machine->getLocationId(),
            ':machine_id' => (int)$machine->getId(),
        ]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        if ($rows === []) {
            return false;
        }

        $byCampaign = [];
        foreach ($rows as $row) {
            $campaignId = (int)$row['campaign_id'];
            $byCampaign[$campaignId]['status'] = (string)$row['status'];
            $byCampaign[$campaignId]['slots'][] = (string)$row['slot_code'];
            $byCampaign[$campaignId]['units'] = ($byCampaign[$campaignId]['units'] ?? 0)
                + (int)$row['current_estimated_qty'];
            $byCampaign[$campaignId]['location_name'] = (string)$row['location_name'];
        }

        $targetRepository = new PdoBatchRecallTargetRepository($this->pdo);
        foreach ($byCampaign as $campaignId => $campaign) {
            if ($campaign['status'] !== 'ACTIVE') {
                continue;
            }

            $exists = $this->pdo->prepare(
                'SELECT 1 FROM batch_recall_machine_targets WHERE campaign_id = :campaign_id AND machine_id = :machine_id LIMIT 1'
            );
            $exists->execute([':campaign_id' => $campaignId, ':machine_id' => (int)$machine->getId()]);
            if ($exists->fetchColumn() !== false) {
                continue;
            }

            $targetRepository->insertMachineTarget(new BatchRecallMachineTarget(
                null,
                $campaignId,
                (int)$machine->getId(),
                (string)$machine->getCode(),
                $machine->getLocationId(),
                (string)$campaign['location_name'],
                BatchRecallTargetOrigin::DIRECT_LIVE_SLOT,
                array_values(array_unique($campaign['slots'])),
                (int)$campaign['units'],
                $machine->getSanitaryStatus() ?? 'OK',
                true,
                BatchRecallMachineTargetStatus::PENDING,
                null,
                null,
                0.0,
                null,
                null
            ));
        }

        $pdoUpdate = $this->pdo->prepare(
            "UPDATE machines
                SET sanitary_status = 'QUARANTINE', updated_at = CURRENT_TIMESTAMP
              WHERE id = :machine_id"
        );
        $pdoUpdate->execute([':machine_id' => (int)$machine->getId()]);

        return true;
    }

    private function validateCode(string $code): void
    {
        if (!preg_match('/^[A-Z0-9-]{3,32}$/', $code)) {
            throw new InvalidArgumentException(
                "El código de máquina '{$code}' no es válido. Debe contener entre 3 y 32 caracteres alfanuméricos en mayúsculas o guiones (ej: VEND-0101)."
            );
        }
    }

    private function validateModel(string $model): void
    {
        if (mb_strlen($model) < 2 || mb_strlen($model) > 100) {
            throw new InvalidArgumentException(
                'El modelo de máquina es obligatorio y debe tener entre 2 y 100 caracteres.'
            );
        }
    }

    private function validateFloorWing(string $floorWing): void
    {
        if (mb_strlen($floorWing) < 2 || mb_strlen($floorWing) > 100) {
            throw new InvalidArgumentException(
                'La ubicación física interna (planta/ala) es obligatoria y debe tener entre 2 y 100 caracteres.'
            );
        }
    }

    private function validateMachineType(string $type): MachineType
    {
        try {
            return MachineType::fromString($type);
        } catch (\InvalidArgumentException $e) {
            throw new InvalidArgumentException(
                "La tipología sanitaria '{$type}' no es válida. Tipos permitidos: " . implode(', ', MachineType::values())
            );
        }
    }
}
