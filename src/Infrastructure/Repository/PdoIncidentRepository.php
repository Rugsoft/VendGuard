<?php

declare(strict_types=1);

namespace VendGuard\Infrastructure\Repository;

use DateTimeImmutable;
use DomainException;
use InvalidArgumentException;
use PDO;
use PDOException;
use PDOStatement;
use RuntimeException;
use Throwable;
use VendGuard\Core\Domain\Enum\IncidentAssignmentSource;
use VendGuard\Core\Domain\Enum\IncidentUnassignmentReasonType;
use VendGuard\Core\Domain\Exception\AssignmentStateChangedException;
use VendGuard\Core\Domain\Exception\ChronicIncidentException;
use VendGuard\Core\Domain\Exception\DuplicateIncidentException;
use VendGuard\Core\Domain\Exception\InvalidTransitionException;
use VendGuard\Core\Domain\Exception\TicketCodeCollisionException;
use VendGuard\Core\Domain\Exception\WarrantyExpiredException;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Model\Incident;
use VendGuard\Core\Domain\Model\IncidentComment;
use VendGuard\Core\Domain\Model\IncidentHistory;
use VendGuard\Core\Domain\Model\Location;
use VendGuard\Core\Domain\Model\Machine;
use VendGuard\Core\Domain\Model\MachineType;
use VendGuard\Core\Domain\Repository\IncidentAssignmentAuditRepositoryInterface;
use VendGuard\Core\Domain\Repository\IncidentNotificationCycleRepositoryInterface;
use VendGuard\Core\Domain\Repository\IncidentPauseTransitionRepositoryInterface;
use VendGuard\Core\Domain\Repository\IncidentReopenNotificationInterface;
use VendGuard\Core\Domain\Repository\IncidentCustodyReleaseInterface;
use VendGuard\Core\Domain\Repository\IncidentRepositoryInterface;
use VendGuard\Core\Domain\Repository\IncidentRowLockRepositoryInterface;
use VendGuard\Core\Domain\Repository\OpportunisticIncidentRepositoryInterface;
use VendGuard\Core\Domain\Repository\IncidentSiteResponseRepositoryInterface;
use VendGuard\Core\Domain\Repository\IncidentWorkshopNotesRepositoryInterface;
use VendGuard\Core\Domain\Repository\SanitaryClockCandidateRepositoryInterface;
use VendGuard\Core\Domain\Repository\SanitarySlaWatchRepositoryInterface;
use VendGuard\Core\Domain\Repository\TechnicianRouteBoardRepositoryInterface;
use VendGuard\Core\Domain\ValueObject\IncidentPauseReasonCategory;
use VendGuard\Core\Domain\ValueObject\IncidentStatus;
use VendGuard\Core\Domain\ValueObject\UrgencyLevel;
use VendGuard\Core\Service\ResolutionTaxonomyHistoryParser;
use VendGuard\Core\Service\SlaTargetCalculator;
use VendGuard\Core\Service\OpportunisticLocationEligibilityPolicy;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Database\UniqueViolationDetector;
use VendGuard\Infrastructure\Dialect\SqlDialectAdapter;

/**
 * PdoIncidentRepository
 * 
 * Implementación de persistencia con PDO para el ciclo de vida de Incidencias e Historial.
 * Garantiza transaccionalidad atómica en la creación, inmutabilidad de la auditoría y
 * cumplimiento estricto del mandato constitucional de Soft Delete (RNF-03).
 *
 * Los identificadores se escriben desnudos —los dos motores admiten así todo el esquema— y las
 * diferencias que no tienen forma común se le piden al adaptador de dialecto, que es el punto
 * único de traducción (RF-01.5, T-HYBRID-25): el booleano literal (D-3), la condición de
 * expediente activo (D-6, Art. V.2 y V.6) y la aritmética de intervalos de las ventanas de 48 h.
 * El orden del triaje no es una diferencia de dialecto —tiene forma común—, pero tampoco se
 * escribe a mano dos veces: se deriva del rango de prioridad que declara el dominio.
 */
class PdoIncidentRepository implements IncidentRepositoryInterface, IncidentRowLockRepositoryInterface, IncidentSiteResponseRepositoryInterface, SanitaryClockCandidateRepositoryInterface, SanitarySlaWatchRepositoryInterface, TechnicianRouteBoardRepositoryInterface, IncidentNotificationCycleRepositoryInterface, IncidentReopenNotificationInterface, OpportunisticIncidentRepositoryInterface, IncidentAssignmentAuditRepositoryInterface, IncidentPauseTransitionRepositoryInterface, IncidentCustodyReleaseInterface, IncidentWorkshopNotesRepositoryInterface
{
    /**
     * Marcadores canónicos de las notas de auditoría de la pausa (RF-01.4).
     *
     * El detalle que no tiene columna propia (causa legible y justificación al pausar;
     * duración y nota al reanudar) viaja dentro de `incident_history.action_note`. Se
     * documentan aquí porque son el contrato de lectura de la línea de tiempo del
     * expediente y de futuras auditorías, igual que el marcador `Motivo: ` de las
     * reasignaciones. Se usa `Justificación: ` —y no `Motivo: `— a propósito: ese otro
     * marcador ya identifica el motivo de reasignación en
     * `CoordinatorIncidentDetailService::findReassignmentReason()`.
     */
    private const PAUSE_NOTE_CAUSE_MARKER = ' Causa: ';
    private const PAUSE_NOTE_REASON_MARKER = ' Justificación: ';
    private const RESUME_NOTE_DURATION_MARKER = ' Duración del intervalo de pausa: ';
    private const RESUME_NOTE_NOTE_MARKER = ' Nota: ';

    private PDO $pdo;

    private SqlDialectAdapter $dialect;

    /** Regla pura que fija la ventana de gracia visible (1800 s) y su tolerancia (2100 s). */
    private OpportunisticLocationEligibilityPolicy $opportunisticEligibilityPolicy;

    public function __construct(?PDO $pdo = null)
    {
        $this->pdo = $pdo ?? ConnectionFactory::getConnection();
        $this->dialect = SqlDialectAdapter::forConnection($this->pdo);
        $this->opportunisticEligibilityPolicy = new OpportunisticLocationEligibilityPolicy();
    }

    /**
     * Orden declarado del triaje: la criticidad que el dominio ya jerarquiza (RF-05, EARS 5.1).
     *
     * El motor local ordena con `FIELD()`, que no existe en el motor nuevo; el orden, en cambio,
     * no es una diferencia de dialecto: es una regla del dominio —`UrgencyLevel::priorityRank()`—
     * y tiene una forma común a los dos motores, la expresión `CASE`. Se compone una sola vez aquí,
     * en orden ascendente de posición (mayor prioridad primero) y con `ELSE 0`, que reproduce el
     * cero que `FIELD` devuelve para un valor fuera de la lista, de modo que la consulta no
     * duplica la regla ni cambia de comportamiento según el motor.
     */
    private function triageOrderExpression(): string
    {
        $byPriority = [];
        foreach (UrgencyLevel::cases() as $urgency) {
            $byPriority[$urgency->priorityRank()] = $urgency->value;
        }
        krsort($byPriority);

        $cases = [];
        $position = 1;
        foreach ($byPriority as $urgencyValue) {
            $cases[] = sprintf("WHEN '%s' THEN %d", $urgencyValue, $position++);
        }

        return 'CASE i.urgency ' . implode(' ', $cases) . ' ELSE 0 END';
    }

    /**
     * Orden de la hoja de ruta con la Parada #1 agrupada (Módulo 16 · RF-02.1).
     *
     * Las intervenciones `IN_PROGRESS` suben al frente y se agrupan por sede —un bloque
     * contiguo por edificio, que es la Parada #1—, y dentro del bloque mandan la urgencia,
     * el SLA restante y el inicio real. El resto de estados conserva el triaje de siempre
     * (criticidad y antigüedad).
     *
     * Se usa en `findAssignedToTechnician()` y en `findRouteBoard()` a propósito: los dos
     * caminos publican la misma bandeja y el caso 9.2 de `TechnicianRouteEndpointTest`
     * certifica que el tablero y el listado ordinario proyectan el MISMO orden. Una regla,
     * una expresión, dos lecturas.
     */
    private function routeOrderExpression(): string
    {
        return "CASE WHEN i.status = 'IN_PROGRESS' THEN 0 ELSE 1 END ASC, "
            . "CASE WHEN i.status = 'IN_PROGRESS' THEN i.location_id ELSE NULL END ASC, "
            . $this->triageOrderExpression() . ' ASC, '
            . 'CASE WHEN i.sla_target_at IS NULL THEN 1 ELSE 0 END ASC, i.sla_target_at ASC, '
            . 'CASE WHEN i.started_at IS NULL THEN 1 ELSE 0 END ASC, i.started_at ASC, '
            . 'i.created_at ASC, i.id ASC';
    }

    /**
     * Inserta una nueva incidencia y registra su evento inicial en `incident_history`
     * de forma atómica bajo una transacción PDO.
     *
     * @param Incident $incident
     * @param int|null $userId
     * @param string|null $initialNote
     * @return Incident
     * @throws DuplicateIncidentException Si la máquina ya tiene una incidencia activa.
     */
    public function create(Incident $incident, ?int $userId = null, ?string $initialNote = null): Incident
    {
        $isOwnTransaction = !$this->pdo->inTransaction();

        if ($isOwnTransaction) {
            $this->pdo->beginTransaction();
        }

        // Punto de retorno cuando la inserción vive dentro de una transacción ajena.
        //
        // El motor único deja la transacción **abortada** tras cualquier error hasta que se
        // deshace. Sin este `SAVEPOINT`, la traducción del duplicado —que necesita leer el
        // ticket activo para devolverlo en el 409— consultaba dentro de esa transacción
        // abortada y moría con `25P02 current transaction is aborted`: el 409 de negocio se
        // convertía en un 500. Lo descubrió la carrera G8 (portal de sede con notificaciones
        // activas: el alta se envuelve en su unidad de trabajo y el duplicado se traduce dentro
        // de ella). PostgreSQL y MariaDB comparten la forma, así que el punto no es de dialecto.
        // En PostgreSQL el `SAVEPOINT` viaja como prefijo de la misma sentencia preparada que
        // hace el alta: sigue existiendo el punto de retorno, pero no cuesta una ida y vuelta.
        $savepoint = $isOwnTransaction ? null : 'vg_incident_insert_' . bin2hex(random_bytes(4));
        if ($savepoint !== null && !$this->dialect->isPostgres()) {
            $this->pdo->exec('SAVEPOINT ' . $savepoint);
        }

        // El alta sin compromiso de SLA conserva su vencimiento nulo: el repositorio no
        // inventa un objetivo que el dominio no declaró (Módulo 11, RNF-01). Los canales
        // del Módulo 30 sellan su objetivo antes de llegar aquí.
        $slaTargetAt = $incident->getSlaTargetAt();

        try {
            if ($this->dialect->isPostgres()) {
                $sql = "
                    WITH existing_check AS (
                        SELECT id AS ex_id, ticket_code AS ex_ticket_code, status AS ex_status, resolved_at AS ex_resolved_at
                        FROM incidents i
                        WHERE i.machine_id = :machine_id
                          AND i.deleted_at IS NULL
                          AND (
                              (i.status NOT IN ('CLOSED', 'CANCELLED'))
                              OR (i.status = 'RESOLVED' AND i.resolved_at IS NOT NULL AND i.resolved_at >= NOW() - INTERVAL '48 HOUR')
                          )
                        ORDER BY CASE WHEN i.status != 'RESOLVED' THEN 0 ELSE 1 END ASC, i.resolved_at DESC, i.id DESC
                        LIMIT 1
                    ),
                    new_inc AS (
                        INSERT INTO incidents (
                            ticket_code,
                            machine_id,
                            location_id,
                            assigned_technician_id,
                            reporter_name,
                            reporter_phone,
                            reporter_email,
                            cycle_started_at,
                            category,
                            dispatch_level,
                            level1_issue_type,
                            description,
                            retained_money_amount,
                            photo_path,
                            urgency,
                            status,
                            assigned_at,
                            started_at,
                            pending_parts_reason,
                            resolution_diagnosis,
                            resolution_action,
                            resolved_at,
                            reopen_reason,
                            reopened_at,
                            closed_at,
                            cancellation_reason,
                            cancelled_at,
                            sla_target_at,
                            sla_tier_snapshot,
                            sla_target_minutes,
                            opportunistic_mode,
                            opportunistic_origin_reason,
                            opportunistic_informant_name,
                            chronic_predecessor_incident_id,
                            root_cause_id,
                            standard_solution_id,
                            root_cause_code_snapshot,
                            root_cause_category_snapshot,
                            root_cause_name_snapshot,
                            standard_solution_code_snapshot,
                            standard_solution_name_snapshot
                        )
                        SELECT
                            :ticket_code,
                            :machine_id,
                            :location_id,
                            :assigned_technician_id,
                            :reporter_name,
                            :reporter_phone,
                            :reporter_email,
                            :cycle_started_at,
                            :category,
                            :dispatch_level,
                            :level1_issue_type,
                            :description,
                            :retained_money_amount,
                            :photo_path,
                            :urgency,
                            :status,
                            :assigned_at,
                            :started_at,
                            :pending_parts_reason,
                            :resolution_diagnosis,
                            :resolution_action,
                            :resolved_at,
                            :reopen_reason,
                            :reopened_at,
                            :closed_at,
                            :cancellation_reason,
                            :cancelled_at,
                            :sla_target_at,
                            :sla_tier_snapshot,
                            :sla_target_minutes,
                            :opportunistic_mode,
                            :opportunistic_origin_reason,
                            :opportunistic_informant_name,
                            :chronic_predecessor_incident_id,
                            :root_cause_id,
                            :standard_solution_id,
                            :root_cause_code_snapshot,
                            :root_cause_category_snapshot,
                            :root_cause_name_snapshot,
                            :standard_solution_code_snapshot,
                            :standard_solution_name_snapshot
                        WHERE NOT EXISTS (SELECT 1 FROM existing_check)
                        RETURNING id, status
                    ),
                    new_hist AS (
                        INSERT INTO incident_history (
                            incident_id,
                            user_id,
                            from_status,
                            to_status,
                            action_note
                        )
                        SELECT
                            new_inc.id,
                            :user_id,
                            NULL,
                            new_inc.status,
                            :action_note
                        FROM new_inc
                        RETURNING id
                    )
                    SELECT 
                        new_inc.id AS created_id,
                        ex.ex_ticket_code,
                        ex.ex_status
                    FROM (SELECT 1) _dummy
                    LEFT JOIN new_inc ON true
                    LEFT JOIN existing_check ex ON true;
                ";

                // One protocol round trip: PostgreSQL accepts the savepoint as a prefix
                // of the prepared statement and returns the CTE result as the last rowset.
                if ($savepoint !== null) {
                    $sql = 'SAVEPOINT ' . $savepoint . ";\n" . $sql;
                }

                $stmt = $this->pdo->prepare($sql);
                $stmt->bindValue(':ticket_code', $incident->getTicketCode(), PDO::PARAM_STR);
                $stmt->bindValue(':machine_id', $incident->getMachineId(), PDO::PARAM_INT);
                $stmt->bindValue(':location_id', $incident->getLocationId(), PDO::PARAM_INT);
                $stmt->bindValue(':assigned_technician_id', $incident->getAssignedTechnicianId(), $incident->getAssignedTechnicianId() !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
                $stmt->bindValue(':reporter_name', $incident->getReporterName(), $incident->getReporterName() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':reporter_phone', $incident->getReporterPhone(), $incident->getReporterPhone() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':reporter_email', $incident->getReporterEmail(), $incident->getReporterEmail() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(
                    ':cycle_started_at',
                    $incident->getCycleStartedAt() ?? $incident->getCreatedAt() ?? date('Y-m-d H:i:sP'),
                    PDO::PARAM_STR
                );
                $stmt->bindValue(':category', $incident->getCategory()->value, PDO::PARAM_STR);
                $stmt->bindValue(':dispatch_level', $incident->getDispatchLevel()->value, PDO::PARAM_STR);
                $stmt->bindValue(
                    ':level1_issue_type',
                    $incident->getLevel1IssueType()?->value,
                    $incident->getLevel1IssueType() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL
                );
                $stmt->bindValue(':description', $incident->getDescription(), PDO::PARAM_STR);
                $stmt->bindValue(':retained_money_amount', $incident->getRetainedMoneyAmount(), $incident->getRetainedMoneyAmount() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':photo_path', $incident->getPhotoPath(), $incident->getPhotoPath() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                // Vencimiento contractual (Módulo 30): el perfil y el objetivo quedan
                // sellados en el alta; si el llamador no trae vencimiento, se ancla al
                // created_at efectivo más el descuento ya acumulado.
                $stmt->bindValue(':sla_target_at', $slaTargetAt, PDO::PARAM_STR);
                $stmt->bindValue(':sla_tier_snapshot', $incident->getSlaTierSnapshot()->value, PDO::PARAM_STR);
                $stmt->bindValue(':sla_target_minutes', $incident->getSlaTargetMinutes(), PDO::PARAM_INT);
                $stmt->bindValue(':urgency', $incident->getUrgency()->value, PDO::PARAM_STR);
                $stmt->bindValue(':status', $incident->getStatus()->value, PDO::PARAM_STR);
                $stmt->bindValue(':assigned_at', $incident->getAssignedAt(), $incident->getAssignedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':started_at', $incident->getStartedAt(), $incident->getStartedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':pending_parts_reason', $incident->getPendingPartsReason(), $incident->getPendingPartsReason() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':resolution_diagnosis', $incident->getResolutionDiagnosis(), $incident->getResolutionDiagnosis() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':resolution_action', $incident->getResolutionAction(), $incident->getResolutionAction() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':resolved_at', $incident->getResolvedAt(), $incident->getResolvedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':reopen_reason', $incident->getReopenReason(), $incident->getReopenReason() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':reopened_at', $incident->getReopenedAt(), $incident->getReopenedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':closed_at', $incident->getClosedAt(), $incident->getClosedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':cancellation_reason', $incident->getCancellationReason(), $incident->getCancellationReason() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':cancelled_at', $incident->getCancelledAt(), $incident->getCancelledAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                // Metadatos oportunistas del alta `NEW` (Módulo 16): la modalidad y su
                // submotivo viajan juntos y la coherencia ya la validó el agregado.
                $stmt->bindValue(':opportunistic_mode', $incident->getOpportunisticMode()?->value, $incident->getOpportunisticMode() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':opportunistic_origin_reason', $incident->getOpportunisticOriginReason()?->value, $incident->getOpportunisticOriginReason() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':opportunistic_informant_name', $incident->getOpportunisticInformantName(), $incident->getOpportunisticInformantName() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':chronic_predecessor_incident_id', $incident->getChronicPredecessorIncidentId(), $incident->getChronicPredecessorIncidentId() !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
                $this->bindResolutionTaxonomy($stmt, $incident);
                $stmt->bindValue(':user_id', $userId, $userId !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
                $note = $initialNote ?? 'Aviso creado por el responsable de sede';
                $stmt->bindValue(':action_note', $note, PDO::PARAM_STR);

                $stmt->execute();
                $row = $stmt->fetch(PDO::FETCH_ASSOC);

                if ($row && isset($row['created_id']) && $row['created_id'] !== null) {
                    if ($isOwnTransaction) {
                        $this->pdo->commit();
                    }
                    $createdIncident = $incident->withId((int)$row['created_id']);
                    if ($slaTargetAt !== null) {
                        $createdIncident = $createdIncident->withRecalculatedSlaTarget(
                            $incident->getSlaTargetMinutes(),
                            new DateTimeImmutable($slaTargetAt)
                        );
                    }

                    return $createdIncident;
                }

                if ($isOwnTransaction && $this->pdo->inTransaction()) {
                    $this->pdo->rollBack();
                }

                $ticket = (string)($row['ex_ticket_code'] ?? 'ACTIVO');
                $st = (string)($row['ex_status'] ?? 'REGISTERED');

                if ($st === \VendGuard\Core\Domain\ValueObject\IncidentStatus::RESOLVED->value) {
                    throw new DuplicateIncidentException(
                        'MACHINE_IN_WARRANTY',
                        "Esta máquina fue reparada recientemente (Ticket #{$ticket}). Si el fallo persiste, pulsa en 'Reabrir incidencia'.",
                        $ticket,
                        $st,
                        409
                    );
                }

                throw new DuplicateIncidentException(
                    'MACHINE_HAS_ACTIVE_INCIDENT',
                    "Esta máquina ya cuenta con un aviso activo (Ticket #{$ticket}) en estado {$st}.",
                    $ticket,
                    $st,
                    409
                );
            }

            // 1. Detección preventiva de duplicados y control de garantía (Artículo V Constitución / Algoritmo 3.2)
            $existing = $this->findActiveOrResolvedByMachineId($incident->getMachineId());
            if ($existing !== null) {
                if ($isOwnTransaction && $this->pdo->inTransaction()) {
                    $this->pdo->rollBack();
                }

                if ($existing->getStatus() === \VendGuard\Core\Domain\ValueObject\IncidentStatus::RESOLVED) {
                    throw new DuplicateIncidentException(
                        'MACHINE_IN_WARRANTY',
                        "Esta máquina fue reparada recientemente (Ticket #{$existing->getTicketCode()}). Si el fallo persiste, pulsa en 'Reabrir incidencia'.",
                        $existing->getTicketCode(),
                        $existing->getStatus()->value,
                        409
                    );
                }

                throw new DuplicateIncidentException(
                    'MACHINE_HAS_ACTIVE_INCIDENT',
                    "Esta máquina ya cuenta con un aviso activo (Ticket #{$existing->getTicketCode()}) en estado {$existing->getStatus()->value}.",
                    $existing->getTicketCode(),
                    $existing->getStatus()->value,
                    409
                );
            }

            $sql = "
                INSERT INTO incidents (
                    ticket_code,
                    machine_id,
                    location_id,
                    assigned_technician_id,
                    reporter_name,
                    reporter_phone,
                    reporter_email,
                    cycle_started_at,
                    category,
                    dispatch_level,
                    level1_issue_type,
                    description,
                    retained_money_amount,
                    photo_path,
                    urgency,
                    status,
                    assigned_at,
                    started_at,
                    pending_parts_reason,
                    resolution_diagnosis,
                    resolution_action,
                    resolved_at,
                    reopen_reason,
                    reopened_at,
                    closed_at,
                    cancellation_reason,
                    cancelled_at,
                    sla_target_at,
                    sla_tier_snapshot,
                    sla_target_minutes,
                    opportunistic_mode,
                    opportunistic_origin_reason,
                    opportunistic_informant_name,
                    chronic_predecessor_incident_id,
                    root_cause_id,
                    standard_solution_id,
                    root_cause_code_snapshot,
                    root_cause_category_snapshot,
                    root_cause_name_snapshot,
                    standard_solution_code_snapshot,
                    standard_solution_name_snapshot
                ) VALUES (
                    :ticket_code,
                    :machine_id,
                    :location_id,
                    :assigned_technician_id,
                    :reporter_name,
                    :reporter_phone,
                    :reporter_email,
                    :cycle_started_at,
                    :category,
                    :dispatch_level,
                    :level1_issue_type,
                    :description,
                    :retained_money_amount,
                    :photo_path,
                    :urgency,
                    :status,
                    :assigned_at,
                    :started_at,
                    :pending_parts_reason,
                    :resolution_diagnosis,
                    :resolution_action,
                    :resolved_at,
                    :reopen_reason,
                    :reopened_at,
                    :closed_at,
                    :cancellation_reason,
                    :cancelled_at,
                    :sla_target_at,
                    :sla_tier_snapshot,
                    :sla_target_minutes,
                    :opportunistic_mode,
                    :opportunistic_origin_reason,
                    :opportunistic_informant_name,
                    :chronic_predecessor_incident_id,
                    :root_cause_id,
                    :standard_solution_id,
                    :root_cause_code_snapshot,
                    :root_cause_category_snapshot,
                    :root_cause_name_snapshot,
                    :standard_solution_code_snapshot,
                    :standard_solution_name_snapshot
                )
            ";

            $stmt = $this->pdo->prepare($sql);
            $stmt->bindValue(':ticket_code', $incident->getTicketCode(), PDO::PARAM_STR);
            $stmt->bindValue(':machine_id', $incident->getMachineId(), PDO::PARAM_INT);
            $stmt->bindValue(':location_id', $incident->getLocationId(), PDO::PARAM_INT);
            $stmt->bindValue(':assigned_technician_id', $incident->getAssignedTechnicianId(), $incident->getAssignedTechnicianId() !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
            $stmt->bindValue(':reporter_name', $incident->getReporterName(), $incident->getReporterName() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':reporter_phone', $incident->getReporterPhone(), $incident->getReporterPhone() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':reporter_email', $incident->getReporterEmail(), $incident->getReporterEmail() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(
                ':cycle_started_at',
                $incident->getCycleStartedAt() ?? $incident->getCreatedAt() ?? date('Y-m-d H:i:sP'),
                PDO::PARAM_STR
            );
            $stmt->bindValue(':category', $incident->getCategory()->value, PDO::PARAM_STR);
            $stmt->bindValue(':dispatch_level', $incident->getDispatchLevel()->value, PDO::PARAM_STR);
            $stmt->bindValue(
                ':level1_issue_type',
                $incident->getLevel1IssueType()?->value,
                $incident->getLevel1IssueType() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL
            );
            $stmt->bindValue(':description', $incident->getDescription(), PDO::PARAM_STR);
            $stmt->bindValue(':retained_money_amount', $incident->getRetainedMoneyAmount(), $incident->getRetainedMoneyAmount() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':photo_path', $incident->getPhotoPath(), $incident->getPhotoPath() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            // Vencimiento contractual (Módulo 16, RF-04.2): el alta oportunista lo calcula
            // en el dominio y viaja con el expediente; los demás canales siguen insertando
            // `NULL` sin cambiar su comportamiento.
            $stmt->bindValue(':sla_target_at', $incident->getSlaTargetAt(), $incident->getSlaTargetAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':urgency', $incident->getUrgency()->value, PDO::PARAM_STR);
            $stmt->bindValue(':status', $incident->getStatus()->value, PDO::PARAM_STR);
            $stmt->bindValue(':assigned_at', $incident->getAssignedAt(), $incident->getAssignedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':started_at', $incident->getStartedAt(), $incident->getStartedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':pending_parts_reason', $incident->getPendingPartsReason(), $incident->getPendingPartsReason() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':resolution_diagnosis', $incident->getResolutionDiagnosis(), $incident->getResolutionDiagnosis() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':resolution_action', $incident->getResolutionAction(), $incident->getResolutionAction() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':resolved_at', $incident->getResolvedAt(), $incident->getResolvedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':reopen_reason', $incident->getReopenReason(), $incident->getReopenReason() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':reopened_at', $incident->getReopenedAt(), $incident->getReopenedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':closed_at', $incident->getClosedAt(), $incident->getClosedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':cancellation_reason', $incident->getCancellationReason(), $incident->getCancellationReason() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':cancelled_at', $incident->getCancelledAt(), $incident->getCancelledAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            // Metadatos oportunistas del alta `NEW` (Módulo 16).
            $stmt->bindValue(':opportunistic_mode', $incident->getOpportunisticMode()?->value, $incident->getOpportunisticMode() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':opportunistic_origin_reason', $incident->getOpportunisticOriginReason()?->value, $incident->getOpportunisticOriginReason() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':opportunistic_informant_name', $incident->getOpportunisticInformantName(), $incident->getOpportunisticInformantName() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
            $stmt->bindValue(':chronic_predecessor_incident_id', $incident->getChronicPredecessorIncidentId(), $incident->getChronicPredecessorIncidentId() !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
            $this->bindResolutionTaxonomy($stmt, $incident);

            $stmt->execute();
            $newId = (int)$this->pdo->lastInsertId();

            // Insertar primer registro en incident_history dentro de la misma transacción
            $note = $initialNote ?? 'Aviso creado por el responsable de sede';
            $this->insertHistory(
                $newId,
                $userId,
                null,
                $incident->getStatus()->value,
                $note
            );

            // The savepoint is deliberately left to the enclosing transaction: COMMIT
            // releases it. Releasing it here would add one network round trip to every
            // create and spend the RNF-01 budget without changing isolation or durability.
            if ($isOwnTransaction) {
                $this->pdo->commit();
            }

            // Evitar round-trip redundante de relectura completa tras inserción (T-HYBRID-27)
            return $incident
                ->withRecalculatedSlaTarget($incident->getSlaTargetMinutes(), new DateTimeImmutable($slaTargetAt))
                ->withId($newId);
        } catch (PDOException $e) {
            if ($savepoint !== null) {
                // Deshacer sólo lo intentado por esta alta y devolver la transacción del
                // llamador a un estado utilizable: es lo que permite leer el ticket activo
                // para el 409 y, en el alta por ticket, reintentar con un código nuevo.
                try {
                    $this->pdo->exec('ROLLBACK TO SAVEPOINT ' . $savepoint);
                } catch (Throwable $savepointFailure) {
                    error_log('[vendguard] No se pudo volver al punto de retorno del alta: ' . $savepointFailure);
                }
            } elseif ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }

            // Colisión del código de ticket (`uq_incidents_ticket_code`). No es un
            // duplicado de máquina: el código se genera al azar y dos altas simultáneas
            // pueden caer en el mismo. La excepción propia permite que la capa de
            // aplicación reintente la unidad de trabajo con un código nuevo (EARS 2.4);
            // sin esta traducción la carrera escapaba como `PDOException` y el aviso
            // moría en un 500 que ningún reintento podía recuperar.
            if (UniqueViolationDetector::matches($e, 'uq_incidents_ticket_code', 'incidents_ticket_code')) {
                throw new TicketCodeCollisionException($incident->getTicketCode());
            }

            // Detección de duplicado por el índice único condicional `uq_machine_active_ticket`.
            // La pregunta al motor la responde el detector único (SQLSTATE `23505` de PostgreSQL,
            // `23000` y errno `1062` del motor retirado), para que una carrera REAL —dos altas que
            // comprueban a la vez y colisionan en el índice— devuelva el 409 que ofrece asumir el
            // ticket existente en lugar de escapar como `PDOException` y morir en un 500.
            if (UniqueViolationDetector::matches($e, 'uq_machine_active_ticket')) {
                $active = $this->findActiveByMachineId($incident->getMachineId());
                $ticket = $active ? $active->getTicketCode() : 'ACTIVO';
                $st = $active ? $active->getStatus()->value : 'REGISTERED';
                throw new DuplicateIncidentException(
                    'MACHINE_HAS_ACTIVE_INCIDENT',
                    "Esta máquina ya cuenta con un aviso activo (Ticket #{$ticket}) en estado {$st}.",
                    $ticket,
                    $st,
                    409
                );
            }

            throw $e;
        } catch (Throwable $e) {
            if ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Recupera una incidencia por su ID primario.
     */
    public function findById(int $id): ?Incident
    {
        return $this->findByIdUnlocked($id);
    }

    /**
     * Recupera el expediente tomando un bloqueo exclusivo por fila que se mantiene hasta
     * el final de la transacción en curso (RF-02.1, RF-02.2, caso límite §6.2).
     *
     * El bloqueo se pide en DOS pasos a propósito: primero se bloquea la fila del
     * expediente con una sentencia mínima sobre `incidents` y sólo después se hidrata el
     * agregado con sus uniones. Un `FOR UPDATE` sobre el `SELECT` completo —que une
     * máquinas, sedes y usuarios— extendería el bloqueo exclusivo a filas maestras
     * compartidas por toda la operación (la sede entera, el técnico entero), alargando el
     * tiempo de retención mucho más allá del expediente que realmente se está serializando.
     *
     * @param int $id Identificador primario de la incidencia.
     * @return Incident|null Entidad hidratada, o `null` si no existe o está borrada.
     *
     * @throws RuntimeException Si se invoca fuera de una transacción abierta.
     */
    public function findByIdForUpdate(int $id): ?Incident
    {
        if (!$this->pdo->inTransaction()) {
            throw new RuntimeException(
                'La lectura con bloqueo por fila exige una transacción abierta: sin ella el ' .
                'bloqueo se libera al terminar la sentencia y la serialización sería ficticia.'
            );
        }

        if ($this->dialect->isPostgres()) {
            $sql = "
                SELECT 
                    i.*,
                    m.code AS machine_code,
                    m.model AS machine_model,
                    m.machine_type AS machine_type,
                    l.name AS location_name,
                    l.site_code AS location_site_code,
                    m.floor_wing AS machine_floor_wing,
                    l.address AS location_address,
                    l.contact_email AS location_contact_email,
                    u.name AS technician_name
                FROM incidents i
                LEFT JOIN machines m ON i.machine_id = m.id
                LEFT JOIN locations l ON i.location_id = l.id
                LEFT JOIN users u ON i.assigned_technician_id = u.id
                WHERE i.id = :id
                  AND i.deleted_at IS NULL
                FOR UPDATE OF i
                LIMIT 1
            ";
            $stmt = $this->pdo->prepare($sql);
            $stmt->bindValue(':id', $id, PDO::PARAM_INT);
            $stmt->execute();
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            if ($row === false) {
                return null;
            }

            return Incident::fromDatabaseRow($row);
        }

        $lock = $this->pdo->prepare(
            'SELECT id FROM incidents WHERE id = :id AND deleted_at IS NULL FOR UPDATE'
        );
        $lock->bindValue(':id', $id, PDO::PARAM_INT);
        $lock->execute();

        if ($lock->fetch(PDO::FETCH_ASSOC) === false) {
            return null;
        }

        return $this->findByIdUnlocked($id);
    }

    /**
     * Recupera y bloquea la ruta completa de un técnico dentro de la transacción.
     *
     * El `FOR UPDATE OF i` afecta solo a `incidents` —no a las tablas unidas— y se
     * mantiene hasta el COMMIT/ROLLBACK. Se bloquean todas las averías activas de la
     * ruta —incluida `IN_PROGRESS`—, no solo las elegibles para relevo, para que una
     * intervención que pase a `IN_PROGRESS` durante el cierre no pueda escapar de la
     * guardia de RF-04. El filtro excluye el histórico resuelto que conserva al
     * técnico como responsable: bloquearlo alargaría el cierre sin aportar nada a la
     * guardia ni a la foto del relevo.
     *
     * @return list<Incident>
     *
     * @throws RuntimeException Si se invoca fuera de una transacción abierta.
     */
    public function findAssignedToTechnicianForUpdate(int $technicianId): array
    {
        if (!$this->pdo->inTransaction()) {
            throw new RuntimeException(
                'La lectura con bloqueo de la ruta exige una transacción abierta: sin ella el ' .
                'bloqueo se libera al terminar la sentencia y la serialización sería ficticia.'
            );
        }

        $sql = "
            SELECT
                i.*,
                m.code AS machine_code,
                m.model AS machine_model,
                m.machine_type AS machine_type,
                l.name AS location_name,
                l.site_code AS location_site_code,
                u.name AS technician_name
            FROM incidents i
            LEFT JOIN machines m ON i.machine_id = m.id
            LEFT JOIN locations l ON i.location_id = l.id
            LEFT JOIN users u ON i.assigned_technician_id = u.id
            WHERE i.assigned_technician_id = :technician_id
              AND i.deleted_at IS NULL
              AND i.status IN ('ASSIGNED', 'IN_PROGRESS', 'PENDING_PARTS', 'PENDING_INFO')
            ORDER BY i.id ASC
            " . ($this->dialect->isPostgres() ? 'FOR UPDATE OF i' : 'FOR UPDATE');

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':technician_id', $technicianId, PDO::PARAM_INT);
        $stmt->execute();

        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        return array_map(static fn(array $row): Incident => Incident::fromDatabaseRow($row), $rows);
    }

    /**
     * ¿Publicó la sede un comentario público posterior al inicio de la pausa vigente?
     * (RF-05.6, enmienda del Product Owner E-1.)
     *
     * **Por qué la marca se lee del rastro inmutable y no de `incident_comments`.** La
     * tabla de comentarios no distingue al responsable de sede de un informador
     * ciudadano: los dos escriben `author_type = 'REPORTER'` con `user_id = NULL` —el
     * portal de sede porque la sesión de sede no es un usuario interno, y el reporte
     * ciudadano por QR porque `QrReportService` reutiliza el mismo tipo de autor—. Un
     * filtro por esa columna encendería el aviso *«La sede ha respondido»* con un aviso
     * ciudadano llegado en carrera (EARS 4.5), que es exactamente la ficción que la
     * enmienda E-1 quiere erradicar. El único sitio donde la autoría queda con su rol
     * verdadero es `audit_log`, que es append-only por mandato constitucional (Art. III)
     * y registra el rol `SITE_MANAGER` en el mismo camino que publica el mensaje.
     *
     * La comparación temporal viaja al motor: `a.created_at >= i.paused_at` sobre la
     * propia fila del expediente, de modo que el formato lo resuelve MariaDB y no el
     * llamante. El límite es `>=` y no `>` a propósito: `incidents.paused_at` sólo tiene
     * resolución de segundo, así que el orden dentro de un mismo segundo no es
     * reconstruible —negar el aviso porque la sede escribió en el mismo segundo en que
     * arrancó la pausa dejaría la respuesta del técnico pudriéndose en silencio hasta la
     * cancelación de 72 h—, mientras que el falso positivo posible (un mensaje de sede
     * del mismo segundo inmediatamente anterior a la pausa) describe una situación
     * equivalente: la sede acaba de escribir y el técnico está pausado.
     *
     * Una incidencia sin pausa viva cae por `paused_at IS NOT NULL` y devuelve `false`;
     * las notas internas de taller y los mensajes del técnico o de coordinación quedan
     * fuera por su rol.
     */
    public function hasSiteResponseSinceCurrentPause(int $incidentId): bool
    {
        $sql = "SELECT {$this->siteResponseSincePauseExpression('i')} FROM incidents i WHERE i.id = :incident_id";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':incident_id', $incidentId, PDO::PARAM_INT);
        $stmt->execute();

        return (bool)$stmt->fetchColumn();
    }

    /**
     * Una sola definición de la marca «la sede ya respondió en la pausa vigente» (RF-05.6, E-1).
     *
     * La marca es DERIVADA y su definición no es trivial —la autoría se resuelve contra el rastro
     * inmutable y no contra `incident_comments.author_type`—, así que no puede escribirse dos veces:
     * la comparten la consulta de una parada (`hasSiteResponseSinceCurrentPause()`) y el tablero de
     * ruta (`findRouteBoard()`), que la incluye para NO pagar una ida y vuelta por parada pausada
     * (Módulo 12 · T-HYBRID-27).
     *
     * @param string $incidentAlias Alias de la tabla `incidents` en la consulta llamante.
     */
    private function siteResponseSincePauseExpression(string $incidentAlias): string
    {
        return "EXISTS (
                SELECT 1
                FROM audit_log a
                WHERE a.entity_type = 'TICKET'
                  AND a.entity_id = {$incidentAlias}.id
                  AND {$incidentAlias}.paused_at IS NOT NULL
                  AND a.action = 'INCIDENT_COMMENT_ADDED'
                  AND a.user_role = 'SITE_MANAGER'
                  AND a.created_at >= {$incidentAlias}.paused_at
            )";
    }

    /**
     * Lectura ordinaria del agregado (sin bloqueo), compartida por `findById()` y por la
     * hidratación posterior al bloqueo por fila.
     */
    private function findByIdUnlocked(int $id): ?Incident
    {
        $sql = "
            SELECT 
                i.*,
                m.code AS machine_code,
                m.model AS machine_model,
                m.machine_type AS machine_type,
                l.name AS location_name,
                l.site_code AS location_site_code,
                m.floor_wing AS machine_floor_wing,
                l.address AS location_address,
                l.contact_email AS location_contact_email,
                u.name AS technician_name
            FROM incidents i
            LEFT JOIN machines m ON i.machine_id = m.id
            LEFT JOIN locations l ON i.location_id = l.id
            LEFT JOIN users u ON i.assigned_technician_id = u.id
            WHERE i.id = :id
              AND i.deleted_at IS NULL
            LIMIT 1
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':id', $id, PDO::PARAM_INT);
        $stmt->execute();

        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            return null;
        }

        return Incident::fromDatabaseRow($row);
    }

    /**
     * Recupera una incidencia por su código único de ticket.
     */
    public function findByTicketCode(string $ticketCode): ?Incident
    {
        $normalizedCode = strtoupper(trim($ticketCode));

        $sql = "
            SELECT 
                i.*,
                m.code AS machine_code,
                m.model AS machine_model,
                m.machine_type AS machine_type,
                l.name AS location_name,
                l.site_code AS location_site_code,
                m.floor_wing AS machine_floor_wing,
                l.address AS location_address,
                l.contact_email AS location_contact_email,
                u.name AS technician_name
            FROM incidents i
            LEFT JOIN machines m ON i.machine_id = m.id
            LEFT JOIN locations l ON i.location_id = l.id
            LEFT JOIN users u ON i.assigned_technician_id = u.id
            WHERE i.ticket_code = :ticket_code
              AND i.deleted_at IS NULL
            LIMIT 1
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':ticket_code', $normalizedCode, PDO::PARAM_STR);
        $stmt->execute();

        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            return null;
        }

        return Incident::fromDatabaseRow($row);
    }

    /**
     * Recupera el ticket activo para una máquina dispensadora concreta.
     */
    public function findActiveByMachineId(int $machineId): ?Incident
    {
        $sql = "
            SELECT 
                i.*,
                m.code AS machine_code,
                m.model AS machine_model,
                m.machine_type AS machine_type,
                l.name AS location_name,
                l.site_code AS location_site_code,
                u.name AS technician_name
            FROM incidents i
            LEFT JOIN machines m ON i.machine_id = m.id
            LEFT JOIN locations l ON i.location_id = l.id
            LEFT JOIN users u ON i.assigned_technician_id = u.id
            WHERE i.machine_id = :machine_id
              AND {$this->dialect->activeTicketCondition('i')}
              AND i.deleted_at IS NULL
            LIMIT 1
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':machine_id', $machineId, PDO::PARAM_INT);
        $stmt->execute();

        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            return null;
        }

        return Incident::fromDatabaseRow($row);
    }

    /**
     * Recupera la incidencia activa o resuelta en garantía para una máquina dispensadora.
     *
     * Se resuelve en UNA sola consulta combinada (Módulo 12 · T-HYBRID-27 · RNF-01):
     * pedir primero la activa y luego la resuelta sumaba dos idas y vueltas secuenciales
     * en cada intento de creación o triaje.
     */
    public function findActiveOrResolvedByMachineId(int $machineId): ?Incident
    {
        $activeCond = $this->dialect->activeTicketCondition('i');
        $subInterval = $this->dialect->subtractInterval('NOW()', 48, 'HOUR');

        $sql = "
            SELECT 
                i.*,
                m.code AS machine_code,
                m.model AS machine_model,
                m.machine_type AS machine_type,
                l.name AS location_name,
                l.site_code AS location_site_code,
                u.name AS technician_name
            FROM incidents i
            LEFT JOIN machines m ON i.machine_id = m.id
            LEFT JOIN locations l ON i.location_id = l.id
            LEFT JOIN users u ON i.assigned_technician_id = u.id
            WHERE i.machine_id = :machine_id
              AND i.deleted_at IS NULL
              AND (
                  ({$activeCond})
                  OR (i.status = 'RESOLVED' AND i.resolved_at IS NOT NULL AND i.resolved_at >= {$subInterval})
              )
            ORDER BY 
              CASE WHEN ({$activeCond}) THEN 0 ELSE 1 END ASC,
              i.resolved_at DESC,
              i.id DESC
            LIMIT 1
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':machine_id', $machineId, PDO::PARAM_INT);
        $stmt->execute();

        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            return null;
        }

        return Incident::fromDatabaseRow($row);
    }

    /**
     * Recupera todas las incidencias de una sede.
     *
     * @param int $locationId
     * @param bool $activeOnly
     * @return list<Incident>
     */
    public function findAllByLocation(int $locationId, bool $activeOnly = false): array
    {
        $sql = "
            SELECT 
                i.*,
                m.code AS machine_code,
                m.model AS machine_model,
                m.machine_type AS machine_type,
                l.name AS location_name,
                l.site_code AS location_site_code,
                u.name AS technician_name
            FROM incidents i
            LEFT JOIN machines m ON i.machine_id = m.id
            LEFT JOIN locations l ON i.location_id = l.id
            LEFT JOIN users u ON i.assigned_technician_id = u.id
            WHERE i.location_id = :location_id
              AND i.deleted_at IS NULL
        ";

        if ($activeOnly) {
            $sql .= " AND {$this->dialect->activeTicketCondition('i')}";
        }

        $sql .= " ORDER BY i.created_at DESC";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':location_id', $locationId, PDO::PARAM_INT);
        $stmt->execute();

        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        return array_map(fn(array $row) => Incident::fromDatabaseRow($row), $rows);
    }

    /**
     * Recupera el historial completo de averías de una máquina (modal de historial
     * del técnico, EARS H.1 de specs/technical/technician_machine_history_contracts.md):
     * toda avería no borrada lógicamente salvo los estados excluidos, ordenada de
     * más reciente a más antigua.
     *
     * @param int $machineId Identificador de la máquina.
     * @param list<string> $excludeStatuses Estados a excluir (por defecto ['CANCELLED']).
     * @return list<Incident>
     */
    public function findAllByMachineId(int $machineId, array $excludeStatuses = ['CANCELLED']): array
    {
        $sql = "
            SELECT 
                i.*,
                m.code AS machine_code,
                m.model AS machine_model,
                m.machine_type AS machine_type,
                l.name AS location_name,
                l.site_code AS location_site_code,
                u.name AS technician_name
            FROM incidents i
            LEFT JOIN machines m ON i.machine_id = m.id
            LEFT JOIN locations l ON i.location_id = l.id
            LEFT JOIN users u ON i.assigned_technician_id = u.id
            WHERE i.machine_id = :machine_id
              AND i.deleted_at IS NULL
        ";

        foreach ($excludeStatuses as $idx => $status) {
            $key = ":excl_status_{$idx}";
            $sql .= " AND i.status <> {$key}";
        }

        $sql .= " ORDER BY i.created_at DESC, i.id DESC";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':machine_id', $machineId, PDO::PARAM_INT);
        foreach ($excludeStatuses as $idx => $status) {
            $stmt->bindValue(":excl_status_{$idx}", (string)$status, PDO::PARAM_STR);
        }
        $stmt->execute();

        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        return array_map(fn(array $row) => Incident::fromDatabaseRow($row), $rows);
    }

    /**
     * Listado global con filtros combinados (Coordinador).
     *
     * @param array<string, mixed> $filters
     * @return list<Incident>
     */
    public function findAll(array $filters = []): array
    {
        $sql = "
            SELECT 
                i.*,
                m.code AS machine_code,
                m.model AS machine_model,
                m.machine_type AS machine_type,
                l.name AS location_name,
                l.site_code AS location_site_code,
                m.floor_wing AS machine_floor_wing,
                u.name AS technician_name,
                u.operator_code AS technician_operator_code
            FROM incidents i
            LEFT JOIN machines m ON i.machine_id = m.id
            LEFT JOIN locations l ON i.location_id = l.id
            LEFT JOIN users u ON i.assigned_technician_id = u.id
            WHERE i.deleted_at IS NULL
        ";

        $params = [];

        if (!empty($filters['status'])) {
            if (is_array($filters['status'])) {
                $placeholders = [];
                foreach ($filters['status'] as $idx => $st) {
                    $key = ":st_{$idx}";
                    $placeholders[] = $key;
                    $params[$key] = (string)$st;
                }
                $sql .= " AND i.status IN (" . implode(', ', $placeholders) . ")";
            } else {
                $sql .= " AND i.status = :status";
                $params[':status'] = (string)$filters['status'];
            }
        }

        if (!empty($filters['urgency'])) {
            $sql .= " AND i.urgency = :urgency";
            $params[':urgency'] = (string)$filters['urgency'];
        }

        if (!empty($filters['location_id'])) {
            $sql .= " AND i.location_id = :location_id";
            $params[':location_id'] = (int)$filters['location_id'];
        }

        if (!empty($filters['assigned_technician_id'])) {
            $sql .= " AND i.assigned_technician_id = :assigned_technician_id";
            $params[':assigned_technician_id'] = (int)$filters['assigned_technician_id'];
        }

        if (!empty($filters['dispatch_level']) && $filters['dispatch_level'] !== 'ALL') {
            $sql .= " AND i.dispatch_level = :dispatch_level";
            $params[':dispatch_level'] = (string)$filters['dispatch_level'];
        }

        if (isset($filters['active_only']) && $filters['active_only'] === true) {
            $sql .= " AND {$this->dialect->activeTicketCondition('i')}";
        }

        // Ordenar con máxima prioridad a CRITICAL, luego HIGH, MEDIUM, LOW, y por fecha de creación
        $sql .= " ORDER BY {$this->routeOrderExpression()}";

        $stmt = $this->pdo->prepare($sql);
        foreach ($params as $param => $val) {
            $stmt->bindValue($param, $val);
        }
        $stmt->execute();

        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        return array_map(fn(array $row) => Incident::fromDatabaseRow($row), $rows);
    }

    /**
     * Recupera las incidencias asignadas a la ruta de un técnico concreto.
     *
     * @param int $technicianId
     * @param list<string> $statuses
     * @return list<Incident>
     */
    public function findAssignedToTechnician(int $technicianId, array $statuses = []): array
    {
        $sql = "
            SELECT 
                i.*,
                m.code AS machine_code,
                m.model AS machine_model,
                m.machine_type AS machine_type,
                l.name AS location_name,
                l.site_code AS location_site_code,
                u.name AS technician_name
            FROM incidents i
            LEFT JOIN machines m ON i.machine_id = m.id
            LEFT JOIN locations l ON i.location_id = l.id
            LEFT JOIN users u ON i.assigned_technician_id = u.id
            WHERE i.assigned_technician_id = :technician_id
              AND i.deleted_at IS NULL
        ";

        $params = [':technician_id' => $technicianId];

        if (!empty($statuses)) {
            $placeholders = [];
            foreach ($statuses as $idx => $st) {
                $key = ":tech_st_{$idx}";
                $placeholders[] = $key;
                $params[$key] = (string)$st;
            }
            $sql .= " AND i.status IN (" . implode(', ', $placeholders) . ")";
        }

        // Ruta ordenada con la Parada #1 agrupada (RF-02.1) y, en el resto, por criticidad y antigüedad.
        $sql .= " ORDER BY {$this->routeOrderExpression()}";

        $stmt = $this->pdo->prepare($sql);
        foreach ($params as $key => $val) {
            $stmt->bindValue($key, $val);
        }
        $stmt->execute();

        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        return array_map(fn(array $row) => Incident::fromDatabaseRow($row), $rows);
    }

    // ========================================================================
    // Módulo 16 · Avería Oportunista In Situ · lecturas del puerto propio
    // ========================================================================

    /**
     * Sedes habilitadas por parada vigente o ventana de gracia (RF-01.1 a RF-01.3).
     *
     * La consulta resuelve las tres fuentes de la habilitación en una sola ida:
     * paradas correctivas vigentes (`ASSIGNED` / `IN_PROGRESS`), órdenes preventivas
     * activas (`SCHEDULED` / `IN_INSPECTION`) y la última salida del técnico de cada
     * sede, que puede venir de una transición de `incident_history` (`RESOLVED`,
     * `PENDING_PARTS`, `PENDING_INFO`) o de una orden preventiva `COMPLETED`.
     *
     * El corte de la ventana se calcula en PHP y viaja como instante con desfase
     * explícito: 30 minutos para pintar la ruta y 35 cuando el formulario ya estaba
     * abierto. La ventana visible no se desplaza —el minuto 30 sigue siendo la
     * caducidad que anuncia la tarjeta—; solo se tolera el envío.
     *
     * @return list<array<string, mixed>>
     */
    public function findOpportunisticEnabledLocations(
        int $technicianId,
        DateTimeImmutable $now,
        bool $formOpenedWithinGrace = false
    ): array {
        $windowSeconds = $formOpenedWithinGrace
            ? OpportunisticLocationEligibilityPolicy::FORM_TOLERANCE_SECONDS
            : OpportunisticLocationEligibilityPolicy::GRACE_WINDOW_SECONDS;
        $windowStart = $now->modify(sprintf('-%d seconds', $windowSeconds))->format('Y-m-d H:i:sP');

        $sql = "
            WITH active_corrective AS (
                SELECT i.location_id, COUNT(*) AS active_stops
                FROM incidents i
                WHERE i.assigned_technician_id = :tech_corrective
                  AND i.status IN ('ASSIGNED', 'IN_PROGRESS')
                  AND i.deleted_at IS NULL
                GROUP BY i.location_id
            ),
            active_preventive AS (
                SELECT po.location_id, COUNT(*) AS active_stops
                FROM preventive_orders po
                WHERE po.assigned_technician_id = :tech_preventive
                  AND po.status IN ('SCHEDULED', 'IN_INSPECTION')
                  AND po.deleted_at IS NULL
                GROUP BY po.location_id
            ),
            recent_incident_exit AS (
                SELECT i.location_id, i.ticket_code AS reference, h.created_at AS exited_at,
                       ROW_NUMBER() OVER (
                           PARTITION BY i.location_id
                           ORDER BY h.created_at DESC, h.id DESC
                       ) AS rn
                FROM incident_history h
                JOIN incidents i ON i.id = h.incident_id
                WHERE h.user_id = :tech_exit
                  AND h.to_status IN ('RESOLVED', 'PENDING_PARTS', 'PENDING_INFO')
                  AND i.deleted_at IS NULL
                  AND h.created_at >= :window_start
            ),
            recent_preventive_exit AS (
                SELECT po.location_id, po.order_code AS reference, po.completed_at AS exited_at,
                       ROW_NUMBER() OVER (
                           PARTITION BY po.location_id
                           ORDER BY po.completed_at DESC, po.id DESC
                       ) AS rn
                FROM preventive_orders po
                WHERE po.assigned_technician_id = :tech_completed
                  AND po.status = 'COMPLETED'
                  AND po.completed_at IS NOT NULL
                  AND po.completed_at >= :window_start
                  AND po.deleted_at IS NULL
            ),
            combined_exit AS (
                SELECT location_id, reference, exited_at
                FROM recent_incident_exit WHERE rn = 1
                UNION ALL
                SELECT location_id, reference, exited_at
                FROM recent_preventive_exit WHERE rn = 1
            ),
            ranked_exit AS (
                SELECT location_id, reference, exited_at,
                       ROW_NUMBER() OVER (
                           PARTITION BY location_id
                           ORDER BY exited_at DESC, reference DESC
                       ) AS rn
                FROM combined_exit
            )
            SELECT
                l.id AS location_id,
                l.name AS location_name,
                l.address AS location_address,
                CASE
                    WHEN ac.location_id IS NOT NULL OR ap.location_id IS NOT NULL THEN 'ACTIVE_STOP'
                    ELSE 'GRACE_WINDOW_30M'
                END AS enablement_type,
                (COALESCE(ac.active_stops, 0) + COALESCE(ap.active_stops, 0)) AS active_stop_count,
                re.reference AS last_intervention_reference,
                re.exited_at AS last_intervention_transition_at
            FROM locations l
            LEFT JOIN active_corrective ac ON ac.location_id = l.id
            LEFT JOIN active_preventive ap ON ap.location_id = l.id
            LEFT JOIN ranked_exit re ON re.location_id = l.id AND re.rn = 1
            WHERE (ac.location_id IS NOT NULL OR ap.location_id IS NOT NULL OR re.location_id IS NOT NULL)
              AND l.deleted_at IS NULL
              AND l.is_active = {$this->dialect->booleanLiteral(true)}
            ORDER BY
                CASE WHEN ac.location_id IS NOT NULL OR ap.location_id IS NOT NULL THEN 0 ELSE 1 END ASC,
                l.name ASC,
                l.id ASC
        ";

        $rows = $this->fetchAllRows($sql, [
            ':tech_corrective' => $technicianId,
            ':tech_preventive' => $technicianId,
            ':tech_exit' => $technicianId,
            ':tech_completed' => $technicianId,
            ':window_start' => $windowStart,
        ]);

        $enabled = [];
        foreach ($rows as $row) {
            $enablementType = (string)$row['enablement_type'];
            $isActiveStop = $enablementType === 'ACTIVE_STOP';
            $lastExitAt = $this->isoInstant($row['last_intervention_transition_at'] ?? null);
            $graceExpiresAt = null;
            $graceRemainingSeconds = null;

            if (!$isActiveStop && $lastExitAt !== null) {
                $exitInstant = new DateTimeImmutable($lastExitAt);
                $graceExpiresAt = $exitInstant
                    ->modify('+' . OpportunisticLocationEligibilityPolicy::GRACE_WINDOW_SECONDS . ' seconds')
                    ->format(DATE_ATOM);
                $graceRemainingSeconds = $this->opportunisticEligibilityPolicy
                    ->graceRemainingSeconds($exitInstant, $now);
            }

            $enabled[] = [
                'location_id' => (int)$row['location_id'],
                'location_name' => (string)$row['location_name'],
                'location_address' => (string)$row['location_address'],
                'enablement_type' => $enablementType,
                'active_stop_count' => (int)$row['active_stop_count'],
                'grace_expires_at' => $graceExpiresAt,
                'grace_remaining_seconds' => $graceRemainingSeconds,
                'last_intervention_reference' => $row['last_intervention_reference'] !== null
                    ? (string)$row['last_intervention_reference']
                    : null,
                'last_intervention_transition_at' => $lastExitAt,
            ];
        }

        return $enabled;
    }

    /**
     * Hechos de visita de una sede para revalidar la habilitación con la política pura.
     *
     * Devuelve solo las paradas que todavía habilitan (no las pausadas, que solo
     * abren la ventana en el instante de la pausa) y la última salida registrada.
     *
     * @return array{
     *     corrective_stops: list<array{id: int, status: string, location_id: int, ticket_code: string}>,
     *     preventive_orders: list<array{id: int, status: string, location_id: int, order_code: string}>,
     *     last_stop_exit_at: ?string,
     *     last_intervention_reference: ?string
     * }
     */
    public function findLocationVisitFacts(int $technicianId, int $locationId): array
    {
        $correctiveRows = $this->fetchAllRows(
            "
            SELECT i.id, i.status, i.location_id, i.ticket_code
            FROM incidents i
            WHERE i.assigned_technician_id = :technician_id
              AND i.location_id = :location_id
              AND i.status IN ('ASSIGNED', 'IN_PROGRESS')
              AND i.deleted_at IS NULL
            ORDER BY i.id ASC
            ",
            [':technician_id' => $technicianId, ':location_id' => $locationId]
        );

        $preventiveRows = $this->fetchAllRows(
            "
            SELECT po.id, po.status, po.location_id, po.order_code
            FROM preventive_orders po
            WHERE po.assigned_technician_id = :technician_id
              AND po.location_id = :location_id
              AND po.status IN ('SCHEDULED', 'IN_INSPECTION')
              AND po.deleted_at IS NULL
            ORDER BY po.id ASC
            ",
            [':technician_id' => $technicianId, ':location_id' => $locationId]
        );

        $lastExit = $this->fetchSingleRow(
            "
            SELECT exits.reference, exits.exited_at
            FROM (
                SELECT i.ticket_code AS reference, h.created_at AS exited_at
                FROM incident_history h
                JOIN incidents i ON i.id = h.incident_id
                WHERE h.user_id = :exit_technician_id
                  AND i.location_id = :exit_location_id
                  AND h.to_status IN ('RESOLVED', 'PENDING_PARTS', 'PENDING_INFO')
                  AND i.deleted_at IS NULL
                UNION ALL
                SELECT po.order_code AS reference, po.completed_at AS exited_at
                FROM preventive_orders po
                WHERE po.assigned_technician_id = :completed_technician_id
                  AND po.location_id = :completed_location_id
                  AND po.status = 'COMPLETED'
                  AND po.completed_at IS NOT NULL
                  AND po.deleted_at IS NULL
            ) exits
            ORDER BY exits.exited_at DESC, exits.reference DESC
            LIMIT 1
            ",
            [
                ':exit_technician_id' => $technicianId,
                ':exit_location_id' => $locationId,
                ':completed_technician_id' => $technicianId,
                ':completed_location_id' => $locationId,
            ]
        );

        $correctiveStops = array_map(static fn (array $row): array => [
            'id' => (int)$row['id'],
            'status' => (string)$row['status'],
            'location_id' => (int)$row['location_id'],
            'ticket_code' => (string)$row['ticket_code'],
        ], $correctiveRows);

        $preventiveOrders = array_map(static fn (array $row): array => [
            'id' => (int)$row['id'],
            'status' => (string)$row['status'],
            'location_id' => (int)$row['location_id'],
            'order_code' => (string)$row['order_code'],
        ], $preventiveRows);

        return [
            'corrective_stops' => $correctiveStops,
            'preventive_orders' => $preventiveOrders,
            'last_stop_exit_at' => $this->isoInstant($lastExit['exited_at'] ?? null),
            'last_intervention_reference' => isset($lastExit['reference'])
                ? (string)$lastExit['reference']
                : null,
        ];
    }

    /**
     * Catálogo de máquinas operativas de la sede con su expediente activo o en garantía.
     *
     * Dos lecturas resueltas por lote —máquinas e incidentes—, nunca una por máquina. El
     * expediente elegido es el activo si existe y, si no, el `RESOLVED` dentro de las 48 h
     * de garantía; el recuento de reaperturas viaja en la misma consulta como subconsulta
     * agregada para no pagar una lectura por expediente (RNF-01).
     *
     * @return list<array<string, mixed>>
     */
    public function findLocationMachineCatalog(int $locationId, DateTimeImmutable $now): array
    {
        $machineRows = $this->fetchAllRows(
            "
            SELECT id, code, model, machine_type, floor_wing,
                   is_active, is_blocked_no_access, sanitary_status
            FROM machines
            WHERE location_id = :location_id
              AND deleted_at IS NULL
              AND (is_active = {$this->dialect->booleanLiteral(true)}
                   OR is_blocked_no_access = {$this->dialect->booleanLiteral(true)})
            ORDER BY floor_wing ASC, code ASC, id ASC
            ",
            [':location_id' => $locationId]
        );

        if ($machineRows === []) {
            return [];
        }

        $machineIds = array_map(static fn (array $row): int => (int)$row['id'], $machineRows);
        $placeholders = [];
        $params = [
            ':warranty_cutoff' => $now->modify('-48 hours')->format('Y-m-d H:i:sP'),
        ];
        foreach ($machineIds as $index => $machineId) {
            $key = ':machine_' . $index;
            $placeholders[] = $key;
            $params[$key] = $machineId;
        }

        // `activeTicketCondition()` incluye `RESOLVED` (es la forma del índice único, Art. V.2 y
        // V.6), pero el catálogo necesita distinguir el expediente vivo del resuelto: si no, una
        // resolución de hace 49 h se publicaría como si siguiera abierta. La condición explícita
        // enumera los estados no terminales y la garantía se añade aparte con su corte de 48 h.
        $openIncidentCondition = "i.status IN ('REGISTERED', 'ASSIGNED', 'IN_PROGRESS', 'PENDING_PARTS', 'PENDING_INFO', 'REOPENED')";
        $warrantyCutoffTimestamp = $now->getTimestamp() - (48 * 3600);

        $incidentRows = $this->fetchAllRows(
            "
            SELECT i.id, i.machine_id, i.ticket_code, i.status, i.urgency, i.category,
                   i.description, i.assigned_technician_id, u.name AS assigned_technician_name,
                   i.resolved_at, i.started_at, i.sla_target_at,
                   i.opportunistic_mode, i.opportunistic_origin_reason,
                   (SELECT COUNT(*) FROM incident_history h
                    WHERE h.incident_id = i.id
                      AND h.to_status IN ('REOPENED')) AS reopen_count
            FROM incidents i
            LEFT JOIN users u ON u.id = i.assigned_technician_id
            WHERE i.machine_id IN (" . implode(', ', $placeholders) . ")
              AND i.deleted_at IS NULL
              AND (
                  ({$openIncidentCondition})
                  OR (i.status = 'RESOLVED' AND i.resolved_at IS NOT NULL AND i.resolved_at >= :warranty_cutoff)
              )
            ORDER BY
                CASE WHEN ({$openIncidentCondition}) THEN 0 ELSE 1 END ASC,
                i.resolved_at DESC,
                i.id DESC
            ",
            $params
        );

        $incidentByMachine = [];
        foreach ($incidentRows as $row) {
            $machineId = (int)$row['machine_id'];
            if (array_key_exists($machineId, $incidentByMachine)) {
                continue;
            }

            $status = (string)$row['status'];
            $resolvedAt = $this->isoInstant($row['resolved_at'] ?? null);
            $isInWarranty = $status === 'RESOLVED'
                && $resolvedAt !== null
                && strtotime($resolvedAt) !== false
                && strtotime($resolvedAt) >= $warrantyCutoffTimestamp;
            $reopenCount = (int)$row['reopen_count'];

            $incidentByMachine[$machineId] = [
                'id' => (int)$row['id'],
                'ticket_code' => (string)$row['ticket_code'],
                'status' => $status,
                'urgency' => (string)$row['urgency'],
                'category' => (string)$row['category'],
                'description' => (string)$row['description'],
                'assigned_technician_id' => $row['assigned_technician_id'] !== null
                    ? (int)$row['assigned_technician_id']
                    : null,
                'assigned_technician_name' => $row['assigned_technician_name'] !== null
                    ? (string)$row['assigned_technician_name']
                    : null,
                'resolved_at' => $resolvedAt,
                'started_at' => $this->isoInstant($row['started_at'] ?? null),
                'sla_target_at' => $this->isoInstant($row['sla_target_at'] ?? null),
                'is_in_warranty' => $isInWarranty,
                'reopen_count' => $reopenCount,
                'will_trigger_chronic_replacement' => $isInWarranty && $reopenCount >= 2,
                'opportunistic_mode' => $row['opportunistic_mode'] !== null
                    ? (string)$row['opportunistic_mode']
                    : null,
                'opportunistic_origin_reason' => $row['opportunistic_origin_reason'] !== null
                    ? (string)$row['opportunistic_origin_reason']
                    : null,
            ];
        }

        $catalog = [];
        foreach ($machineRows as $row) {
            $machineId = (int)$row['id'];
            $catalog[] = [
                'id' => $machineId,
                'code' => (string)$row['code'],
                'model' => (string)$row['model'],
                'machine_type' => (string)$row['machine_type'],
                'floor_wing' => (string)$row['floor_wing'],
                'is_active' => (bool)$row['is_active'],
                'is_blocked_no_access' => (bool)$row['is_blocked_no_access'],
                'sanitary_status' => (string)$row['sanitary_status'],
                'active_incident' => $incidentByMachine[$machineId] ?? null,
            ];
        }

        return $catalog;
    }

    /**
     * Intervenciones abiertas del técnico en otra sede (RF-02.2).
     *
     * Incidencias `IN_PROGRESS` y órdenes preventivas `IN_INSPECTION`. La sede destino
     * se excluye: varias máquinas en el mismo edificio son la razón de ser del flujo.
     *
     * @return list<array<string, mixed>>
     */
    public function findActiveInterventionsInOtherLocations(int $technicianId, int $targetLocationId): array
    {
        $incidentRows = $this->fetchAllRows(
            "
            SELECT i.id, i.ticket_code, i.status, i.urgency, i.started_at,
                   i.location_id, l.name AS location_name,
                   i.machine_id, m.code AS machine_code, m.floor_wing
            FROM incidents i
            LEFT JOIN locations l ON l.id = i.location_id
            LEFT JOIN machines m ON m.id = i.machine_id
            WHERE i.assigned_technician_id = :technician_id
              AND i.status = 'IN_PROGRESS'
              AND i.location_id <> :target_location_id
              AND i.deleted_at IS NULL
            ",
            [':technician_id' => $technicianId, ':target_location_id' => $targetLocationId]
        );

        $preventiveRows = $this->fetchAllRows(
            "
            SELECT po.id, po.order_code, po.status, po.started_at,
                   po.location_id, l.name AS location_name,
                   po.machine_id, m.code AS machine_code, m.floor_wing
            FROM preventive_orders po
            LEFT JOIN locations l ON l.id = po.location_id
            LEFT JOIN machines m ON m.id = po.machine_id
            WHERE po.assigned_technician_id = :technician_id
              AND po.status = 'IN_INSPECTION'
              AND po.location_id <> :target_location_id
              AND po.deleted_at IS NULL
            ",
            [':technician_id' => $technicianId, ':target_location_id' => $targetLocationId]
        );

        $conflicts = [];
        foreach ($incidentRows as $row) {
            $conflicts[] = [
                'id' => (int)$row['id'],
                'record_type' => 'INCIDENT',
                'ticket_code' => (string)$row['ticket_code'],
                'status' => (string)$row['status'],
                'urgency' => $row['urgency'] !== null ? (string)$row['urgency'] : null,
                'started_at' => $this->isoInstant($row['started_at'] ?? null),
                'location_id' => (int)$row['location_id'],
                'location_name' => $row['location_name'] !== null ? (string)$row['location_name'] : null,
                'machine_id' => (int)$row['machine_id'],
                'machine_code' => $row['machine_code'] !== null ? (string)$row['machine_code'] : null,
                'floor_wing' => $row['floor_wing'] !== null ? (string)$row['floor_wing'] : null,
            ];
        }

        foreach ($preventiveRows as $row) {
            $conflicts[] = [
                'id' => (int)$row['id'],
                'record_type' => 'PREVENTIVE_ORDER',
                'ticket_code' => (string)$row['order_code'],
                'order_code' => (string)$row['order_code'],
                'status' => (string)$row['status'],
                'urgency' => null,
                'started_at' => $this->isoInstant($row['started_at'] ?? null),
                'location_id' => (int)$row['location_id'],
                'location_name' => $row['location_name'] !== null ? (string)$row['location_name'] : null,
                'machine_id' => (int)$row['machine_id'],
                'machine_code' => $row['machine_code'] !== null ? (string)$row['machine_code'] : null,
                'floor_wing' => $row['floor_wing'] !== null ? (string)$row['floor_wing'] : null,
            ];
        }

        usort($conflicts, static function (array $a, array $b): int {
            $left = $a['started_at'] === null ? PHP_INT_MAX : (int)strtotime($a['started_at']);
            $right = $b['started_at'] === null ? PHP_INT_MAX : (int)strtotime($b['started_at']);

            return [$left, $a['id']] <=> [$right, $b['id']];
        });

        return $conflicts;
    }

    /**
     * Paradas críticas o sanitarias pendientes en otra sede (RF-03.1, Art. II).
     *
     * Solo las que siguen esperando (`ASSIGNED` / `PENDING_INFO`) y cumplen el criterio
     * de la salvaguarda: urgencia `CRITICAL`, máquina de perecederos o combo con fallo
     * térmico o corte eléctrico, o máquina en cuarentena sanitaria. La consulta no decide
     * si hay que confirmar: entrega los hechos a la política pura.
     *
     * @return list<array<string, mixed>>
     */
    public function findPendingCriticalStopsInOtherLocations(int $technicianId, int $targetLocationId): array
    {
        $rows = $this->fetchAllRows(
            "
            SELECT i.id, i.ticket_code, i.status, i.urgency, i.category,
                   i.machine_id, m.code AS machine_code, m.machine_type, m.sanitary_status,
                   i.location_id, l.name AS location_name, i.sla_target_at
            FROM incidents i
            JOIN machines m ON m.id = i.machine_id
            LEFT JOIN locations l ON l.id = i.location_id
            WHERE i.assigned_technician_id = :technician_id
              AND i.status IN ('ASSIGNED', 'PENDING_INFO')
              AND i.location_id <> :target_location_id
              AND i.deleted_at IS NULL
              AND (
                  i.urgency = 'CRITICAL'
                  OR m.sanitary_status = 'QUARANTINE'
                  OR (
                      m.machine_type IN ('PERISHABLE_FOOD', 'COMBO')
                      AND i.category IN ('TEMPERATURE_COLD', 'ELECTRICAL_OFF')
                  )
              )
            ORDER BY {$this->triageOrderExpression()} ASC,
                     CASE WHEN i.sla_target_at IS NULL THEN 1 ELSE 0 END ASC,
                     i.sla_target_at ASC,
                     i.id ASC
            ",
            [':technician_id' => $technicianId, ':target_location_id' => $targetLocationId]
        );

        $pending = [];
        foreach ($rows as $row) {
            $pending[] = [
                'id' => (int)$row['id'],
                'incident_id' => (int)$row['id'],
                'ticket_code' => (string)$row['ticket_code'],
                'status' => (string)$row['status'],
                'urgency' => (string)$row['urgency'],
                'category' => (string)$row['category'],
                'machine_id' => (int)$row['machine_id'],
                'machine_code' => $row['machine_code'] !== null ? (string)$row['machine_code'] : null,
                'machine_type' => (string)$row['machine_type'],
                'sanitary_status' => (string)$row['sanitary_status'],
                'location_id' => (int)$row['location_id'],
                'location_name' => $row['location_name'] !== null ? (string)$row['location_name'] : null,
                'sla_target_at' => $this->isoInstant($row['sla_target_at'] ?? null),
            ];
        }

        return $pending;
    }

    /**
     * Flujo A · Alta Oportunista In Situ (`RF-04`).
     *
     * El expediente llega ya construido por el caso de uso —en curso, asignado y con
     * modalidad y submotivo—, así que esta primitiva solo comprueba que el agregado
     * cumpla la forma que el alta promete y delega en `create()`, que ya resuelve en
     * una sola transacción la inserción, el primer evento de historial y la carrera
     * contra el índice único `uq_machine_active_ticket`.
     *
     * La comprobación no es decorativa: si la modalidad viajara nula, el alta
     * quedaría indistinguible de un aviso ordinario y el KPI de desplazamientos
     * evitados dejaría de contarla; si naciera en otro estado, la tarjeta de ruta no
     * la presentaría como intervención en curso.
     */
    public function createOpportunisticIncident(
        Incident $incident,
        ?int $userId = null,
        ?string $initialNote = null
    ): Incident {
        if (!$incident->isOpportunistic()) {
            throw new InvalidArgumentException(
                'El alta oportunista exige declarar la modalidad y su submotivo de origen.'
            );
        }

        if ($incident->getStatus() !== IncidentStatus::IN_PROGRESS) {
            throw new InvalidArgumentException(sprintf(
                'El alta oportunista nace directamente en curso; se recibió el estado %s.',
                $incident->getStatus()->value
            ));
        }

        $isOwnTransaction = !$this->pdo->inTransaction();
        if ($isOwnTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            $created = $this->create($incident, $userId, $initialNote);
            if ($created->getAssignedTechnicianId() !== null && $created->getId() !== null) {
                $this->openCustodySegmentInTransaction(
                    (int)$created->getId(),
                    (int)$created->getAssignedTechnicianId(),
                    IncidentAssignmentSource::OPPORTUNISTIC_NEW,
                    $userId,
                    $created->getAssignedAt() !== null ? new DateTimeImmutable($created->getAssignedAt()) : null
                );
            }
            if ($isOwnTransaction) {
                $this->pdo->commit();
            }

            return $created;
        } catch (Throwable $e) {
            if ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Asunción directa de un expediente sin técnico (`RF-05.2`, caso 1).
     */
    public function claimOpportunisticIncident(
        int $incidentId,
        int $technicianId,
        ?DateTimeImmutable $now = null
    ): Incident {
        $isOwnTransaction = !$this->pdo->inTransaction();
        $instant = $now ?? new DateTimeImmutable('now');
        $stamp = $instant->format('Y-m-d H:i:sP');

        if ($isOwnTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            $incident = $this->findByIdForUpdate($incidentId);
            if ($incident === null) {
                throw new DomainException("No se encontró ninguna incidencia con ID {$incidentId}.");
            }

            if (!in_array($incident->getStatus(), [IncidentStatus::REGISTERED, IncidentStatus::REOPENED], true)) {
                throw new InvalidTransitionException(
                    sprintf(
                        'Solo se asume directamente un expediente registrado o reabierto; el %s se encuentra en estado %s.',
                        $incident->getTicketCode(),
                        $incident->getStatus()->value
                    ),
                    $incident->getStatus(),
                    IncidentStatus::IN_PROGRESS
                );
            }

            $sql = "
                UPDATE incidents
                SET dispatch_level = 'L2_SAT',
                    status = 'IN_PROGRESS',
                    assigned_technician_id = :technician_id,
                    assigned_at = COALESCE(assigned_at, :instant),
                    started_at = COALESCE(started_at, :instant),
                    cycle_started_at = COALESCE(cycle_started_at, :instant),
                    opportunistic_mode = 'ASSUMED',
                    opportunistic_origin_reason = 'EXISTING_TICKET_CLAIM',
                    updated_at = :instant
                WHERE id = :id
                  AND status IN ('REGISTERED', 'REOPENED')
                  AND deleted_at IS NULL
            ";

            $stmt = $this->pdo->prepare($sql);
            $stmt->bindValue(':technician_id', $technicianId, PDO::PARAM_INT);
            $stmt->bindValue(':instant', $stamp, PDO::PARAM_STR);
            $stmt->bindValue(':id', $incidentId, PDO::PARAM_INT);
            $stmt->execute();

            $this->insertHistory(
                $incidentId,
                $technicianId,
                $incident->getStatus()->value,
                IncidentStatus::IN_PROGRESS->value,
                'Asunción Oportunista In Situ (Oportunista In Situ · Asumida). Intervención iniciada en el acto.'
            );

            $this->openCustodySegmentInTransaction(
                $incidentId,
                $technicianId,
                IncidentAssignmentSource::OPPORTUNISTIC_ASSUMED,
                $technicianId,
                $instant
            );
            $claimed = $this->findById($incidentId);
            if ($claimed === null) {
                throw new DomainException('Error al recuperar la incidencia asumida.');
            }

            if ($isOwnTransaction) {
                $this->pdo->commit();
            }

            return $claimed;
        } catch (Throwable $e) {
            if ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Traspaso in situ de un expediente a nombre de otro técnico (`RF-05.3`).
     *
     * El cierre del intervalo de pausa usa `Incident::currentPauseDurationSeconds()` y no
     * aritmética SQL: la duración de pared es una regla del agregado y el motor no debe
     * tener una segunda forma de calcularla. El vencimiento comercial de SLA no se mueve
     * aquí —depende del calendario de la sede—; el caso de uso lo compone con
     * `IncidentPauseService` dentro de la misma transacción.
     *
     * @return array{incident: Incident, previous_technician_id: int, previous_technician_name: string|null}
     */
    public function takeOverOpportunisticIncident(
        int $incidentId,
        int $technicianId,
        ?string $takeoverInternalNote = null,
        ?DateTimeImmutable $now = null
    ): array {
        $isOwnTransaction = !$this->pdo->inTransaction();
        $instant = $now ?? new DateTimeImmutable('now');
        $stamp = $instant->format('Y-m-d H:i:sP');

        if ($isOwnTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            $incident = $this->findByIdForUpdate($incidentId);
            if ($incident === null) {
                throw new DomainException("No se encontró ninguna incidencia con ID {$incidentId}.");
            }

            $previousTechnicianId = $incident->getAssignedTechnicianId();
            if ($previousTechnicianId === null || $previousTechnicianId === $technicianId) {
                throw new InvalidTransitionException(
                    sprintf(
                        'El expediente %s no está a nombre de otro técnico: no hay traspaso que confirmar.',
                        $incident->getTicketCode()
                    ),
                    $incident->getStatus(),
                    IncidentStatus::IN_PROGRESS
                );
            }

            $takeoverStates = [
                IncidentStatus::ASSIGNED,
                IncidentStatus::PENDING_PARTS,
                IncidentStatus::PENDING_INFO,
            ];
            if (!in_array($incident->getStatus(), $takeoverStates, true)) {
                throw new InvalidTransitionException(
                    sprintf(
                        'No se puede traspasar el expediente %s desde el estado %s.',
                        $incident->getTicketCode(),
                        $incident->getStatus()->value
                    ),
                    $incident->getStatus(),
                    IncidentStatus::IN_PROGRESS
                );
            }

            // Segundos de pared del intervalo de pausa que el traspaso cierra. El dominio
            // es la única autoridad de la duración; sin pausa viva devuelve 0.
            $closedPauseSeconds = $incident->currentPauseDurationSeconds($instant);

            $sql = "
                UPDATE incidents
                SET dispatch_level = 'L2_SAT',
                    status = 'IN_PROGRESS',
                    assigned_technician_id = :technician_id,
                    assigned_at = :instant,
                    started_at = COALESCE(started_at, :instant),
                    cycle_started_at = COALESCE(cycle_started_at, :instant),
                    total_pending_info_seconds = total_pending_info_seconds + :closed_pause_seconds,
                    paused_at = NULL,
                    opportunistic_mode = 'ASSUMED',
                    opportunistic_origin_reason = 'EXISTING_TICKET_CLAIM',
                    updated_at = :instant
                WHERE id = :id
                  AND assigned_technician_id IS NOT NULL
                  AND assigned_technician_id <> :technician_id
                  AND status IN ('ASSIGNED', 'PENDING_PARTS', 'PENDING_INFO')
                  AND deleted_at IS NULL
            ";

            $stmt = $this->pdo->prepare($sql);
            $stmt->bindValue(':technician_id', $technicianId, PDO::PARAM_INT);
            $stmt->bindValue(':instant', $stamp, PDO::PARAM_STR);
            $stmt->bindValue(':closed_pause_seconds', $closedPauseSeconds, PDO::PARAM_INT);
            $stmt->bindValue(':id', $incidentId, PDO::PARAM_INT);
            $stmt->execute();

            if ($stmt->rowCount() === 0) {
                throw new DomainException(sprintf(
                    'El expediente %s cambió de titular o de estado durante el traspaso.',
                    $incident->getTicketCode()
                ));
            }

            $this->insertHistory(
                $incidentId,
                $technicianId,
                $incident->getStatus()->value,
                IncidentStatus::IN_PROGRESS->value,
                sprintf(
                    'Asunción Oportunista In Situ por presencia física en sede (traspaso desde el técnico #%d).',
                    $previousTechnicianId
                )
            );

            $takeoverReason = $takeoverInternalNote !== null && trim($takeoverInternalNote) !== ''
                ? trim($takeoverInternalNote)
                : 'Asunción oportunista por presencia física del técnico en la sede.';

            $this->closeActiveCustodySegmentInTransaction(
                $incidentId,
                IncidentUnassignmentReasonType::TAKEN_OVER_IN_SITU,
                $technicianId,
                $takeoverReason,
                null,
                $instant
            );
            $this->openCustodySegmentInTransaction(
                $incidentId,
                $technicianId,
                IncidentAssignmentSource::OPPORTUNISTIC_TAKEOVER,
                $technicianId,
                $instant
            );
            $taken = $this->findById($incidentId);
            if ($taken === null) {
                throw new DomainException('Error al recuperar la incidencia traspasada.');
            }

            // La nota de traspaso es interna por mandato del Art. V.4: la Sede y el
            // Ciudadano QR no pueden leerla jamás (Resolución QA 5). Se firma con el
            // nombre del técnico que la escribe —el expediente ya está rehidratado tras
            // el cambio de titular— y nunca con el del compañero reemplazado.
            $note = $takeoverInternalNote !== null ? trim($takeoverInternalNote) : '';
            if ($note !== '') {
                $this->addComment(new IncidentComment(
                    id: null,
                    incidentId: $incidentId,
                    authorType: 'TECHNICIAN',
                    userId: $technicianId,
                    authorName: $taken->getTechnicianName() ?? 'Técnico de campo',
                    commentText: '[Traspaso Oportunista In Situ] ' . $note,
                    photoPath: null,
                    isInternal: true
                ));
            }

            if ($isOwnTransaction) {
                $this->pdo->commit();
            }

            return [
                'incident' => $taken,
                'previous_technician_id' => $previousTechnicianId,
                'previous_technician_name' => $incident->getTechnicianName(),
            ];
        } catch (Throwable $e) {
            if ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Reapertura in situ en garantía, 1.ª o 2.ª reincidencia (`RF-05.4.1`).
     */
    public function reopenOpportunisticIncident(
        int $incidentId,
        int $technicianId,
        string $reopenReason,
        ?DateTimeImmutable $now = null
    ): Incident {
        $isOwnTransaction = !$this->pdo->inTransaction();
        $instant = $now ?? new DateTimeImmutable('now');
        $stamp = $instant->format('Y-m-d H:i:sP');
        $reason = trim($reopenReason);

        if ($isOwnTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            $incident = $this->findByIdForUpdate($incidentId);
            if ($incident === null) {
                throw new DomainException("No se encontró ninguna incidencia con ID {$incidentId}.");
            }

            $this->assertReopenable($incident, $instant);

            $reopenCount = $this->countReopenEvents($incidentId);
            if ($reopenCount >= 2) {
                throw new InvalidTransitionException(
                    sprintf(
                        'El expediente %s acumula ya %d reaperturas: la tercera reincidencia se sustituye como Avería Crónica.',
                        $incident->getTicketCode(),
                        $reopenCount
                    ),
                    $incident->getStatus(),
                    IncidentStatus::IN_PROGRESS
                );
            }

            $sql = "
                UPDATE incidents
                SET dispatch_level = 'L2_SAT',
                    status = 'IN_PROGRESS',
                    assigned_technician_id = :technician_id,
                    assigned_at = :instant,
                    started_at = :instant,
                    reopened_at = :instant,
                    reopen_reason = :reopen_reason,
                    resolved_at = NULL,
                    cycle_started_at = :instant,
                    cold_alert_sent_at = NULL,
                    sla_2h_alert_sent_at = NULL,
                    sla_3h_alert_sent_at = NULL,
                    opportunistic_mode = 'ASSUMED',
                    opportunistic_origin_reason = 'WARRANTY_REOPEN_IN_SITU',
                    updated_at = :instant
                WHERE id = :id
                  AND status = 'RESOLVED'
                  AND deleted_at IS NULL
            ";

            $stmt = $this->pdo->prepare($sql);
            $stmt->bindValue(':technician_id', $technicianId, PDO::PARAM_INT);
            $stmt->bindValue(':instant', $stamp, PDO::PARAM_STR);
            $stmt->bindValue(':reopen_reason', $reason, PDO::PARAM_STR);
            $stmt->bindValue(':id', $incidentId, PDO::PARAM_INT);
            $stmt->execute();

            $eventNumber = $reopenCount + 1;
            $this->insertHistory(
                $incidentId,
                $technicianId,
                IncidentStatus::RESOLVED->value,
                IncidentStatus::REOPENED->value,
                sprintf(
                    'Reapertura Oportunista In Situ (%d.ª reincidencia): %s',
                    $eventNumber,
                    $reason
                )
            );
            $this->insertHistory(
                $incidentId,
                $technicianId,
                IncidentStatus::REOPENED->value,
                IncidentStatus::IN_PROGRESS->value,
                'Asunción inmediata tras Reapertura Oportunista In Situ.'
            );

            $this->closeActiveCustodySegmentInTransaction(
                $incidentId,
                IncidentUnassignmentReasonType::WARRANTY_REOPENED,
                $technicianId,
                'Sellado defensivo del tramo heredado al reabrir la avería en garantía in situ.',
                null,
                $instant
            );
            $this->openCustodySegmentInTransaction(
                $incidentId,
                $technicianId,
                IncidentAssignmentSource::OPPORTUNISTIC_WARRANTY_REOPEN,
                $technicianId,
                $instant
            );

            $reopened = $this->findById($incidentId);
            if ($reopened === null) {
                throw new DomainException('Error al recuperar la incidencia reabierta in situ.');
            }

            if ($isOwnTransaction) {
                $this->pdo->commit();
            }

            return $reopened;
        } catch (Throwable $e) {
            if ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Sustitución atómica por Avería Crónica en la 3.ª reincidencia (`RF-05.4.2`).
     *
     * El orden no es negociable: primero se cierra el predecesor para liberar el índice
     * único parcial `uq_machine_active_ticket`, y solo después se inserta el sucesor. Al
     * compartir transacción, un fallo en la inserción devuelve el predecesor a `RESOLVED`
     * y la máquina conserva su expediente vivo: nunca queda un hueco entre ambos.
     */
    public function replaceChronicOpportunisticIncident(
        int $predecessorIncidentId,
        Incident $successor,
        int $technicianId,
        ?DateTimeImmutable $now = null
    ): Incident {
        $isOwnTransaction = !$this->pdo->inTransaction();
        $instant = $now ?? new DateTimeImmutable('now');
        $stamp = $instant->format('Y-m-d H:i:sP');

        if (!$successor->isOpportunistic() || $successor->getStatus() !== IncidentStatus::IN_PROGRESS) {
            throw new InvalidArgumentException(
                'El sucesor de una Avería Crónica debe ser un expediente oportunista ya en curso.'
            );
        }

        if ($successor->getChronicPredecessorIncidentId() !== $predecessorIncidentId) {
            throw new InvalidArgumentException(
                'El sucesor debe declarar como predecesor el expediente crónico que reemplaza.'
            );
        }

        if ($isOwnTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            $predecessor = $this->findByIdForUpdate($predecessorIncidentId);
            if ($predecessor === null) {
                throw new DomainException(
                    "No se encontró ninguna incidencia con ID {$predecessorIncidentId}."
                );
            }

            $this->assertReopenable($predecessor, $instant);

            $reopenCount = $this->countReopenEvents($predecessorIncidentId);
            if ($reopenCount < 2) {
                throw new InvalidTransitionException(
                    sprintf(
                        'El expediente %s solo acumula %d reaperturas: todavía se reabre in situ en lugar de sustituirse.',
                        $predecessor->getTicketCode(),
                        $reopenCount
                    ),
                    $predecessor->getStatus(),
                    IncidentStatus::CLOSED
                );
            }

            if ($successor->getMachineId() !== $predecessor->getMachineId()
                || $successor->getLocationId() !== $predecessor->getLocationId()
            ) {
                throw new InvalidArgumentException(
                    'El sucesor crónico debe nacer sobre la misma máquina y la misma sede que el predecesor.'
                );
            }

            // La marca se compone en PHP y no con `CONCAT` ni `||`: la misma frase sirve
            // a los dos motores sin abrir una familia de dialecto por una concatenación.
            $previousReason = $predecessor->getReopenReason() !== null ? trim($predecessor->getReopenReason()) : '';
            $markedReason = $previousReason === ''
                ? '[AVERÍA CRÓNICA]'
                : $previousReason . ' [AVERÍA CRÓNICA]';

            $sql = "
                UPDATE incidents
                SET status = 'CLOSED',
                    closed_at = :instant,
                    reopen_reason = :reopen_reason,
                    updated_at = :instant
                WHERE id = :id
                  AND status = 'RESOLVED'
                  AND deleted_at IS NULL
            ";

            $stmt = $this->pdo->prepare($sql);
            $stmt->bindValue(':instant', $stamp, PDO::PARAM_STR);
            $stmt->bindValue(':reopen_reason', $markedReason, PDO::PARAM_STR);
            $stmt->bindValue(':id', $predecessorIncidentId, PDO::PARAM_INT);
            $stmt->execute();

            $this->insertHistory(
                $predecessorIncidentId,
                $technicianId,
                IncidentStatus::RESOLVED->value,
                IncidentStatus::CLOSED->value,
                sprintf(
                    'Avería Crónica (%d.ª reincidencia in situ): cierre del expediente con marca [AVERÍA CRÓNICA] y apertura del sucesor %s.',
                    $reopenCount + 1,
                    $successor->getTicketCode()
                )
            );

            // `create()` se une a esta transacción y vuelve a insertar el historial de
            // apertura del sucesor, de modo que el reemplazo entero queda en un solo acto.
            $this->closeActiveCustodySegmentInTransaction(
                $predecessorIncidentId,
                IncidentUnassignmentReasonType::CHRONIC_REPLACEMENT_CLOSED,
                $technicianId,
                'Retirada del equipo tras la tercera reincidencia crónica; el expediente sucesor asume la custodia.',
                null,
                $instant
            );
            $created = $this->create(
                $successor,
                $technicianId,
                sprintf(
                    'Alta Oportunista In Situ (Oportunista In Situ · Nueva · Reapertura en garantía in situ). Sucesor de la Avería Crónica %s.',
                    $predecessor->getTicketCode()
                )
            );

            if ($isOwnTransaction) {
                $this->pdo->commit();
            }

            if ($created->getId() !== null && $created->getAssignedTechnicianId() !== null) {
                $this->openCustodySegmentInTransaction(
                    (int)$created->getId(),
                    (int)$created->getAssignedTechnicianId(),
                    IncidentAssignmentSource::OPPORTUNISTIC_NEW,
                    $technicianId,
                    $instant
                );
            }
            return $created;
        } catch (Throwable $e) {
            if ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Puerta común de las dos salidas de una incidencia resuelta: garantía viva y estado.
     *
     * La ventana se mide contra el instante de la operación y no contra `time()`, para que
     * una prueba pueda declarar el momento exacto sin depender del reloj de la máquina.
     *
     * @throws InvalidTransitionException Si el expediente no está resuelto.
     * @throws WarrantyExpiredException Si ha superado la garantía de 48 horas.
     */
    private function assertReopenable(Incident $incident, DateTimeImmutable $instant): void
    {
        if ($incident->getStatus() !== IncidentStatus::RESOLVED) {
            throw new InvalidTransitionException(
                sprintf(
                    'Solo se reabre in situ un expediente resuelto; el %s está en estado %s.',
                    $incident->getTicketCode(),
                    $incident->getStatus()->value
                ),
                $incident->getStatus(),
                IncidentStatus::IN_PROGRESS
            );
        }

        $resolvedAt = $incident->getResolvedAt();
        if ($resolvedAt === null) {
            throw new InvalidTransitionException(
                sprintf('El expediente %s no conserva la marca de resolución.', $incident->getTicketCode()),
                $incident->getStatus(),
                IncidentStatus::IN_PROGRESS
            );
        }

        $elapsedSeconds = $instant->getTimestamp() - (new DateTimeImmutable($resolvedAt))->getTimestamp();
        // La marca de la base puede adelantar unos segundos al reloj de PHP
        // (deriva de contenedor); solo un futuro real invalida la reapertura.
        if ($elapsedSeconds < -300 || $elapsedSeconds > 48 * 3600) {
            throw new WarrantyExpiredException(
                'REOPEN_WINDOW_EXPIRED',
                'Han transcurrido más de 48 horas desde la resolución de la incidencia. La ventana de garantía ha expirado; debe registrar un nuevo ticket de avería.'
            );
        }
    }

    /**
     * Formatea un instante leído del motor como ISO 8601 con desfase explícito.
     *
     * `timestamptz` viaja con su desfase (`2026-10-15 20:40:00+00`); el contrato de la API
     * publica ISO 8601, de modo que la conversión se hace una sola vez aquí y no en cada
     * consumidor. Un valor vacío o no interpretable se degrada a `null` en lugar de inventar
     * un instante.
     */
    private function isoInstant(?string $value): ?string
    {
        if ($value === null || trim($value) === '') {
            return null;
        }

        try {
            return (new DateTimeImmutable($value))->format(DATE_ATOM);
        } catch (Throwable) {
            return null;
        }
    }

    /**
     * Tablero de ruta del técnico: la bandeja entera en UNA sola ida y vuelta
     * (Módulo 12 · T-HYBRID-27 · RNF-01).
     *
     * Cada parada publicaba cinco lecturas fijas —expedientes, recuento de conversaciones, máquina,
     * sede y ajustes preventivos— y el presupuesto de RNF-01 admite, con el enlace medido, 5,7
     * vueltas por petición: por muy barata que fuera cada una, cinco viajes no caben. Este método
     * las resuelve todas en un solo `SELECT` —el patrón que ya usa `findEnrichedDetailById()` para
     * la ficha del modal del coordinador— y devuelve las **entidades hidratadas** (no filas) para
     * que el controlador siga construyendo el payload con el mismo contrato de siempre.
     *
     * No decide nada por su cuenta (la puerta sanitaria del Art. II sigue siendo
     * `IncidentPauseService::requirementFromSettings()`): entrega los hechos, y los ajustes
     * preventivos viajan en crudo con la misma forma que publica
     * `PdoPreventiveSettingsRepository::getMachineSettings()` porque la hidratación es la misma
     * —una sola definición de la estructura—.
     *
     * La máquina viaja sin el enriquecimiento de aviso activo: la tarjeta de la ruta no lo publica
     * y pedirlo obligaría a un JOIN que la bandeja no necesita. Los alias `machine_code`,
     * `machine_model`, `machine_type`, `location_name` y `location_site_code` se conservan
     * idénticos a los de `findAssignedToTechnician()` para que el expediente hidratado —y por tanto
     * su payload— sea el mismo por los dos caminos.
     *
     * @param int $technicianId
     * @param list<string> $statuses
     * @return array<int, array{incident: Incident, machine: Machine|null, location: Location|null, settings: array<string, mixed>|null, comments_total: int, site_response_since_pause: bool, workshop_note: array{note: string, author_name: string, photo_path: string|null, created_at: string|null}|null}>
     */
    public function findRouteBoard(int $technicianId, array $statuses = []): array
    {
        $params = [':technician_id' => $technicianId];

        $sql = "
            SELECT 
                i.*,
                m.code AS machine_code,
                m.model AS machine_model,
                m.machine_type AS machine_type,
                l.name AS location_name,
                l.site_code AS location_site_code,
                l.sla_tier AS board_location_sla_tier,
                m.id AS board_machine_id,
                m.location_id AS board_machine_location_id,
                m.floor_wing AS board_machine_floor_wing,
                m.notes AS board_machine_notes,
                m.is_active AS board_machine_is_active,
                m.is_blocked_no_access AS board_machine_is_blocked_no_access,
                m.created_at AS board_machine_created_at,
                m.updated_at AS board_machine_updated_at,
                m.deleted_at AS board_machine_deleted_at,
                m.sanitary_status AS board_settings_sanitary_status,
                m.sanitary_frequency_days AS board_settings_sanitary_frequency_days,
                m.last_sanitary_inspection_at AS board_settings_last_sanitary_inspection_at,
                m.next_sanitary_inspection_due AS board_settings_next_sanitary_inspection_due,
                m.is_seasonal_pause AS board_settings_is_seasonal_pause,
                m.seasonal_pause_reason AS board_settings_seasonal_pause_reason,
                m.seasonal_pause_until AS board_settings_seasonal_pause_until,
                wn.comment_text AS board_workshop_note,
                wn.author_name AS board_workshop_author_name,
                wn.photo_path AS board_workshop_photo_path,
                wn.created_at AS board_workshop_created_at,
                ps.default_frequency_days AS board_settings_default_frequency_days,
                ps.max_allowed_days AS board_settings_max_allowed_days,
                ps.advance_warning_days AS board_settings_advance_warning_days,
                COALESCE(m.sanitary_frequency_days, ps.default_frequency_days) AS board_settings_effective_frequency_days,
                l.id AS board_location_id,
                l.address AS board_location_address,
                l.latitude AS board_location_latitude,
                l.longitude AS board_location_longitude,
                l.contact_name AS board_location_contact_name,
                l.contact_phone AS board_location_contact_phone,
                l.has_physical_reception AS board_location_has_physical_reception,
                l.is_active AS board_location_is_active,
                l.created_at AS board_location_created_at,
                l.updated_at AS board_location_updated_at,
                l.deleted_at AS board_location_deleted_at,
                (SELECT COUNT(*) FROM incident_comments c WHERE c.incident_id = i.id) AS board_comments_total,
                {$this->siteResponseSincePauseExpression('i')} AS board_site_response_since_pause
            FROM incidents i
            LEFT JOIN machines m ON i.machine_id = m.id
            LEFT JOIN locations l ON i.location_id = l.id
            LEFT JOIN preventive_settings ps
                ON {$this->dialect->castToText('ps.machine_type')} = {$this->dialect->castToText('m.machine_type')}
            LEFT JOIN (
                SELECT c.incident_id, MAX(c.id) AS last_internal_id
                FROM incident_comments c
                WHERE c.is_internal = {$this->dialect->booleanLiteral(true)}
                GROUP BY c.incident_id
            ) wl ON wl.incident_id = i.id
            LEFT JOIN incident_comments wn ON wn.id = wl.last_internal_id
            WHERE i.assigned_technician_id = :technician_id
              AND i.deleted_at IS NULL
        ";

        if (!empty($statuses)) {
            $placeholders = [];
            foreach ($statuses as $idx => $st) {
                $key = ":board_st_{$idx}";
                $placeholders[] = $key;
                $params[$key] = (string)$st;
            }
            $sql .= " AND i.status IN (" . implode(', ', $placeholders) . ")";
        }

        $sql .= " ORDER BY {$this->routeOrderExpression()}";

        $stmt = $this->pdo->prepare($sql);
        foreach ($params as $key => $val) {
            $stmt->bindValue($key, $val);
        }
        $stmt->execute();

        $board = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $machine = $this->hydrateBoardMachine($row);

            $board[] = [
                'incident' => Incident::fromDatabaseRow($row),
                'machine' => $machine,
                'location' => $this->hydrateBoardLocation($row),
                // Los ajustes efectivos sólo tienen sentido con la máquina delante: sin ella no hay
                // tipología que resolver y el controlador publica la degradación ya declarada.
                'settings' => $machine === null
                    ? null
                    : PdoPreventiveSettingsRepository::hydrateMachineSettings([
                        'machine_id' => $row['board_machine_id'],
                        'machine_code' => $row['machine_code'],
                        'machine_type' => $row['machine_type'],
                        'sanitary_status' => $row['board_settings_sanitary_status'],
                        'sanitary_frequency_days' => $row['board_settings_sanitary_frequency_days'],
                        'last_sanitary_inspection_at' => $row['board_settings_last_sanitary_inspection_at'],
                        'next_sanitary_inspection_due' => $row['board_settings_next_sanitary_inspection_due'],
                        'is_seasonal_pause' => $row['board_settings_is_seasonal_pause'],
                        'seasonal_pause_reason' => $row['board_settings_seasonal_pause_reason'],
                        'seasonal_pause_until' => $row['board_settings_seasonal_pause_until'],
                        'default_frequency_days' => $row['board_settings_default_frequency_days'],
                        'max_allowed_days' => $row['board_settings_max_allowed_days'],
                        'advance_warning_days' => $row['board_settings_advance_warning_days'],
                        'effective_frequency_days' => $row['board_settings_effective_frequency_days'],
                    ]),
                'comments_total' => (int)$row['board_comments_total'],
                'site_response_since_pause' => (bool)$row['board_site_response_since_pause'],
                'workshop_note' => $this->hydrateBoardWorkshopNote($row),
            ];
        }

        return $board;
    }

    /**
     * Máquina de una fila del tablero, o `null` si el expediente apunta a una máquina ausente.
     *
     * Se hidrata con el mismo constructor que usa `PdoMachineRepository` (`Machine::fromDatabaseRow`)
     * y sin el enriquecimiento de aviso activo, que la tarjeta de la ruta no publica.
     *
     * @param array<string, mixed> $row
     */
    private function hydrateBoardMachine(array $row): ?Machine
    {
        if (!isset($row['board_machine_id']) || $row['board_machine_id'] === null) {
            return null;
        }

        return Machine::fromDatabaseRow([
            'id' => $row['board_machine_id'],
            'location_id' => $row['board_machine_location_id'],
            'code' => $row['machine_code'],
            'model' => $row['machine_model'],
            'machine_type' => $row['machine_type'],
            'floor_wing' => $row['board_machine_floor_wing'],
            'notes' => $row['board_machine_notes'],
            'is_active' => $row['board_machine_is_active'],
            'is_blocked_no_access' => $row['board_machine_is_blocked_no_access'],
            'created_at' => $row['board_machine_created_at'],
            'updated_at' => $row['board_machine_updated_at'],
            'deleted_at' => $row['board_machine_deleted_at'],
        ]);
    }

    /**
     * Sede de una fila del tablero, o `null` si el expediente apunta a una sede ausente.
     *
     * @param array<string, mixed> $row
     */
    private function hydrateBoardLocation(array $row): ?Location
    {
        if (!isset($row['board_location_id']) || $row['board_location_id'] === null) {
            return null;
        }

        return Location::fromDatabaseRow([
            'id' => $row['board_location_id'],
            'site_code' => $row['location_site_code'],
            'name' => $row['location_name'],
            'sla_tier' => $row['board_location_sla_tier'] ?? null,
            'address' => $row['board_location_address'],
            'latitude' => $row['board_location_latitude'],
            'longitude' => $row['board_location_longitude'],
            'contact_name' => $row['board_location_contact_name'],
            'contact_phone' => $row['board_location_contact_phone'],
            'has_physical_reception' => $row['board_location_has_physical_reception'],
            'is_active' => $row['board_location_is_active'],
            'created_at' => $row['board_location_created_at'],
            'updated_at' => $row['board_location_updated_at'],
            'deleted_at' => $row['board_location_deleted_at'],
        ]);
    }

    /**
     * Latest internal workshop note of a route row, or null when the incident has none.
     *
     * The board reads it in the same query as the stop, so the technician route does not
     * pay an extra network round trip per board. Only internal comments are eligible
     * (Art. V.4) and the newest insertion wins, matching `findLastInternalNotesForIncidents()`.
     *
     * @param array<string, mixed> $row
     * @return array{note: string, author_name: string, photo_path: string|null, created_at: string|null}|null
     */
    private function hydrateBoardWorkshopNote(array $row): ?array
    {
        if (!array_key_exists('board_workshop_note', $row) || $row['board_workshop_note'] === null) {
            return null;
        }

        $photo = isset($row['board_workshop_photo_path']) && trim((string)$row['board_workshop_photo_path']) !== ''
            ? (string)$row['board_workshop_photo_path']
            : null;
        $createdAt = isset($row['board_workshop_created_at']) && trim((string)$row['board_workshop_created_at']) !== ''
            ? (string)$row['board_workshop_created_at']
            : null;

        return [
            'note' => trim((string)$row['board_workshop_note']),
            'author_name' => trim((string)($row['board_workshop_author_name'] ?? '')),
            'photo_path' => $photo,
            'created_at' => $createdAt,
        ];
    }

    /**
     * One consistent read of the whole incident file, for the coordinator detail modal.
     *
     * Module 09 needs everything that today is scattered across the triage table, the
     * audit console and the refunds inbox (RF-02 to RF-06, RNF-01) in a single round
     * trip. The method opens one read transaction so every piece comes from the same
     * snapshot and performs no writes at all: viewing a case must never mutate it
     * (Art. III, RNF-04).
     *
     * The identifier accepts the primary key (int or numeric string), a ticket code
     * (`TICK-2026-00142`) and the same code prefixed with `#`, because the modal is
     * fed from table rows where either form may travel.
     *
     * Rows are returned as fetched: deriving SLA, labels, permissions and masked
     * payment data belongs to `CoordinatorIncidentDetailService` (T-IDM-03), which
     * consumes this structure.
     *
     * @param int|string $identifier Incident id or ticket code, with optional '#' prefix.
     * @return array{
     *   incident: array<string, mixed>,
     *   machine: array<string, mixed>|null,
     *   location: array<string, mixed>|null,
     *   technician: array<string, mixed>|null,
     *   history: list<array<string, mixed>>,
     *   comments: list<array<string, mixed>>,
     *   requested_parts: list<array<string, mixed>>,
     *   replaced_parts: list<array<string, mixed>>,
     *   refund: array<string, mixed>|null
     * }|null Null when the incident does not exist or is soft-deleted.
     */
    public function findEnrichedDetailById(int|string $identifier): ?array
    {
        $incidentId = null;
        $ticketCode = null;

        if (is_int($identifier)) {
            if ($identifier < 1) {
                return null;
            }
            $incidentId = $identifier;
        } else {
            $candidate = trim($identifier);
            if (str_starts_with($candidate, '#')) {
                $candidate = trim(substr($candidate, 1));
            }

            if ($candidate === '') {
                return null;
            }

            if (ctype_digit($candidate)) {
                $incidentId = (int)$candidate;
            } else {
                $ticketCode = strtoupper($candidate);
            }
        }

        $isOwnTransaction = !$this->pdo->inTransaction();
        if ($isOwnTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            $incident = $this->fetchSingleRow(
                "SELECT i.* FROM incidents i WHERE i.deleted_at IS NULL"
                . ($ticketCode !== null ? " AND i.ticket_code = :ticket_code" : " AND i.id = :incident_id")
                . " LIMIT 1",
                $ticketCode !== null ? [':ticket_code' => $ticketCode] : [':incident_id' => $incidentId]
            );

            if ($incident === null) {
                if ($isOwnTransaction && $this->pdo->inTransaction()) {
                    $this->pdo->rollBack();
                }

                return null;
            }

            $incidentId = (int)$incident['id'];
            $technicianId = $incident['assigned_technician_id'] !== null
                ? (int)$incident['assigned_technician_id']
                : null;

            $result = [
                'incident' => $incident,
                'machine' => $this->fetchSingleRow(
                    "SELECT id, location_id, code, model, machine_type, floor_wing, sanitary_status, notes, is_active\r\n                     FROM machines WHERE id = :machine_id LIMIT 1",
                    [':machine_id' => (int)$incident['machine_id']]
                ),
                'location' => $this->fetchSingleRow(
                    "SELECT id, site_code, name, address, has_physical_reception, latitude, longitude, sla_tier\r\n                     FROM locations WHERE id = :location_id LIMIT 1",
                    [':location_id' => (int)$incident['location_id']]
                ),
                'technician' => $technicianId === null ? null : $this->fetchSingleRow(
                    "SELECT id, name, operator_code, role, is_active\r\n                     FROM users WHERE id = :technician_id LIMIT 1",
                    [':technician_id' => $technicianId]
                ),
                'history' => $this->fetchAllRows(
                    "SELECT h.id, h.user_id, h.from_status, h.to_status, h.action_note, h.created_at,\r\n                            u.name AS user_name, u.role AS user_role\r\n                     FROM incident_history h\r\n                     LEFT JOIN users u ON h.user_id = u.id\r\n                     WHERE h.incident_id = :incident_id\r\n                     ORDER BY h.created_at ASC, h.id ASC",
                    [':incident_id' => $incidentId]
                ),
                // Cadena de custodia (Módulo 26, RNF-01): una sola consulta indexada,
                // ordenada por el motor, dentro de la misma transacción de lectura. No
                // se resuelve nombre por fila: los snapshots ya vienen congelados.
                'assignments' => $this->fetchAllRows(
                    "SELECT a.id, a.incident_id, a.technician_id, a.technician_name_snapshot,
                            a.technician_code_snapshot, a.assignment_source, a.assigned_by,
                            a.assigned_by_name_snapshot, a.assigned_at, a.unassigned_at,
                            a.unassigned_by, a.unassigned_by_name_snapshot,
                            a.unassignment_reason_type, a.reassignment_reason, a.created_at
                     FROM incident_assignments a
                     WHERE a.incident_id = :incident_id
                     ORDER BY a.assigned_at ASC, a.id ASC",
                    [':incident_id' => $incidentId]
                ),                'comments' => $this->fetchAllRows(
                    "SELECT c.id, c.author_type, c.user_id, c.author_name, c.comment_text,\r\n                            c.photo_path, c.is_internal, c.created_at\r\n                     FROM incident_comments c\r\n                     WHERE c.incident_id = :incident_id\r\n                     ORDER BY c.created_at ASC, c.id ASC",
                    [':incident_id' => $incidentId]
                ),
                'requested_parts' => $this->fetchAllRows(
                    "SELECT r.id, r.spare_part_id, r.is_out_of_catalog, r.custom_part_description,\r\n                            r.quantity, r.status, r.created_at, p.part_code, p.name AS part_name\r\n                     FROM spare_part_requests r\r\n                     LEFT JOIN spare_parts p ON r.spare_part_id = p.id\r\n                     WHERE r.incident_id = :incident_id\r\n                     ORDER BY r.created_at ASC, r.id ASC",
                    [':incident_id' => $incidentId]
                ),
                'replaced_parts' => $this->fetchAllRows(
                    "SELECT rp.id, rp.spare_part_id, rp.is_out_of_catalog, rp.custom_part_name,\r\n                            rp.quantity, rp.unit_cost_snapshot, rp.total_cost_snapshot, rp.old_part_destination,\r\n                            rp.notes, rp.installed_at, rp.created_at, p.part_code, p.name AS part_name\r\n                     FROM incident_replaced_parts rp\r\n                     LEFT JOIN spare_parts p ON rp.spare_part_id = p.id\r\n                     WHERE rp.incident_id = :incident_id AND rp.intervention_type = 'INCIDENT'\r\n                     ORDER BY rp.installed_at ASC, rp.id ASC",
                    [':incident_id' => $incidentId]
                ),
                'refund' => $this->fetchSingleRow(
                    "SELECT id, incident_id, machine_id, location_id, claimant_name, claimant_contact,\r\n                            claimed_amount, product_attempted, compensation_method, bizum_phone, iban, status,\r\n                            technician_finding, recovered_amount, cash_custody_action, technician_justification,\r\n                            technician_inspected_at, technician_id, coordinator_decision, approved_amount,\r\n                            coordinator_justification, coordinator_id, payment_reference, paid_amount, paid_at,\r\n                            hand_delivered_at, created_at, updated_at\r\n                     FROM refund_requests\r\n                     WHERE incident_id = :incident_id AND deleted_at IS NULL\r\n                     ORDER BY id DESC\r\n                     LIMIT 1",
                    [':incident_id' => $incidentId]
                ),
            ];

            if ($isOwnTransaction) {
                $this->pdo->commit();
            }

            return $result;
        } catch (Throwable $e) {
            if ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Runs one prepared read and returns its first row, or null when there is none.
     *
     * @param array<string, int|string|null> $params
     * @return array<string, mixed>|null
     */
    private function fetchSingleRow(string $sql, array $params): ?array
    {
        $stmt = $this->pdo->prepare($sql);
        $this->bindParams($stmt, $params);
        $stmt->execute();
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return $row === false ? null : $row;
    }

    /**
     * Runs one prepared read and returns every row as an associative array.
     *
     * @param array<string, int|string|null> $params
     * @return list<array<string, mixed>>
     */
    private function fetchAllRows(string $sql, array $params): array
    {
        $stmt = $this->pdo->prepare($sql);
        $this->bindParams($stmt, $params);
        $stmt->execute();

        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    /**
     * Binds a homogeneous parameter map with the narrowest PDO type.
     *
     * @param array<string, int|string|null> $params
     */
    private function bindParams(PDOStatement $stmt, array $params): void
    {
        foreach ($params as $key => $value) {
            if ($value === null) {
                $stmt->bindValue($key, null, PDO::PARAM_NULL);
            } elseif (is_int($value)) {
                $stmt->bindValue($key, $value, PDO::PARAM_INT);
            } else {
                $stmt->bindValue($key, $value, PDO::PARAM_STR);
            }
        }
    }

    /**
     * Actualiza los campos mutables y el estado de una incidencia.
     */
    public function update(Incident $incident): bool
    {
        if ($incident->getId() === null) {
            return false;
        }

        $sql = "
            UPDATE incidents SET
                assigned_technician_id = :assigned_technician_id,
                category = :category,
                description = :description,
                retained_money_amount = :retained_money_amount,
                photo_path = :photo_path,
                urgency = :urgency,
                status = :status,
                assigned_at = :assigned_at,
                started_at = :started_at,
                pending_parts_reason = :pending_parts_reason,
                resolution_diagnosis = :resolution_diagnosis,
                resolution_action = :resolution_action,
                resolved_at = :resolved_at,
                reopen_reason = :reopen_reason,
                reopened_at = :reopened_at,
                closed_at = :closed_at,
                cancellation_reason = :cancellation_reason,
                cancelled_at = :cancelled_at,
                pending_info_reason_category = :pending_info_reason_category,
                pending_info_reason_text = :pending_info_reason_text,
                paused_at = :paused_at,
                total_pending_info_seconds = :total_pending_info_seconds,
                sla_target_at = :sla_target_at,
                sla_target_minutes = :sla_target_minutes,
                root_cause_id = :root_cause_id,
                standard_solution_id = :standard_solution_id,
                root_cause_code_snapshot = :root_cause_code_snapshot,
                root_cause_category_snapshot = :root_cause_category_snapshot,
                root_cause_name_snapshot = :root_cause_name_snapshot,
                standard_solution_code_snapshot = :standard_solution_code_snapshot,
                standard_solution_name_snapshot = :standard_solution_name_snapshot
            WHERE id = :id
              AND deleted_at IS NULL
        ";

        // C1 / Art. III.3: si el expediente ya tenía una clasificación y esta
        // escritura la sustituye, el episodio anterior se perpetúa en la línea
        // de tiempo inmutable antes de tocar las columnas vigentes. Así una
        // reapertura en garantía (< 48 h) que se resuelve con otra causa no
        // borra el voto anterior de la trazabilidad del expediente.
        $this->preservePreviousResolutionTaxonomy($incident);

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':id', $incident->getId(), PDO::PARAM_INT);
        $stmt->bindValue(':assigned_technician_id', $incident->getAssignedTechnicianId(), $incident->getAssignedTechnicianId() !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
        $stmt->bindValue(':category', $incident->getCategory()->value, PDO::PARAM_STR);
        $stmt->bindValue(':description', $incident->getDescription(), PDO::PARAM_STR);
        $stmt->bindValue(':retained_money_amount', $incident->getRetainedMoneyAmount(), $incident->getRetainedMoneyAmount() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':photo_path', $incident->getPhotoPath(), $incident->getPhotoPath() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':urgency', $incident->getUrgency()->value, PDO::PARAM_STR);
        $stmt->bindValue(':status', $incident->getStatus()->value, PDO::PARAM_STR);
        $stmt->bindValue(':assigned_at', $incident->getAssignedAt(), $incident->getAssignedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':started_at', $incident->getStartedAt(), $incident->getStartedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':pending_parts_reason', $incident->getPendingPartsReason(), $incident->getPendingPartsReason() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':resolution_diagnosis', $incident->getResolutionDiagnosis(), $incident->getResolutionDiagnosis() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':resolution_action', $incident->getResolutionAction(), $incident->getResolutionAction() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':resolved_at', $incident->getResolvedAt(), $incident->getResolvedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':reopen_reason', $incident->getReopenReason(), $incident->getReopenReason() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':reopened_at', $incident->getReopenedAt(), $incident->getReopenedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':closed_at', $incident->getClosedAt(), $incident->getClosedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':cancellation_reason', $incident->getCancellationReason(), $incident->getCancellationReason() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':cancelled_at', $incident->getCancelledAt(), $incident->getCancelledAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        // Estado de pausa (módulo 11): el agregado es la única fuente de verdad y esta
        // escritura es su persistencia completa. `total_pending_info_seconds` es el
        // acumulador de todos los intervalos y sólo lo mueve `resumePendingInfo()`.
        $pauseCategory = $incident->getPendingInfoReasonCategory();
        $stmt->bindValue(
            ':pending_info_reason_category',
            $pauseCategory?->value,
            $pauseCategory !== null ? PDO::PARAM_STR : PDO::PARAM_NULL
        );
        $stmt->bindValue(':pending_info_reason_text', $incident->getPendingInfoReasonText(), $incident->getPendingInfoReasonText() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':paused_at', $incident->getPausedAt(), $incident->getPausedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':total_pending_info_seconds', $incident->getTotalPendingInfoSeconds(), PDO::PARAM_INT);
        $stmt->bindValue(':sla_target_at', $incident->getSlaTargetAt(), $incident->getSlaTargetAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':sla_target_minutes', $incident->getSlaTargetMinutes(), PDO::PARAM_INT);
        $this->bindResolutionTaxonomy($stmt, $incident);

        return $stmt->execute();
    }

    /**
     * Enlaza los siete parámetros de la clasificación de resolución (Módulo 25).
     *
     * La categoría congelada viaja como etiqueta del `ENUM`; un `NULL` en los
     * siete campos es el estado válido de un expediente histórico sin clasificar,
     * y la coherencia todo-o-nada la garantiza `chk_incidents_taxonomy_coherence`
     * además de la validación de la entidad.
     */
    private function bindResolutionTaxonomy(PDOStatement $stmt, Incident $incident): void
    {
        $rootCauseId = $incident->getRootCauseId();
        $solutionId = $incident->getStandardSolutionId();
        $categorySnapshot = $incident->getRootCauseCategorySnapshot();

        $stmt->bindValue(':root_cause_id', $rootCauseId, $rootCauseId !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
        $stmt->bindValue(':standard_solution_id', $solutionId, $solutionId !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
        $stmt->bindValue(':root_cause_code_snapshot', $incident->getRootCauseCodeSnapshot(), $incident->getRootCauseCodeSnapshot() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':root_cause_category_snapshot', $categorySnapshot?->value, $categorySnapshot !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':root_cause_name_snapshot', $incident->getRootCauseNameSnapshot(), $incident->getRootCauseNameSnapshot() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':standard_solution_code_snapshot', $incident->getStandardSolutionCodeSnapshot(), $incident->getStandardSolutionCodeSnapshot() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':standard_solution_name_snapshot', $incident->getStandardSolutionNameSnapshot(), $incident->getStandardSolutionNameSnapshot() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
    }

    /**
     * Perpetúa en `incident_history` la clasificación que va a ser sustituida
     * (C1, Art. III.3).
     *
     * Sólo actúa cuando la fila persistida ya tenía taxonomía y la entidad que
     * se va a grabar trae otra distinta; así una actualización rutinaria del
     * expediente no escribe eventos de más y un renombrado del catálogo no
     * altera los snapshots (que son copias, no referencias).
     */
    private function preservePreviousResolutionTaxonomy(Incident $incident): void
    {
        $incidentId = $incident->getId();
        if ($incidentId === null || !$incident->hasResolutionTaxonomy()) {
            return;
        }

        $stmt = $this->pdo->prepare(
            'SELECT status,
                    root_cause_id,
                    standard_solution_id,
                    root_cause_code_snapshot,
                    root_cause_category_snapshot,
                    root_cause_name_snapshot,
                    standard_solution_code_snapshot,
                    standard_solution_name_snapshot
               FROM incidents
              WHERE id = :id
                AND deleted_at IS NULL
              LIMIT 1'
        );
        $stmt->bindValue(':id', $incidentId, PDO::PARAM_INT);
        $stmt->execute();
        $previous = $stmt->fetch(PDO::FETCH_ASSOC);

        if ($previous === false || $previous['root_cause_id'] === null) {
            return;
        }

        $unchanged = (int)$previous['root_cause_id'] === $incident->getRootCauseId()
            && (int)$previous['standard_solution_id'] === $incident->getStandardSolutionId()
            && (string)$previous['root_cause_code_snapshot'] === $incident->getRootCauseCodeSnapshot()
            && (string)$previous['root_cause_category_snapshot'] === $incident->getRootCauseCategorySnapshot()?->value
            && (string)$previous['root_cause_name_snapshot'] === $incident->getRootCauseNameSnapshot()
            && (string)$previous['standard_solution_code_snapshot'] === $incident->getStandardSolutionCodeSnapshot()
            && (string)$previous['standard_solution_name_snapshot'] === $incident->getStandardSolutionNameSnapshot();

        if ($unchanged) {
            return;
        }

        $note = 'Clasificación previa preservada antes de re-clasificar el expediente (Art. III.3, C1): '
            . '[Causa Raíz: ' . $previous['root_cause_code_snapshot'] . ' - ' . $previous['root_cause_name_snapshot']
            . ' | Solución: ' . $previous['standard_solution_code_snapshot'] . ' - ' . $previous['standard_solution_name_snapshot'] . ']';

        // Bloque máquina-legible para la línea de tiempo de Coordinación y el
        // detalle del técnico (`EARS 04.1`). El texto humano anterior se conserva
        // para la lectura de auditoría; si la codificación fallara, el evento
        // sigue existiendo con la nota humana y el parser cae al respaldo.
        $snapshot = [
            'root_cause_code' => (string)$previous['root_cause_code_snapshot'],
            'root_cause_category' => (string)$previous['root_cause_category_snapshot'],
            'root_cause_name' => (string)$previous['root_cause_name_snapshot'],
            'standard_solution_code' => (string)$previous['standard_solution_code_snapshot'],
            'standard_solution_name' => (string)$previous['standard_solution_name_snapshot'],
        ];
        $encodedSnapshot = json_encode($snapshot, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($encodedSnapshot !== false) {
            $note .= ' ' . ResolutionTaxonomyHistoryParser::JSON_MARKER . $encodedSnapshot;
        }

        $this->insertHistory(
            $incidentId,
            null,
            $previous['status'] !== null ? (string)$previous['status'] : null,
            $incident->getStatus()->value,
            $note
        );
    }

    /**
     * Persiste la pausa y su evento de historial en una sola sentencia.
     *
     * Escribe sólo las columnas que la transición cambia: el resto del expediente
     * conserva su valor persistido. El historial se inserta desde la fila
     * actualizada, de modo que no puede quedar una pausa sin su rastro (Art. III).
     */
    public function updateAndRecordPauseEvent(
        Incident $incident,
        int $userId,
        IncidentStatus $fromStatus,
        IncidentPauseReasonCategory $category,
        string $reasonText,
        DateTimeImmutable $pausedAt
    ): bool {
        if ($incident->getId() === null) {
            return false;
        }

        $normalizedReason = trim($reasonText);
        if ($normalizedReason === '') {
            throw new InvalidArgumentException('El evento de pausa exige la justificación declarada.');
        }

        if (!$this->dialect->isPostgres()) {
            // El motor heredado conserva la ruta de dos escrituras: la unidad
            // transaccional la garantiza el servicio que llama.
            if (!$this->update($incident)) {
                return false;
            }

            $this->recordPauseEvent($incident->getId(), $userId, $fromStatus, $category, $normalizedReason, $pausedAt);

            return true;
        }

        $actionNote = 'Pausa de SLA (Pendiente de Información).'
            . self::PAUSE_NOTE_CAUSE_MARKER . $category->label() . ' [' . $category->value . '].'
            . self::PAUSE_NOTE_REASON_MARKER . $normalizedReason;

        $sql = "
            WITH updated AS (
                UPDATE incidents
                SET status = :status,
                    pending_info_reason_category = :reason_category,
                    pending_info_reason_text = :reason_text,
                    paused_at = :paused_at,
                    total_pending_info_seconds = :total_pending_info_seconds,
                    sla_target_at = :sla_target_at
                WHERE id = :id
                  AND deleted_at IS NULL
                RETURNING id
            ),
            new_hist AS (
                INSERT INTO incident_history (
                    incident_id,
                    user_id,
                    from_status,
                    to_status,
                    action_note,
                    created_at
                )
                SELECT
                    id,
                    :user_id,
                    :from_status,
                    :to_status,
                    :action_note,
                    :event_at
                FROM updated
                RETURNING id
            )
            SELECT updated.id, (SELECT COUNT(*) FROM new_hist) AS history_rows
            FROM updated
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':status', $incident->getStatus()->value, PDO::PARAM_STR);
        $stmt->bindValue(':reason_category', $category->value, PDO::PARAM_STR);
        $stmt->bindValue(':reason_text', $incident->getPendingInfoReasonText(), $incident->getPendingInfoReasonText() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':paused_at', $incident->getPausedAt(), $incident->getPausedAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':total_pending_info_seconds', $incident->getTotalPendingInfoSeconds(), PDO::PARAM_INT);
        $stmt->bindValue(':sla_target_at', $incident->getSlaTargetAt(), $incident->getSlaTargetAt() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':id', $incident->getId(), PDO::PARAM_INT);
        $stmt->bindValue(':user_id', $userId, PDO::PARAM_INT);
        $stmt->bindValue(':from_status', $fromStatus->value, PDO::PARAM_STR);
        $stmt->bindValue(':to_status', IncidentStatus::PENDING_INFO->value, PDO::PARAM_STR);
        $stmt->bindValue(':action_note', $actionNote, PDO::PARAM_STR);
        $stmt->bindValue(':event_at', $pausedAt->format('Y-m-d\TH:i:sP'), PDO::PARAM_STR);
        $stmt->execute();

        return $stmt->fetch(PDO::FETCH_ASSOC) !== false;
    }

    /**
     * Aplica Soft Delete preservando intacto el registro físico en la base de datos (RNF-03).
     */
    public function softDelete(int $id): bool
    {
        $sql = "
            UPDATE incidents
            SET deleted_at = CURRENT_TIMESTAMP
            WHERE id = :id
              AND deleted_at IS NULL
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':id', $id, PDO::PARAM_INT);
        $stmt->execute();

        return $stmt->rowCount() > 0;
    }

    /**
     * Inserta un registro inmutable en incident_history.
     */
    public function insertHistory(
        int $incidentId,
        ?int $userId,
        ?string $fromStatus,
        string $toStatus,
        ?string $actionNote = null
    ): int {
        $sql = "
            INSERT INTO incident_history (
                incident_id,
                user_id,
                from_status,
                to_status,
                action_note,
                created_at
            ) VALUES (
                :incident_id,
                :user_id,
                :from_status,
                :to_status,
                :action_note,
                CURRENT_TIMESTAMP
            )
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':incident_id', $incidentId, PDO::PARAM_INT);
        $stmt->bindValue(':user_id', $userId, $userId !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
        $stmt->bindValue(':from_status', $fromStatus, $fromStatus !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':to_status', $toStatus, PDO::PARAM_STR);
        $stmt->bindValue(':action_note', $actionNote, $actionNote !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);

        $stmt->execute();
        return (int)$this->pdo->lastInsertId();
    }

    /**
     * Obtiene el historial de auditoría inmutable de una incidencia ordenado cronológicamente.
     *
     * @param int $incidentId
     * @return list<IncidentHistory>
     */
    public function getHistory(int $incidentId): array
    {
        $sql = "
            SELECT 
                h.*,
                u.name AS user_name,
                u.role AS user_role
            FROM incident_history h
            LEFT JOIN users u ON h.user_id = u.id
            WHERE h.incident_id = :incident_id
            ORDER BY h.created_at ASC, h.id ASC
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':incident_id', $incidentId, PDO::PARAM_INT);
        $stmt->execute();

        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        return array_map(fn(array $row) => IncidentHistory::fromDatabaseRow($row), $rows);
    }

    /**
     * Añade un nuevo comentario o evidencia fotográfica a la bitácora de la incidencia (RF-02 / EARS 2.3).
     * Garantiza que la fotografía original en incidents.photo_path no sea sobreescrita.
     */
    public function addComment(IncidentComment $comment): IncidentComment
    {
        $sql = "
            INSERT INTO incident_comments (
                incident_id,
                author_type,
                user_id,
                author_name,
                comment_text,
                photo_path,
                is_internal,
                created_at
            ) VALUES (
                :incident_id,
                :author_type,
                :user_id,
                :author_name,
                :comment_text,
                :photo_path,
                :is_internal,
                CURRENT_TIMESTAMP
            )
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':incident_id', $comment->getIncidentId(), PDO::PARAM_INT);
        $stmt->bindValue(':author_type', $comment->getAuthorType(), PDO::PARAM_STR);
        $stmt->bindValue(':user_id', $comment->getUserId(), $comment->getUserId() !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
        $stmt->bindValue(':author_name', $comment->getAuthorName(), PDO::PARAM_STR);
        $stmt->bindValue(':comment_text', $comment->getCommentText(), PDO::PARAM_STR);
        $stmt->bindValue(':photo_path', $comment->getPhotoPath(), $comment->getPhotoPath() !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':is_internal', $comment->isInternal(), PDO::PARAM_BOOL);

        $stmt->execute();
        $id = (int)$this->pdo->lastInsertId();

        $fetchStmt = $this->pdo->prepare("
            SELECT c.*, i.ticket_code 
            FROM incident_comments c
            JOIN incidents i ON c.incident_id = i.id
            WHERE c.id = :id
            LIMIT 1
        ");
        $fetchStmt->execute([':id' => $id]);
        $row = $fetchStmt->fetch(PDO::FETCH_ASSOC);

        if (!$row) {
            return new IncidentComment(
                id: $id,
                incidentId: $comment->getIncidentId(),
                authorType: $comment->getAuthorType(),
                userId: $comment->getUserId(),
                authorName: $comment->getAuthorName(),
                commentText: $comment->getCommentText(),
                photoPath: $comment->getPhotoPath(),
                isInternal: $comment->isInternal(),
                createdAt: date('Y-m-d\TH:i:sP'),
                ticketCode: $comment->getTicketCode()
            );
        }

        return IncidentComment::fromDatabaseRow($row);
    }

    /**
     * Recupera los comentarios asociados a una incidencia.
     *
     * @param int $incidentId
     * @param bool $includeInternal Si es false, excluye comentarios internos (RNF-04).
     * @return list<IncidentComment>
     */
    public function getComments(int $incidentId, bool $includeInternal = true): array
    {
        $sql = "
            SELECT c.*, i.ticket_code
            FROM incident_comments c
            JOIN incidents i ON c.incident_id = i.id
            WHERE c.incident_id = :incident_id
        ";

        if (!$includeInternal) {
            $sql .= " AND c.is_internal = {$this->dialect->booleanLiteral(false)}";
        }

        $sql .= " ORDER BY c.created_at ASC, c.id ASC";

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute([':incident_id' => $incidentId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        return array_map(fn(array $row) => IncidentComment::fromDatabaseRow($row), $rows);
    }

    /**
     * Recupera un bloque paginado por cursor de los comentarios de una incidencia
     * (Módulo 10, T-COM-02 · RF-01.2, RF-01.3, RNF-02).
     *
     * La consulta aprovecha el índice `idx_comments_incident` (incident_id,
     * created_at): filtra por la incidencia, toma el bloque de mensajes más
     * recientes (DESC) recortado por el cursor `beforeId` y lo reordena en
     * ascendente para entregarlo cronológicamente, sin escanear tablas completas.
     * El desempate por `id` garantiza orden inequívoco ante marcas temporales
     * iguales (milisegundos del servidor).
     */
    public function getCommentsPaged(int $incidentId, bool $includeInternal, int $limit = 50, ?int $beforeId = null): array
    {
        $sql = "
            SELECT c.*, i.ticket_code
            FROM incident_comments c
            JOIN incidents i ON c.incident_id = i.id
            WHERE c.incident_id = :incident_id
        ";

        // Segregación estricta de notas internas ante perfiles de Sede (Art. V.4).
        if (!$includeInternal) {
            $sql .= " AND c.is_internal = {$this->dialect->booleanLiteral(false)}";
        }

        // Paginación retrospectiva por cursor: solo mensajes más antiguos que el
        // mensaje más antiguo ya cargado en el cliente (RF-01.3).
        if ($beforeId !== null) {
            $sql .= " AND c.id < :before_id";
        }

        $sql .= " ORDER BY c.created_at DESC, c.id DESC LIMIT :limit_rows";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':incident_id', $incidentId, PDO::PARAM_INT);
        if ($beforeId !== null) {
            $stmt->bindValue(':before_id', $beforeId, PDO::PARAM_INT);
        }
        $stmt->bindValue(':limit_rows', $limit, PDO::PARAM_INT);
        $stmt->execute();

        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // El bloque se capturó de más reciente a más antiguo: se invierte para
        // entregarse en orden cronológico de lectura (más antiguo primero).
        $rows = array_reverse($rows);

        return array_map(fn(array $row) => IncidentComment::fromDatabaseRow($row), $rows);
    }

    /**
     * Cuenta los comentarios de una incidencia con recuentos segregados
     * (Módulo 10, T-COM-02 · RF-01.1): solo públicos para la Sede
     * (las notas internas se excluyen) o el total público + interno para Técnicos y
     * Coordinadores (sin filtro).
     */
    public function countComments(int $incidentId, bool $includeInternal): int
    {
        $sql = "SELECT COUNT(*) FROM incident_comments WHERE incident_id = :incident_id";

        if (!$includeInternal) {
            $sql .= " AND is_internal = {$this->dialect->booleanLiteral(false)}";
        }

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute([':incident_id' => $incidentId]);

        return (int)$stmt->fetchColumn();
    }

    /**
     * Cuenta los comentarios de un conjunto de incidencias en UNA sola ida y vuelta
     * (Módulo 10, RF-01.1; T-HYBRID-27 · RNF-01).
     *
     * Es la forma agregada de `countComments()` para los listados: un único
     * `GROUP BY incident_id` sirve los recuentos de todos los expedientes en lugar de
     * una consulta por fila. La bandeja de triaje pagaba 14,2 idas y vueltas contra el
     * motor remoto por este patrón N+1; con el agregado el coste deja de crecer con el
     * número de filas. Sólo aparecen en el mapa los expedientes con comentarios: el
     * consumidor publica 0 para los ausentes.
     *
     * @param list<int> $incidentIds
     * @param bool $includeInternal
     * @return array<int, int> Mapa `id de incidencia => recuento`.
     */
    public function countCommentsForIncidents(array $incidentIds, bool $includeInternal): array
    {
        // Deduplicado y saneado: el agregado no repite expedientes ni acepta IDs que
        // no pueden existir, de modo que la sentencia nunca lleva huecos ni ceros.
        $ids = [];
        foreach ($incidentIds as $rawId) {
            $id = (int)$rawId;
            if ($id > 0) {
                $ids[$id] = $id;
            }
        }

        if ($ids === []) {
            return [];
        }

        $placeholders = [];
        $params = [];
        foreach (array_values($ids) as $index => $id) {
            $key = ":comment_incident_{$index}";
            $placeholders[] = $key;
            $params[$key] = $id;
        }

        $sql = 'SELECT incident_id, COUNT(*) AS comments_total'
            . ' FROM incident_comments'
            . ' WHERE incident_id IN (' . implode(', ', $placeholders) . ')';

        if (!$includeInternal) {
            $sql .= " AND is_internal = {$this->dialect->booleanLiteral(false)}";
        }

        $sql .= ' GROUP BY incident_id';

        $stmt = $this->pdo->prepare($sql);
        foreach ($params as $key => $value) {
            $stmt->bindValue($key, $value, PDO::PARAM_INT);
        }
        $stmt->execute();

        $counts = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $counts[(int)$row['incident_id']] = (int)$row['comments_total'];
        }

        return $counts;
    }

    /**
     * Última Nota Interna de Taller de cada expediente en UNA sola consulta
     * (Módulo 36, RF-05.2.2; T-HYBRID-27 · RNF-01).
     *
     * La tarjeta del técnico SAT necesita la nota y la foto con las que el reponedor
     * escaló la avería. Pedirlas parada a parada con `getComments()` reintroduciría el
     * N+1 que la bandeja ya curó; esta lectura agrega el último comentario interno por
     * expediente y el controlador lo publica en el payload de la parada.
     *
     * El «último» se resuelve por `MAX(id)`, el orden de inserción del servidor, que es
     * el mismo orden cronológico con el que el hilo se escribe. Sólo se leen notas con
     * `is_internal = TRUE` (Art. V.4); los expedientes sin nota no aparecen en el mapa.
     *
     * @param list<int> $incidentIds
     * @return array<int, array{note: string, author_name: string, photo_path: string|null, created_at: string|null}>
     */
    public function findLastInternalNotesForIncidents(array $incidentIds): array
    {
        $ids = [];
        foreach ($incidentIds as $rawId) {
            $id = (int)$rawId;
            if ($id > 0) {
                $ids[$id] = $id;
            }
        }

        if ($ids === []) {
            return [];
        }

        $placeholders = [];
        $params = [];
        foreach (array_values($ids) as $index => $id) {
            $key = ":workshop_incident_{$index}";
            $placeholders[] = $key;
            $params[$key] = $id;
        }

        $internal = $this->dialect->booleanLiteral(true);
        $sql = 'SELECT c.incident_id, c.comment_text, c.author_name, c.photo_path, c.created_at'
            . ' FROM incident_comments c'
            . ' JOIN ('
            . '   SELECT incident_id, MAX(id) AS last_id'
            . '     FROM incident_comments'
            . "    WHERE is_internal = {$internal}"
            . '      AND incident_id IN (' . implode(', ', $placeholders) . ')'
            . '    GROUP BY incident_id'
            . ' ) latest ON latest.last_id = c.id';

        $stmt = $this->pdo->prepare($sql);
        foreach ($params as $key => $value) {
            $stmt->bindValue($key, $value, PDO::PARAM_INT);
        }
        $stmt->execute();

        $notes = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $photo = isset($row['photo_path']) && trim((string)$row['photo_path']) !== ''
                ? (string)$row['photo_path']
                : null;
            $createdAt = isset($row['created_at']) && trim((string)$row['created_at']) !== ''
                ? (string)$row['created_at']
                : null;

            $notes[(int)$row['incident_id']] = [
                'note' => trim((string)($row['comment_text'] ?? '')),
                'author_name' => trim((string)($row['author_name'] ?? '')),
                'photo_path' => $photo,
                'created_at' => $createdAt,
            ];
        }

        return $notes;
    }

    /**
     * Cuenta el número de eventos de reapertura previos registrados en la auditoría (RF-09 / EARS 9.3).
     */
    public function countReopenEvents(int $incidentId): int
    {
        $sql = "
            SELECT COUNT(*) 
            FROM incident_history 
            WHERE incident_id = :incident_id 
              AND to_status IN ('REOPENED', 'REABIERTA')
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute([':incident_id' => $incidentId]);

        return (int)$stmt->fetchColumn();
    }

    /**
     * Marca un expediente como "Avería Crónica" al superar el límite de 2 reaperturas sucesivas (EARS 9.3).
     */
    public function markAsChronic(int $incidentId): bool
    {
        $sql = "
            UPDATE incidents
            SET reopen_reason = CONCAT(COALESCE(reopen_reason, ''), ' [AVERÍA CRÓNICA]')
            WHERE id = :id
              AND deleted_at IS NULL
        ";

        $stmt = $this->pdo->prepare($sql);
        $updated = $stmt->execute([':id' => $incidentId]);

        // Registrar en el historial la marca de Avería Crónica
        $this->insertHistory(
            $incidentId,
            null,
            'RESOLVED',
            'RESOLVED',
            'Expediente catalogado como Avería Crónica tras superar el límite de 2 reaperturas sucesivas.'
        );

        return $updated;
    }

    /**
     * Marca la Alerta Inmediata de Frío como emitida en el ciclo vigente (RF-03.1, RF-04.4).
     */
    public function markColdAlertSent(int $incidentId, ?DateTimeImmutable $sentAt = null): bool
    {
        $sql = "
            UPDATE incidents
            SET cold_alert_sent_at = :sent_at,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = :id
              AND deleted_at IS NULL
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':sent_at', ($sentAt ?? new DateTimeImmutable('now'))->format('Y-m-d H:i:sP'), PDO::PARAM_STR);
        $stmt->bindValue(':id', $incidentId, PDO::PARAM_INT);

        return $stmt->execute() && $stmt->rowCount() > 0;
    }

    /**
     * Expedientes activos bajo vigilancia sanitaria candidatos al reloj de inminencia de SLA
     * (RF-04.1, RF-04.2, RF-04.3):
     *
     *   - La máquina es perecedera o mixta con módulo refrigerado (`PERISHABLE_FOOD`,
     *     `COMBO`), que es la definición de vigilancia sanitaria del Art. II.
     *   - El expediente está vivo (`REGISTERED`, `REOPENED`, `ASSIGNED`, `IN_PROGRESS`,
     *     `PENDING_PARTS` o `PENDING_INFO`): se incluye de forma deliberada el ticket
     *     pausado, porque el deterioro biológico no se detiene aunque el inmueble esté
     *     cerrado (RF-04.3).
     *   - Han transcurrido al menos 2 horas naturales continuas desde `cycle_started_at`,
     *     umbral mínimo que habilita cualquiera de los dos avisos. Los umbrales finos de
     *     2h/3h y la deduplicación por marca se juzgan en `NotificationDispatcherService`.
     *
     * Se traen en UNA sola consulta con el mismo `SELECT` enriquecido que el resto de
     * lecturas del repositorio, de modo que el despachador no dispara una consulta por
     * candidato.
     *
     * @return list<Incident>
     */
    public function findActiveSanitaryWatchIncidentsForSlaWatch(?DateTimeImmutable $now = null): array
    {
        $reference = $now ?? new DateTimeImmutable('now');
        $cutoff = $reference->modify('-2 hours');

        $sql = "
            SELECT
                i.*,
                m.code AS machine_code,
                m.model AS machine_model,
                m.machine_type AS machine_type,
                l.name AS location_name,
                l.site_code AS location_site_code,
                u.name AS technician_name
            FROM incidents i
            JOIN machines m ON i.machine_id = m.id
            LEFT JOIN locations l ON i.location_id = l.id
            LEFT JOIN users u ON i.assigned_technician_id = u.id
            WHERE i.deleted_at IS NULL
              AND i.status NOT IN ('RESOLVED', 'CLOSED', 'CANCELLED')
              AND m.machine_type IN ('PERISHABLE_FOOD', 'COMBO')
              AND i.cycle_started_at <= :cutoff
            ORDER BY i.cycle_started_at ASC, i.id ASC
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':cutoff', $cutoff->format('Y-m-d H:i:sP'), PDO::PARAM_STR);
        $stmt->execute();

        return array_map(
            static fn(array $row): Incident => Incident::fromDatabaseRow($row),
            $stmt->fetchAll(PDO::FETCH_ASSOC)
        );
    }

    /**
     * Marca la alerta de inminencia de SLA (2h o 3h) como emitida en el ciclo vigente (RF-04.1, RF-04.2).
     *
     * La marca es por umbral: un expediente puede haber avisado de las 2h y aún
     * no de las 3h. `$hours` sólo admite 2 o 3.
     *
     * **Sellado condicional (RF-04.4).** El `UPDATE` exige que la columna del
     * umbral siga a `NULL` y devuelve `false` cuando otro proceso (o una pasada
     * anterior) ya la selló. El vigilante usa ese veredicto como cerrojo
     * anti-spam: sólo encola la alerta quien gana el sellado, de modo que dos
     * pasadas solapadas no emiten jamás el mismo aviso por duplicado (RNF-06).
     */
    public function markSlaAlertSent(int $incidentId, int $hours, ?DateTimeImmutable $sentAt = null): bool
    {
        $column = match ($hours) {
            2 => 'sla_2h_alert_sent_at',
            3 => 'sla_3h_alert_sent_at',
            default => throw new InvalidArgumentException('El umbral de SLA sólo puede ser de 2 o 3 horas.'),
        };

        $sql = "
            UPDATE incidents
            SET {$column} = :sent_at,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = :id
              AND {$column} IS NULL
              AND deleted_at IS NULL
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':sent_at', ($sentAt ?? new DateTimeImmutable('now'))->format('Y-m-d H:i:sP'), PDO::PARAM_STR);
        $stmt->bindValue(':id', $incidentId, PDO::PARAM_INT);

        return $stmt->execute() && $stmt->rowCount() > 0;
    }

    /**
     * Asigna un técnico de campo a la incidencia y transiciona al estado ASSIGNED.
     * Permite reclasificar la urgencia con motivo auditado (RF-05 / EARS 5.1, 5.2, 5.3).
     *
     * Desde RF-07.3 el método también soporta la reasignación de un aviso con técnico
     * responsable vigente (ASSIGNED, IN_PROGRESS, PENDING_PARTS): el profesional se
     * sustituye manteniendo un único asignado activo (EARS 5.2, Art. V.3) y el motivo
     * justificado viaja a la nota del historial inmutable (Art. III.3). En la
     * reasignación NO se retrocede el estado operativo ni se reescribe `assigned_at`:
     * el hito oficial de asignación se conserva para no falsear los tiempos de
     * respuesta ya auditados, y el instante del cambio queda fechado por la propia
     * fila de historial (Art. III.1).
     *
     * Desde RF-06.3 (`T-PAUSE-13`) la reasignación alcanza también al expediente
     * pausado por bloqueo de sede (`PENDING_INFO`): el nuevo responsable hereda el
     * contexto (`pending_info_reason_category`, `pending_info_reason_text`, `paused_at`
     * y los segundos acumulados viajan intactos, porque este método no toca ninguna
     * columna de pausa) y la fila de historial queda con origen y destino
     * `PENDING_INFO`, que es la huella estructural que `IncidentPauseService` lee para
     * saber que la avería cambió de manos durante la pausa (RF-02.1).
     */
    public function assign(
        int|Incident $incidentId,
        int $technicianId,
        ?int $coordinatorId = null,
        ?string $urgencyOverride = null,
        ?string $urgencyReason = null,
        ?string $reassignmentReason = null,
        ?AuditEvent $auditEvent = null,
        ?IncidentAssignmentSource $assignmentSource = null,
        ?IncidentUnassignmentReasonType $unassignmentReason = null,
        ?string $actorNameSnapshot = null
    ): Incident {
        $isOwnTransaction = !$this->pdo->inTransaction();
        if ($isOwnTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            // 0. Foto de entrada: la que trae el formulario del coordinador (o la
            //    lectura inmediatamente anterior). Se conserva como expectativa para
            //    detectar que otro actor cambió la avería mientras se enviaba (EARS
            //    03.4); la escritura se hará sobre la fila bloqueada, no sobre esta.
            $snapshot = $incidentId instanceof Incident ? $incidentId : $this->findById($incidentId);
            if ($snapshot === null) {
                throw new DomainException("No se encontró ninguna incidencia con ID {$incidentId}.");
            }
            $numericId = (int)$snapshot->getId();

            // 1. Validar transición legal (EARS 5.1, RF-07.3): REGISTERED/REOPENED admiten
            //    la asignación inicial y los estados con responsable vigente admiten el
            //    cambio de técnico sin retroceder el estado operativo.
            $assignmentStatuses = [IncidentStatus::REGISTERED, IncidentStatus::REOPENED];
            $reassignmentStatuses = [
                IncidentStatus::ASSIGNED,
                IncidentStatus::IN_PROGRESS,
                IncidentStatus::PENDING_PARTS,
                IncidentStatus::PENDING_INFO,
            ];
            $isReassignment = in_array($snapshot->getStatus(), $reassignmentStatuses, true);
            if (!$isReassignment && !in_array($snapshot->getStatus(), $assignmentStatuses, true)) {
                throw new InvalidTransitionException(
                    "Solo las incidencias activas (REGISTRADA, REABIERTA, ASIGNADA, EN CURSO, PENDIENTE DE REPUESTOS o PENDIENTE DE INFORMACIÓN) admiten asignación técnica. Estado actual: {$snapshot->getStatus()->value}.",
                    $snapshot->getStatus(),
                    IncidentStatus::ASSIGNED
                );
            }

            // 1.b Guardas internas de la reasignación (defensa en profundidad: la capa de
            //     presentación ya responde 422 antes de llegar aquí).
            $cleanReassignmentReason = $reassignmentReason !== null ? trim($reassignmentReason) : '';
            if ($isReassignment && $cleanReassignmentReason === '') {
                throw new DomainException('La reasignación técnica exige un motivo justificado.');
            }
            if ($isReassignment && $snapshot->getAssignedTechnicianId() === $technicianId) {
                throw new DomainException('El técnico indicado ya es el responsable activo de la incidencia.');
            }

            // 1.c Serialización de la escritura (EARS 03.4, R4): la foto con la que
            //     llegó el coordinador puede haber quedado obsoleta mientras el
            //     formulario estaba abierto. En PostgreSQL la propia sentencia de
            //     escritura toma el bloqueo de fila y revalida estado, titular y
            //     urgencia contra esa foto; si otro actor cambió el expediente, no
            //     actualiza nada y se traduce a 409 sin tocar la custodia. En el
            //     motor heredado se conserva la lectura bloqueada explícita.
            $incident = $snapshot;
            if (!$this->dialect->isPostgres()) {
                $incident = $this->findByIdForUpdate($numericId);
                if ($incident === null) {
                    throw new DomainException("No se encontró ninguna incidencia con ID {$numericId}.");
                }
                if (
                    $incident->getStatus() !== $snapshot->getStatus()
                    || $incident->getAssignedTechnicianId() !== $snapshot->getAssignedTechnicianId()
                ) {
                    throw new AssignmentStateChangedException(
                        expectedStatus: $snapshot->getStatus(),
                        expectedTechnicianId: $snapshot->getAssignedTechnicianId(),
                        currentStatus: $incident->getStatus(),
                        currentTechnicianId: $incident->getAssignedTechnicianId(),
                        currentTechnicianName: $incident->getTechnicianName()
                    );
                }
            }

            // 2. Resolver urgencia final (posible reclasificación coordinador, EARS 5.3)
            $finalUrgency = $incident->getUrgency()->value;
            $urgencyChanged = false;
            if ($urgencyOverride !== null && trim($urgencyOverride) !== '') {
                $newUrgency = strtoupper(trim($urgencyOverride));
                if ($newUrgency !== $incident->getUrgency()->value) {
                    $finalUrgency = $newUrgency;
                    $urgencyChanged = true;
                }
            }

            $recalculatedSlaTargetMinutes = null;
            $recalculatedSlaTargetAt = null;
            if ($urgencyChanged) {
                $machineTypeValue = $incident->getMachineType();
                if ($machineTypeValue === null || $machineTypeValue === '') {
                    throw new DomainException('No se pudo resolver la tipología de la máquina para recalcular el SLA.');
                }

                $recalculatedSlaTargetMinutes = SlaTargetCalculator::calculateTargetMinutes(
                    $incident->getSlaTierSnapshot(),
                    MachineType::fromString($machineTypeValue),
                    $incident->getCategory(),
                    UrgencyLevel::fromString($finalUrgency)
                );
                $createdAt = $incident->getCreatedAt();
                if ($createdAt === null) {
                    throw new DomainException('No se pudo recalcular el SLA de una incidencia sin fecha de apertura.');
                }
                $recalculatedSlaTargetAt = SlaTargetCalculator::computeEffectiveTargetAt(
                    new DateTimeImmutable($createdAt),
                    $recalculatedSlaTargetMinutes,
                    $incident->getTotalPendingInfoSeconds()
                )->format('Y-m-d\TH:i:sP');
            }

            // 3. Actualizar incidencia: técnico asociado y urgencia final. En la asignación
            //    inicial se fija además el estado ASSIGNED y la fecha oficial; en la
            //    reasignación se preservan estado y fecha para no reescribir hitos auditados.
            $setClause = $isReassignment
                ? "assigned_technician_id = :technician_id,\n                    urgency = :urgency"
                : "status = 'ASSIGNED',\n                    assigned_technician_id = :technician_id,\n                    assigned_at = CURRENT_TIMESTAMP,\n                    urgency = :urgency";
            $slaRecalculationSet = $recalculatedSlaTargetMinutes !== null
                ? ",\n                    sla_target_minutes = :sla_target_minutes,\n                    sla_target_at = :sla_target_at"
                : '';
            $setClause .= $slaRecalculationSet;
            $slaTargetNote = $recalculatedSlaTargetMinutes !== null
                ? " Objetivo SLA recalculado a {$recalculatedSlaTargetMinutes} min (vence {$recalculatedSlaTargetAt})."
                : '';

            // ── Cadena de custodia (Módulo 26) ─────────────────────────────────────
            // El cierre del tramo saliente y la apertura del entrante viajan en esta
            // misma transacción PDO. En PostgreSQL ambos forman parte del CTE atómico
            // que actualiza el expediente, de modo que la asignación paga un solo viaje
            // por la cadena de custodia (RNF-01). Sin ventana en la que la avería tenga
            // dos custodios activos o ninguno (Art. III.3, Art. V.3). Los snapshots los
            // congela la propia primitiva desde `users`: un renombrado posterior no
            // puede reescribir quién tenía la avería (D2).
            $custodyCloseReasonType = $isReassignment
                ? ($unassignmentReason ?? IncidentUnassignmentReasonType::REASSIGNED_BY_COORDINATOR)
                : IncidentUnassignmentReasonType::WARRANTY_REOPENED;
            $custodyCloseReason = $isReassignment
                ? $cleanReassignmentReason
                : 'Sellado defensivo de un tramo heredado sin cerrar antes de la asignación inicial.';
            $custodyCloseReason = trim($custodyCloseReason);
            if ($custodyCloseReason === '') {
                $custodyCloseReason = 'Cierre de custodia registrado por el sistema.';
            }
            $custodyCloseReason = mb_substr($custodyCloseReason, 0, 1000);

            if (!$this->dialect->isPostgres()) {
                $this->closeActiveCustodySegmentInTransaction(
                    $numericId,
                    $custodyCloseReasonType,
                    $coordinatorId,
                    $custodyCloseReason,
                    $actorNameSnapshot
                );
            }

            $resolvedAssignmentSource = $assignmentSource ?? ($isReassignment
                ? IncidentAssignmentSource::COORDINATOR_REASSIGN
                : IncidentAssignmentSource::COORDINATOR_ASSIGN);
            if (!$this->dialect->isPostgres()) {
                $this->openCustodySegmentInTransaction(
                    $numericId,
                    $technicianId,
                    $resolvedAssignmentSource,
                    $coordinatorId,
                    null,
                    $actorNameSnapshot
                );
            }
            // En PostgreSQL consolidamos el UPDATE de la incidencia, el evento de
            // incident_history y la cadena de custodia (cierre + apertura) en un único
            // round-trip atómico con CTE (T-HYBRID-27, RNF-01).
            if ($this->dialect->isPostgres()) {
                if ($isReassignment) {
                    $actionNote = 'Reasignación técnica: del técnico ID '
                        . ($incident->getAssignedTechnicianId() ?? 0)
                        . " al técnico ID {$technicianId}.";
                    if ($urgencyChanged) {
                        $actionNote .= " Reclasificación de urgencia de {$incident->getUrgency()->value} a {$finalUrgency}.";
                    }
                    $actionNote .= $slaTargetNote;
                    $actionNote .= ' Motivo: ' . $cleanReassignmentReason;
                } else {
                    $actionNote = "Incidencia asignada al técnico ID {$technicianId}.";
                    if ($urgencyChanged) {
                        $actionNote .= " Urgencia reclasificada de {$incident->getUrgency()->value} a {$finalUrgency}. Motivo: " . trim((string)$urgencyReason);
                    }
                    $actionNote .= $slaTargetNote;
                }

                $sql = "
                    WITH updated AS (
                        UPDATE incidents
                        SET {$setClause}
                        WHERE id = :id
                          AND deleted_at IS NULL
                          AND status = CAST(:expected_status AS incident_status)
                          AND assigned_technician_id IS NOT DISTINCT FROM CAST(:expected_technician_id AS bigint)
                          AND urgency = CAST(:expected_urgency AS urgency_level)
                        RETURNING *
                    ),
                    new_hist AS (
                        INSERT INTO incident_history (
                            incident_id,
                            user_id,
                            from_status,
                            to_status,
                            action_note
                        )
                        SELECT
                            id,
                            :user_id,
                            :from_status,
                            :to_status,
                            :action_note
                        FROM updated
                        RETURNING id
                    ),
                    new_audit AS (
                        INSERT INTO audit_log (
                            entity_type,
                            entity_id,
                            action,
                            user_id,
                            user_role,
                            user_name,
                            previous_state,
                            new_state,
                            metadata,
                            created_at
                        )
                        SELECT
                            CAST(:audit_entity_type AS audit_entity_type),
                            CAST(:audit_entity_id AS bigint),
                            CAST(:audit_action AS text),
                            CAST(:audit_user_id AS bigint),
                            CAST(:audit_user_role AS text),
                            CAST(:audit_user_name AS text),
                            CAST(:audit_previous_state AS jsonb),
                            CAST(:audit_new_state AS jsonb),
                            CAST(:audit_metadata AS jsonb),
                            CAST(:audit_created_at AS timestamptz)
                        WHERE CAST(:audit_action AS text) IS NOT NULL
                          AND EXISTS (SELECT 1 FROM updated)
                        RETURNING id
                    ),
                    closed_custody AS (
                        UPDATE incident_assignments
                        SET unassigned_at = GREATEST(assigned_at, CURRENT_TIMESTAMP),
                            unassigned_by = :close_by,
                            unassigned_by_name_snapshot = COALESCE(
                                CAST(:close_by_name AS text),
                                (SELECT NULLIF(btrim(name), '') FROM users WHERE id = :close_by_lookup),
                                'Coordinación / Sistema'
                            ),
                            unassignment_reason_type = CAST(:close_reason_type AS incident_unassignment_reason_type),
                            reassignment_reason = :close_reason
                        WHERE incident_id = :close_incident_id
                          AND unassigned_at IS NULL
                          AND EXISTS (SELECT 1 FROM updated)
                        RETURNING id
                    ),
                    -- El agregado fuerza la dependencia cierre -> apertura y devuelve
                    -- una fila incluso cuando no había un tramo previo que cerrar.
                    opened_custody AS (
                        INSERT INTO incident_assignments (
                            incident_id,
                            technician_id,
                            technician_name_snapshot,
                            technician_code_snapshot,
                            assignment_source,
                            assigned_by,
                            assigned_by_name_snapshot,
                            assigned_at
                        )
                        SELECT
                            :custody_incident_id,
                            u.id,
                            u.name,
                            COALESCE(NULLIF(btrim(u.operator_code), ''), 'SIN-CODIGO'),
                            CAST(:custody_source AS incident_assignment_source),
                            actor.id,
                            COALESCE(CAST(:custody_assigned_by_name AS text), NULLIF(btrim(actor.name), ''), 'Coordinación / Sistema'),
                            CURRENT_TIMESTAMP
                        FROM users u
                        LEFT JOIN users actor ON actor.id = CAST(:custody_assigned_by AS bigint)
                        CROSS JOIN (SELECT COUNT(*) AS closed_rows FROM closed_custody) AS custody_close
                        WHERE u.id = :custody_technician_id
                          AND EXISTS (SELECT 1 FROM updated)
                        RETURNING id
                    )
                    SELECT updated.*, (SELECT COUNT(*) FROM new_audit) AS audit_rows,
                           (SELECT COUNT(*) FROM opened_custody) AS custody_rows
                    FROM updated;
                ";

                $stmt = $this->pdo->prepare($sql);
                $stmt->bindValue(':technician_id', $technicianId, PDO::PARAM_INT);
                $stmt->bindValue(':urgency', $finalUrgency, PDO::PARAM_STR);
                if ($recalculatedSlaTargetMinutes !== null) {
                    $stmt->bindValue(':sla_target_minutes', $recalculatedSlaTargetMinutes, PDO::PARAM_INT);
                    $stmt->bindValue(':sla_target_at', $recalculatedSlaTargetAt, PDO::PARAM_STR);
                }
                $stmt->bindValue(':id', $numericId, PDO::PARAM_INT);
                $stmt->bindValue(':expected_status', $snapshot->getStatus()->value, PDO::PARAM_STR);
                $stmt->bindValue(
                    ':expected_technician_id',
                    $snapshot->getAssignedTechnicianId(),
                    $snapshot->getAssignedTechnicianId() !== null ? PDO::PARAM_INT : PDO::PARAM_NULL
                );
                $stmt->bindValue(':expected_urgency', $snapshot->getUrgency()->value, PDO::PARAM_STR);
                $stmt->bindValue(':user_id', $coordinatorId, $coordinatorId !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
                $stmt->bindValue(':from_status', $incident->getStatus()->value, PDO::PARAM_STR);
                $stmt->bindValue(':to_status', $isReassignment ? $incident->getStatus()->value : 'ASSIGNED', PDO::PARAM_STR);
                $stmt->bindValue(':action_note', $actionNote, PDO::PARAM_STR);

                // La auditoría viaja en la MISMA sentencia que la asignación: un
                // solo viaje para el cambio y su rastro inmutable, y sin ventana
                // en la que el cambio exista sin su evento (Art. III.3). Cuando
                // no se pide fusión, el parámetro nulo no inserta fila.
                $auditPreviousJson = $auditEvent?->getPreviousState() !== null
                    ? json_encode($auditEvent->getPreviousState(), JSON_UNESCAPED_UNICODE)
                    : null;
                $auditNewStateJson = $auditEvent !== null
                    ? json_encode($auditEvent->getNewState(), JSON_UNESCAPED_UNICODE)
                    : null;
                $auditMetadataJson = $auditEvent?->getMetadata() !== null
                    ? json_encode($auditEvent->getMetadata(), JSON_UNESCAPED_UNICODE)
                    : null;

                $stmt->bindValue(':audit_entity_type', $auditEvent?->getEntityType(), $auditEvent !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':audit_entity_id', $auditEvent?->getEntityId(), $auditEvent !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
                $stmt->bindValue(':audit_action', $auditEvent?->getAction(), $auditEvent !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':audit_user_id', $auditEvent?->getUserId(), $auditEvent?->getUserId() !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
                $stmt->bindValue(':audit_user_role', $auditEvent?->getUserRole(), $auditEvent !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':audit_user_name', $auditEvent?->getUserName(), $auditEvent !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':audit_previous_state', $auditPreviousJson, $auditPreviousJson !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':audit_new_state', $auditNewStateJson, $auditNewStateJson !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':audit_metadata', $auditMetadataJson, $auditMetadataJson !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
                $stmt->bindValue(':audit_created_at', $auditEvent?->getCreatedAt(), $auditEvent !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);

                $stmt->bindValue(':custody_incident_id', $numericId, PDO::PARAM_INT);
                $stmt->bindValue(':custody_technician_id', $technicianId, PDO::PARAM_INT);
                $stmt->bindValue(':custody_source', $resolvedAssignmentSource->value, PDO::PARAM_STR);
                $stmt->bindValue(':custody_assigned_by', $coordinatorId, $coordinatorId !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
                $stmt->bindValue(
                    ':custody_assigned_by_name',
                    $actorNameSnapshot,
                    $actorNameSnapshot !== null ? PDO::PARAM_STR : PDO::PARAM_NULL
                );
                $stmt->bindValue(':close_incident_id', $numericId, PDO::PARAM_INT);
                $stmt->bindValue(':close_by', $coordinatorId, $coordinatorId !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
                $stmt->bindValue(':close_by_lookup', $coordinatorId, $coordinatorId !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
                $stmt->bindValue(
                    ':close_by_name',
                    $actorNameSnapshot,
                    $actorNameSnapshot !== null ? PDO::PARAM_STR : PDO::PARAM_NULL
                );
                $stmt->bindValue(':close_reason_type', $custodyCloseReasonType->value, PDO::PARAM_STR);
                $stmt->bindValue(':close_reason', $custodyCloseReason, PDO::PARAM_STR);

                $stmt->execute();
                $row = $stmt->fetch(PDO::FETCH_ASSOC);

                if ($row === false) {
                    $current = $this->findById($numericId);
                    if ($current === null) {
                        throw new DomainException("No se encontró ninguna incidencia con ID {$numericId}.");
                    }

                    throw new AssignmentStateChangedException(
                        expectedStatus: $snapshot->getStatus(),
                        expectedTechnicianId: $snapshot->getAssignedTechnicianId(),
                        currentStatus: $current->getStatus(),
                        currentTechnicianId: $current->getAssignedTechnicianId(),
                        currentTechnicianName: $current->getTechnicianName()
                    );
                }
                if ((int)($row['custody_rows'] ?? 0) === 0) {
                    throw new DomainException(
                        "No se pudo abrir el tramo de custodia: el técnico {$technicianId} no existe en el directorio."
                    );
                }

                if ($urgencyChanged && $urgencyReason !== null && trim($urgencyReason) !== '') {
                    $this->insertHistory(
                        $numericId,
                        $coordinatorId,
                        'ASSIGNED',
                        'ASSIGNED',
                        "Reclasificación de urgencia a {$finalUrgency} registrada en auditoría. Justificación del coordinador: " . trim($urgencyReason)
                    );
                }

                if ($isOwnTransaction) {
                    $this->pdo->commit();
                }

                return new Incident(
                    id: $numericId,
                    ticketCode: $incident->getTicketCode(),
                    machineId: $incident->getMachineId(),
                    locationId: $incident->getLocationId(),
                    category: $incident->getCategory(),
                    description: $incident->getDescription(),
                    urgency: UrgencyLevel::fromString($finalUrgency),
                    status: $isReassignment ? $incident->getStatus() : IncidentStatus::ASSIGNED,
                    assignedTechnicianId: $technicianId,
                    reporterName: $incident->getReporterName(),
                    reporterPhone: $incident->getReporterPhone(),
                    retainedMoneyAmount: $incident->getRetainedMoneyAmount(),
                    photoPath: $incident->getPhotoPath(),
                    assignedAt: $isReassignment ? $incident->getAssignedAt() : (isset($row['assigned_at']) ? (string)$row['assigned_at'] : date('Y-m-d H:i:s')),
                    startedAt: $incident->getStartedAt(),
                    pendingPartsReason: $incident->getPendingPartsReason(),
                    resolutionDiagnosis: $incident->getResolutionDiagnosis(),
                    resolutionAction: $incident->getResolutionAction(),
                    resolvedAt: $incident->getResolvedAt(),
                    reopenReason: $incident->getReopenReason(),
                    reopenedAt: $incident->getReopenedAt(),
                    closedAt: $incident->getClosedAt(),
                    cancellationReason: $incident->getCancellationReason(),
                    cancelledAt: $incident->getCancelledAt(),
                    isActiveTicket: $incident->getIsActiveTicket(),
                    createdAt: $incident->getCreatedAt(),
                    updatedAt: isset($row['updated_at']) ? (string)$row['updated_at'] : date('Y-m-d H:i:s'),
                    deletedAt: $incident->getDeletedAt(),
                    machineCode: $incident->getMachineCode(),
                    machineModel: $incident->getMachineModel(),
                    machineType: $incident->getMachineType(),
                    locationName: $incident->getLocationName(),
                    locationSiteCode: $incident->getLocationSiteCode(),
                    technicianName: $incident->getTechnicianName(),
                    machineFloorWing: $incident->getMachineFloorWing(),
                    locationAddress: $incident->getLocationAddress(),
                    locationContactEmail: $incident->getLocationContactEmail(),
                    notificationContextHydrated: $incident->hasNotificationContext(),
                    technicianOperatorCode: $incident->getTechnicianOperatorCode(),
                    pendingInfoReasonCategory: $incident->getPendingInfoReasonCategory(),
                    pendingInfoReasonText: $incident->getPendingInfoReasonText(),
                    pausedAt: $incident->getPausedAt(),
                    totalPendingInfoSeconds: $incident->getTotalPendingInfoSeconds(),
                    slaTargetAt: $recalculatedSlaTargetAt ?? $incident->getSlaTargetAt(),
                    slaTierSnapshot: $incident->getSlaTierSnapshot(),
                    slaTargetMinutes: $recalculatedSlaTargetMinutes ?? $incident->getSlaTargetMinutes()
                );
            }

            $sql = "
                UPDATE incidents
                SET {$setClause}
                WHERE id = :id
                  AND deleted_at IS NULL
            ";

            $stmt = $this->pdo->prepare($sql);
            $stmt->bindValue(':technician_id', $technicianId, PDO::PARAM_INT);
            $stmt->bindValue(':urgency', $finalUrgency, PDO::PARAM_STR);
            if ($recalculatedSlaTargetMinutes !== null) {
                $stmt->bindValue(':sla_target_minutes', $recalculatedSlaTargetMinutes, PDO::PARAM_INT);
                $stmt->bindValue(':sla_target_at', $recalculatedSlaTargetAt, PDO::PARAM_STR);
            }
            $stmt->bindValue(':id', $numericId, PDO::PARAM_INT);
            $stmt->execute();

            // 4. Registrar el evento de asignación o reasignación en el historial inmutable.
            //    En la reasignación el motivo justificado se coloca al final de la nota, con
            //    el marcador canónico 'Motivo: ' que el servicio de detalle lee para exponer
            //    `technician.reassignment_reason` (RF-02, RF-04.1). Debe permanecer al final.
            if ($isReassignment) {
                $actionNote = 'Reasignación técnica: del técnico ID '
                    . ($incident->getAssignedTechnicianId() ?? 0)
                    . " al técnico ID {$technicianId}.";
                if ($urgencyChanged) {
                    $actionNote .= " Reclasificación de urgencia de {$incident->getUrgency()->value} a {$finalUrgency}.";
                }
                $actionNote .= $slaTargetNote;
                $actionNote .= ' Motivo: ' . $cleanReassignmentReason;
            } else {
                $actionNote = "Incidencia asignada al técnico ID {$technicianId}.";
                if ($urgencyChanged) {
                    $actionNote .= " Urgencia reclasificada de {$incident->getUrgency()->value} a {$finalUrgency}. Motivo: " . trim((string)$urgencyReason);
                }
                $actionNote .= $slaTargetNote;
            }
            $this->insertHistory(
                $numericId,
                $coordinatorId,
                $incident->getStatus()->value,
                $isReassignment ? $incident->getStatus()->value : 'ASSIGNED',
                $actionNote
            );

            // 5. Si se cambió la urgencia, registrar también un evento de auditoría de reclasificación
            if ($urgencyChanged && $urgencyReason !== null && trim($urgencyReason) !== '') {
                $this->insertHistory(
                    $numericId,
                    $coordinatorId,
                    'ASSIGNED',
                    'ASSIGNED',
                    "Reclasificación de urgencia a {$finalUrgency} registrada en auditoría. Justificación del coordinador: " . trim($urgencyReason)
                );
            }

            // El motor heredado no admite la fusión en una sola sentencia: el rastro
            // se escribe antes del commit para que la unidad siga siendo atómica.
            if (!$this->dialect->isPostgres() && $auditEvent !== null) {
                (new PdoAuditLogRepository($this->pdo))->log($auditEvent);
            }

            if ($isOwnTransaction) {
                $this->pdo->commit();
            }

            if ($this->dialect->isPostgres()) {
                return new Incident(
                    id: (int)$incident->getId(),
                    ticketCode: $incident->getTicketCode(),
                    machineId: $incident->getMachineId(),
                    locationId: $incident->getLocationId(),
                    category: $incident->getCategory(),
                    description: $incident->getDescription(),
                    urgency: UrgencyLevel::fromString($finalUrgency),
                    status: $isReassignment ? $incident->getStatus() : IncidentStatus::ASSIGNED,
                    assignedTechnicianId: $technicianId,
                    reporterName: $incident->getReporterName(),
                    reporterPhone: $incident->getReporterPhone(),
                    retainedMoneyAmount: $incident->getRetainedMoneyAmount(),
                    photoPath: $incident->getPhotoPath(),
                    assignedAt: $isReassignment ? $incident->getAssignedAt() : date('Y-m-d H:i:s'),
                    startedAt: $incident->getStartedAt(),
                    pendingPartsReason: $incident->getPendingPartsReason(),
                    resolutionDiagnosis: $incident->getResolutionDiagnosis(),
                    resolutionAction: $incident->getResolutionAction(),
                    resolvedAt: $incident->getResolvedAt(),
                    reopenReason: $incident->getReopenReason(),
                    reopenedAt: $incident->getReopenedAt(),
                    closedAt: $incident->getClosedAt(),
                    cancellationReason: $incident->getCancellationReason(),
                    cancelledAt: $incident->getCancelledAt(),
                    isActiveTicket: $incident->getIsActiveTicket(),
                    createdAt: $incident->getCreatedAt(),
                    updatedAt: date('Y-m-d H:i:s'),
                    deletedAt: $incident->getDeletedAt(),
                    machineCode: $incident->getMachineCode(),
                    machineModel: $incident->getMachineModel(),
                    machineType: $incident->getMachineType(),
                    locationName: $incident->getLocationName(),
                    locationSiteCode: $incident->getLocationSiteCode(),
                    technicianName: $incident->getTechnicianName(),
                    machineFloorWing: $incident->getMachineFloorWing(),
                    locationAddress: $incident->getLocationAddress(),
                    locationContactEmail: $incident->getLocationContactEmail(),
                    notificationContextHydrated: $incident->hasNotificationContext(),
                    technicianOperatorCode: $incident->getTechnicianOperatorCode(),
                    pendingInfoReasonCategory: $incident->getPendingInfoReasonCategory(),
                    pendingInfoReasonText: $incident->getPendingInfoReasonText(),
                    pausedAt: $incident->getPausedAt(),
                    totalPendingInfoSeconds: $incident->getTotalPendingInfoSeconds(),
                    slaTargetAt: $recalculatedSlaTargetAt ?? $incident->getSlaTargetAt(),
                    slaTierSnapshot: $incident->getSlaTierSnapshot(),
                    slaTargetMinutes: $recalculatedSlaTargetMinutes ?? $incident->getSlaTargetMinutes()
                );
            }

            $assigned = $this->findById($numericId);
            if ($assigned === null) {
                throw new DomainException("Error al recuperar la incidencia asignada.");
            }

            return $assigned;
        } catch (Throwable $e) {
            if ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Asigna o reasigna y escribe el rastro de auditoría en la misma sentencia.
     *
     * Implementa el puerto estrecho que usa la puerta de asignación para no pagar
     * dos viajes por un cambio y su evento (RNF-01, Art. III.3).
     */
    public function assignWithAudit(
        int|Incident $incidentId,
        int $technicianId,
        ?int $coordinatorId,
        ?string $urgencyOverride,
        ?string $urgencyReason,
        ?string $reassignmentReason,
        AuditEvent $auditEvent,
        ?IncidentAssignmentSource $assignmentSource = null,
        ?IncidentUnassignmentReasonType $unassignmentReason = null,
        ?string $actorNameSnapshot = null
    ): Incident {
        return $this->assign(
            $incidentId,
            $technicianId,
            $coordinatorId,
            $urgencyOverride,
            $urgencyReason,
            $reassignmentReason,
            $auditEvent,
            $assignmentSource,
            $unassignmentReason,
            $actorNameSnapshot
        );
    }

    /**
     * Reabre una incidencia en garantía: transiciona a REABIERTA, desasigna al técnico,
     * reinicia el reloj de 48h e inserta el evento de auditoría (RF-09 / EARS 9.1, 9.2, 9.3).
     */
    public function reopen(int $incidentId, string $reasonText): Incident
    {
        return $this->reopenWithLifecycleNotifications($incidentId, $reasonText);
    }

    /**
     * Variante transaccional de la reapertura que ejecuta los ganchos de
     * notificación ANTES del commit (ver `IncidentReopenNotificationInterface`).
     */
    public function reopenWithLifecycleNotifications(
        int $incidentId,
        string $reasonText,
        ?callable $onReopened = null,
        ?callable $onChronic = null
    ): Incident
    {
        $isOwnTransaction = !$this->pdo->inTransaction();
        if ($isOwnTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            $incident = $this->findById($incidentId);
            if ($incident === null) {
                throw new DomainException("No se encontró ninguna incidencia con ID {$incidentId}.");
            }

            // 1. Validar que la incidencia esté en estado RESOLVED
            if ($incident->getStatus() !== IncidentStatus::RESOLVED) {
                throw new InvalidTransitionException(
                    "Solo se pueden reabrir incidencias en estado RESUELTA. El estado actual es {$incident->getStatus()->value}.",
                    $incident->getStatus(),
                    IncidentStatus::REOPENED
                );
            }

            // 2. Validar ventana de garantía de 48 horas (EARS 9.2)
            if (!$incident->isInWarranty(48)) {
                throw new WarrantyExpiredException(
                    'REOPEN_WINDOW_EXPIRED',
                    'Han transcurrido más de 48 horas desde la resolución de la incidencia. La ventana de garantía ha expirado; debe registrar un nuevo ticket de avería.'
                );
            }

            // 3. Validar límite de 2 reaperturas sucesivas (EARS 9.3)
            $reopenCount = $this->countReopenEvents($incidentId);
            if ($reopenCount >= 2) {
                $this->markAsChronic($incidentId);
                if ($onChronic !== null) {
                    // RF-05.7: la alerta de Avería Crónica se encola ANTES del commit
                    // para que su fila comparta destino con la marca del expediente.
                    $onChronic($incident);
                }
                if ($isOwnTransaction && $this->pdo->inTransaction()) {
                    $this->pdo->commit();
                }
                throw new ChronicIncidentException(
                    'CHRONIC_INCIDENT_LIMIT',
                    'Esta máquina ha presentado múltiples reincidencias consecutivas y el expediente ha sido catalogado como \'Avería Crónica\'. La reapertura automática desde el portal está bloqueada. Por favor, contacte directamente con el centro de coordinación técnica para una auditoría presencial.',
                    $incident->getTicketCode(),
                    $reopenCount
                );
            }

            // Custodia (Módulo 26): la reapertura desasigna al técnico, así que un tramo
            // heredado que siguiera abierto se sella antes de soltar la titularidad; de
            // lo contrario quedaría un custodio activo sobre una avería sin técnico
            // (Art. V.3, QA 4).
            $this->closeActiveCustodySegmentInTransaction(
                $incidentId,
                IncidentUnassignmentReasonType::WARRANTY_REOPENED,
                null,
                'Sellado defensivo del tramo heredado al reabrir la avería desde el portal de sede.'
            );
            $reopenedAt = new DateTimeImmutable('now');
            $promoteToSat = \VendGuard\Core\Service\RestockerSatSynergyValidator::isReopenPromotionRequired(
                $incident->getDispatchLevel()->value,
                $incident->getResolvedAt(),
                $reopenedAt
            );
            $resolvedAt = $incident->getResolvedAt();
            $closedSeconds = 0;
            if ($resolvedAt !== null) {
                $resolvedTimestamp = strtotime($resolvedAt);
                if ($resolvedTimestamp !== false) {
                    $closedSeconds = max(0, $reopenedAt->getTimestamp() - $resolvedTimestamp);
                }
            }
            $newTotalPendingInfoSeconds = $incident->getTotalPendingInfoSeconds() + $closedSeconds;
            $newSlaTargetAt = $incident->getSlaTargetAt();
            if ($newSlaTargetAt !== null) {
                $newSlaTargetAt = (new DateTimeImmutable($newSlaTargetAt))
                    ->modify("+{$closedSeconds} seconds")
                    ->format('Y-m-d\TH:i:sP');
            } elseif ($incident->getCreatedAt() !== null) {
                $newSlaTargetAt = SlaTargetCalculator::computeEffectiveTargetAt(
                    new DateTimeImmutable($incident->getCreatedAt()),
                    $incident->getSlaTargetMinutes(),
                    $newTotalPendingInfoSeconds
                )->format('Y-m-d\TH:i:sP');
            }

            // 4. Actualizar registro: status = REOPENED, desasignar técnico, reiniciar reloj 48h (resolved_at = NULL)
            $sql = "
                UPDATE incidents
                SET status = 'REOPENED',
                    dispatch_level = CASE WHEN :promote_to_sat::boolean
                        THEN 'L2_SAT'::incident_dispatch_level
                        ELSE dispatch_level END,
                    assigned_technician_id = NULL,
                    assigned_at = NULL,
                    reopened_at = :reopened_at,
                    reopen_reason = :reopen_reason,
                    resolved_at = NULL,
                    total_pending_info_seconds = :total_pending_info_seconds,
                    sla_target_at = :sla_target_at,
                    cycle_started_at = CURRENT_TIMESTAMP,
                    cold_alert_sent_at = NULL,
                    sla_2h_alert_sent_at = NULL,
                    sla_3h_alert_sent_at = NULL
                WHERE id = :id
                  AND deleted_at IS NULL
            ";

            $stmt = $this->pdo->prepare($sql);
            $stmt->bindValue(':id', $incidentId, PDO::PARAM_INT);
            $stmt->bindValue(':promote_to_sat', $promoteToSat ? 'true' : 'false', PDO::PARAM_STR);
            $stmt->bindValue(':reopen_reason', trim($reasonText), PDO::PARAM_STR);
            $stmt->bindValue(':reopened_at', $reopenedAt->format('Y-m-d H:i:sP'), PDO::PARAM_STR);
            $stmt->bindValue(':total_pending_info_seconds', $newTotalPendingInfoSeconds, PDO::PARAM_INT);
            $stmt->bindValue(
                ':sla_target_at',
                $newSlaTargetAt,
                $newSlaTargetAt !== null ? PDO::PARAM_STR : PDO::PARAM_NULL
            );
            $stmt->execute();

            // 5. Insertar evento en incident_history
            $eventNumber = $reopenCount + 1;
            $this->insertHistory(
                $incidentId,
                null,
                'RESOLVED',
                'REOPENED',
                "Reapertura solicitada por la sede ({$eventNumber}ª reincidencia). Motivo: " . trim($reasonText)
                . ($promoteToSat ? ' Reapertura en garantía (< 48 h) promovida automáticamente de Nivel 1 (Reponedor) a Nivel 2 (SAT Técnico).' : '')
            );

            $reopened = $this->findById($incidentId);
            if ($reopened === null) {
                throw new DomainException("Error al recuperar la incidencia reabierta.");
            }

            if ($onReopened !== null) {
                // RF-05.7 / RF-03.1: reapertura y alertas comparten transacción.
                $onReopened($reopened);
            }

            if ($isOwnTransaction) {
                $this->pdo->commit();
            }

            return $reopened;
        } catch (Throwable $e) {
            if ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Descarta o anula lógicamente una incidencia activa (RF-06 / EARS 6.1, 6.2, 6.3 / RNF-03).
     * Transiciona el estado a CANCELLED, fija cancelled_at y cancellation_reason,
     * registra la auditoría inmutable en incident_history y preserva la fila en la BD.
     */
    public function cancel(int $incidentId, string $cancellationReason, ?int $coordinatorId = null): Incident
    {
        $isOwnTransaction = !$this->pdo->inTransaction();
        if ($isOwnTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            $incident = $this->findById($incidentId);
            if ($incident === null) {
                throw new DomainException("No se encontró ninguna incidencia con ID {$incidentId}.");
            }

            // 1. Validar que el motivo explicativo no esté vacío (EARS 6.1, 6.3)
            $trimmedReason = trim($cancellationReason);
            if ($trimmedReason === '') {
                throw new DomainException("El motivo de cancelación es obligatorio.");
            }

            // 2. Validar transición legal a CANCELLED
            if (!$incident->getStatus()->canTransitionTo(IncidentStatus::CANCELLED)) {
                throw new InvalidTransitionException(
                    "No se puede cancelar una incidencia en estado {$incident->getStatus()->value}.",
                    $incident->getStatus(),
                    IncidentStatus::CANCELLED
                );
            }

            // 3. Actualizar la incidencia a CANCELLED preservando la fila en base de datos (EARS 6.2, RNF-03, Artículo III)
            $sql = "
                UPDATE incidents
                SET status = 'CANCELLED',
                    cancellation_reason = :reason,
                    cancelled_at = CURRENT_TIMESTAMP
                WHERE id = :id
                  AND deleted_at IS NULL
            ";

            $stmt = $this->pdo->prepare($sql);
            $stmt->bindValue(':reason', $trimmedReason, PDO::PARAM_STR);
            $stmt->bindValue(':id', $incidentId, PDO::PARAM_INT);
            $stmt->execute();

            // Custodia (Módulo 26): descartar un aviso cierra su tramo activo con la
            // causa CANCELLED y el motivo del coordinador, sin borrar la tenencia del
            // histórico (Art. III.1, QA 3).
            $this->closeActiveCustodySegmentInTransaction(
                $incidentId,
                IncidentUnassignmentReasonType::CANCELLED,
                $coordinatorId,
                $trimmedReason
            );
            // 4. Registrar evento de auditoría inmutable en incident_history
            $this->insertHistory(
                $incidentId,
                $coordinatorId,
                $incident->getStatus()->value,
                'CANCELLED',
                "Aviso descartado/cancelado. Motivo: " . $trimmedReason
            );

            if ($isOwnTransaction) {
                $this->pdo->commit();
            }

            $cancelled = $this->findById($incidentId);
            if ($cancelled === null) {
                throw new DomainException("Error al recuperar la incidencia cancelada.");
            }

            return $cancelled;
        } catch (Throwable $e) {
            if ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Inicia o reanuda la intervención técnica en campo (RF-07 / EARS 7.1, 7.3).
     * Transiciona a IN_PROGRESS, registra started_at si es la primera vez y anota en auditoría.
     */
    public function startIntervention(int $incidentId, int $technicianId, ?DateTimeImmutable $startedAt = null): Incident
    {
        $isOwnTransaction = !$this->pdo->inTransaction();
        if ($isOwnTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            $incident = $this->findById($incidentId);
            if ($incident === null) {
                throw new DomainException("No se encontró ninguna incidencia con ID {$incidentId}.");
            }

            // 1. Validar que la incidencia esté asignada al técnico que interviene
            if ($incident->getAssignedTechnicianId() !== $technicianId) {
                throw new DomainException("La incidencia no está asignada al técnico indicado.");
            }

            // 2. Validar transición legal a IN_PROGRESS
            if (!$incident->getStatus()->canTransitionTo(IncidentStatus::IN_PROGRESS)) {
                throw new InvalidTransitionException(
                    "No se puede iniciar la intervención en una incidencia en estado {$incident->getStatus()->value}.",
                    $incident->getStatus(),
                    IncidentStatus::IN_PROGRESS
                );
            }

            // 3. Actualizar estado a IN_PROGRESS y fijar started_at (conservando si ya existía).
            //    Cuando la operación viene de la cola sin conexión, el inicio se persiste con su
            //    instante efectivo: es el ancla que el cierre encadenado usa para preservar Δt
            //    (RF-04.3, QA 4). La llamada online conserva CURRENT_TIMESTAMP.
            $hasEffectiveStart = $startedAt !== null;
            $startedAtSql = $hasEffectiveStart ? ':started_at' : 'CURRENT_TIMESTAMP';
            $sql = "
                UPDATE incidents
                SET status = 'IN_PROGRESS',
                    started_at = COALESCE(started_at, {$startedAtSql})
                WHERE id = :id
                  AND deleted_at IS NULL
            ";

            $stmt = $this->pdo->prepare($sql);
            $stmt->bindValue(':id', $incidentId, PDO::PARAM_INT);
            if ($hasEffectiveStart) {
                $stmt->bindValue(':started_at', $startedAt->format('Y-m-d H:i:sP'), PDO::PARAM_STR);
            }
            $stmt->execute();

            // 4. Registrar en historial inmutable
            $note = ($incident->getStatus() === IncidentStatus::PENDING_PARTS)
                ? 'Reanudación de trabajos técnicos in situ tras recepción de repuestos.'
                : 'Inicio de intervención presencial del técnico de campo.';

            $this->insertHistory(
                $incidentId,
                $technicianId,
                $incident->getStatus()->value,
                'IN_PROGRESS',
                $note
            );

            if ($isOwnTransaction) {
                $this->pdo->commit();
            }

            $started = $this->findById($incidentId);
            if ($started === null) {
                throw new DomainException("Error al recuperar la incidencia iniciada.");
            }

            return $started;
        } catch (Throwable $e) {
            if ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Pausa temporalmente la intervención técnica por falta de repuestos (RF-07 / EARS 7.2).
     * Transiciona a PENDING_PARTS, exige descripción de la pieza requerida y anota en auditoría.
     */
    public function pauseIntervention(int $incidentId, int $technicianId, string $pendingPartsReason): Incident
    {
        $isOwnTransaction = !$this->pdo->inTransaction();
        if ($isOwnTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            $incident = $this->findById($incidentId);
            if ($incident === null) {
                throw new DomainException("No se encontró ninguna incidencia con ID {$incidentId}.");
            }

            // 1. Validar que la incidencia esté asignada al técnico que pausa
            if ($incident->getAssignedTechnicianId() !== $technicianId) {
                throw new DomainException("La incidencia no está asignada al técnico indicado.");
            }

            // 2. Validar que el motivo de recambio no esté vacío (EARS 7.2)
            $trimmedReason = trim($pendingPartsReason);
            if ($trimmedReason === '') {
                throw new DomainException("La descripción de la pieza o repuesto requerido es obligatoria.");
            }

            // 3. Validar transición legal a PENDING_PARTS
            if (!$incident->getStatus()->canTransitionTo(IncidentStatus::PENDING_PARTS)) {
                throw new InvalidTransitionException(
                    "No se puede pausar una incidencia en estado {$incident->getStatus()->value}.",
                    $incident->getStatus(),
                    IncidentStatus::PENDING_PARTS
                );
            }

            // 4. Actualizar estado a PENDING_PARTS y registrar motivo
            $sql = "
                UPDATE incidents
                SET status = 'PENDING_PARTS',
                    pending_parts_reason = :reason
                WHERE id = :id
                  AND deleted_at IS NULL
            ";

            $stmt = $this->pdo->prepare($sql);
            $stmt->bindValue(':reason', $trimmedReason, PDO::PARAM_STR);
            $stmt->bindValue(':id', $incidentId, PDO::PARAM_INT);
            $stmt->execute();

            // 5. Registrar en historial inmutable
            $this->insertHistory(
                $incidentId,
                $technicianId,
                $incident->getStatus()->value,
                'PENDING_PARTS',
                'Intervención pausada por falta de repuestos. Solicitud de pieza: ' . $trimmedReason
            );

            if ($isOwnTransaction) {
                $this->pdo->commit();
            }

            $paused = $this->findById($incidentId);
            if ($paused === null) {
                throw new DomainException("Error al recuperar la incidencia pausada.");
            }

            return $paused;
        } catch (Throwable $e) {
            if ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Resuelve técnicamente una incidencia activa (RF-08 / EARS 8.1, 8.2, 8.3).
     * Exige diagnóstico y acción técnica de al menos 20 caracteres descriptivos cada uno.
     * Transiciona el estado a RESOLVED, registra resolved_at e inserta el evento de auditoría.
     */
    public function resolve(
        int $incidentId,
        int $technicianId,
        string $diagnosis,
        string $action,
        ?DateTimeImmutable $resolvedAt = null
    ): Incident
    {
        $isOwnTransaction = !$this->pdo->inTransaction();
        if ($isOwnTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            $incident = $this->findById($incidentId);
            if ($incident === null) {
                throw new DomainException("No se encontró ninguna incidencia con ID {$incidentId}.");
            }

            // 1. Validar que la incidencia esté asignada al técnico que resuelve
            if ($incident->getAssignedTechnicianId() !== $technicianId) {
                throw new DomainException("La incidencia no está asignada al técnico indicado.");
            }

            // 2. Validar que el estado actual permita transicionar a RESOLVED
            if (!$incident->getStatus()->canTransitionTo(IncidentStatus::RESOLVED)) {
                throw new InvalidTransitionException(
                    "No se puede resolver una incidencia en estado {$incident->getStatus()->value}. Debe encontrarse en estado EN_CURSO (IN_PROGRESS).",
                    $incident->getStatus(),
                    IncidentStatus::RESOLVED
                );
            }

            // 3. Validación estricta de textos (mín. 20 caracteres en cada uno, EARS 8.1, 8.2)
            \VendGuard\Core\Service\ResolutionValidator::validate($diagnosis, $action);

            // 4. Actualizar estado a RESOLVED, registrar informe técnico y fijar resolved_at
            $sql = "
                UPDATE incidents
                SET status = 'RESOLVED',
                    resolution_diagnosis = :diagnosis,
                    resolution_action = :action,
                    resolved_at = COALESCE(CAST(:resolved_at AS timestamptz), CURRENT_TIMESTAMP)
                WHERE id = :id
                  AND deleted_at IS NULL
            ";

            $stmt = $this->pdo->prepare($sql);
            $stmt->bindValue(':diagnosis', trim($diagnosis), PDO::PARAM_STR);
            $stmt->bindValue(':action', trim($action), PDO::PARAM_STR);
            $stmt->bindValue(
                ':resolved_at',
                $resolvedAt?->format('Y-m-d H:i:sP'),
                $resolvedAt !== null ? PDO::PARAM_STR : PDO::PARAM_NULL
            );
            $stmt->bindValue(':id', $incidentId, PDO::PARAM_INT);
            $stmt->execute();

            // Custodia (Módulo 26): la resolución cierra el tramo activo en la misma
            // transacción, con el diagnóstico como explicación y el suelo temporal que
            // impide una duración negativa ante relojes de cliente desajustados (QA 3,
            // QA 4). Si no había tramo abierto (expediente legado), no escribe nada.
            $this->closeActiveCustodySegmentInTransaction(
                $incidentId,
                IncidentUnassignmentReasonType::RESOLVED,
                $technicianId,
                trim($diagnosis),
                null,
                $resolvedAt
            );
            // 5. Registrar evento de resolución en el historial inmutable
            $this->insertHistory(
                $incidentId,
                $technicianId,
                $incident->getStatus()->value,
                'RESOLVED',
                "Avería resuelta con éxito por el técnico de campo. Diagnóstico: " . trim($diagnosis) . " | Solución: " . trim($action)
            );

            if ($isOwnTransaction) {
                $this->pdo->commit();
            }

            $resolved = $this->findById($incidentId);
            if ($resolved === null) {
                throw new DomainException("Error al recuperar la incidencia resuelta.");
            }

            return $resolved;
        } catch (Throwable $e) {
            if ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Cierra automáticamente todas las incidencias en estado RESOLVED cuya ventana
     * de garantía de 48 horas haya vencido sin reapertura (RF-10 / EARS 10.1, 10.2).
     * Transiciona el estado a CLOSED, fija closed_at e inserta eventos de auditoría inmutable.
     *
     * @param int $hours
     * @return list<Incident>
     */
    public function recordPauseEvent(
        int $incidentId,
        int $userId,
        IncidentStatus $fromStatus,
        IncidentPauseReasonCategory $category,
        string $reasonText,
        DateTimeImmutable $pausedAt
    ): void {
        if ($incidentId < 1) {
            throw new InvalidArgumentException('El evento de pausa exige una incidencia persistida (id positivo).');
        }

        $normalizedReason = trim($reasonText);
        if ($normalizedReason === '') {
            throw new InvalidArgumentException('El evento de pausa exige la justificación declarada.');
        }

        $actionNote = 'Pausa de SLA (Pendiente de Información).'
            . self::PAUSE_NOTE_CAUSE_MARKER . $category->label() . ' [' . $category->value . '].'
            . self::PAUSE_NOTE_REASON_MARKER . $normalizedReason;

        $this->insertDatedHistoryEvent(
            $incidentId,
            $userId,
            $fromStatus->value,
            IncidentStatus::PENDING_INFO->value,
            $actionNote,
            $pausedAt
        );
    }

    public function recordResumeEvent(
        int $incidentId,
        ?int $userId,
        IncidentStatus $targetStatus,
        int $pauseDurationSeconds,
        ?string $note,
        DateTimeImmutable $resumedAt
    ): void {
        if ($incidentId < 1) {
            throw new InvalidArgumentException('El evento de reanudación exige una incidencia persistida (id positivo).');
        }

        if ($pauseDurationSeconds < 0) {
            throw new InvalidArgumentException('La duración del intervalo de pausa no puede ser negativa.');
        }

        $actionNote = 'Reanudación desde "Pendiente de Información" a '
            . $targetStatus->label() . ' [' . $targetStatus->value . '].'
            . self::RESUME_NOTE_DURATION_MARKER . $pauseDurationSeconds . ' s.';

        $normalizedNote = $note !== null ? trim($note) : '';
        if ($normalizedNote !== '') {
            $actionNote .= self::RESUME_NOTE_NOTE_MARKER . $normalizedNote;
        }

        $this->insertDatedHistoryEvent(
            $incidentId,
            $userId,
            IncidentStatus::PENDING_INFO->value,
            $targetStatus->value,
            $actionNote,
            $resumedAt
        );
    }

    /**
     * Recupera las incidencias pausadas cuyo intervalo vivo supera el umbral en horas
     * naturales, de espera más larga a más corta (RF-04.2).
     *
     * @return list<array<string, mixed>>
     */
    public function getPendingInfoIncidentsOlderThanHours(int $hours): array
    {
        if ($hours < 1) {
            throw new InvalidArgumentException('El umbral de inactividad debe ser de al menos 1 hora.');
        }

        $sql = "
            SELECT
                i.id,
                i.ticket_code,
                i.status,
                i.urgency,
                i.location_id,
                i.machine_id,
                i.assigned_technician_id,
                i.paused_at,
                i.total_pending_info_seconds,
                i.pending_info_reason_category,
                i.pending_info_reason_text,
                m.code AS machine_code,
                m.machine_type,
                l.name AS location_name
            FROM incidents i
            INNER JOIN machines m ON m.id = i.machine_id
            LEFT JOIN locations l ON l.id = i.location_id
            WHERE i.status = :pending_status
              AND i.deleted_at IS NULL
              AND i.paused_at IS NOT NULL
              AND i.paused_at <= {$this->dialect->subtractInterval('NOW()', ':hours', 'HOUR')}
            ORDER BY i.paused_at ASC, i.id ASC
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':pending_status', IncidentStatus::PENDING_INFO->value, PDO::PARAM_STR);
        $stmt->bindValue(':hours', $hours, PDO::PARAM_INT);
        $stmt->execute();

        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        return array_map(static function (array $row): array {
            $categoryValue = $row['pending_info_reason_category'] !== null
                ? (string)$row['pending_info_reason_category']
                : null;
            $category = $categoryValue !== null ? IncidentPauseReasonCategory::tryFrom($categoryValue) : null;

            return [
                'id' => (int)$row['id'],
                'ticket_code' => (string)$row['ticket_code'],
                'status' => (string)$row['status'],
                'urgency' => (string)$row['urgency'],
                'location_id' => (int)$row['location_id'],
                'location_name' => $row['location_name'] !== null ? (string)$row['location_name'] : null,
                'machine_id' => (int)$row['machine_id'],
                'machine_code' => (string)$row['machine_code'],
                'machine_type' => (string)$row['machine_type'],
                'assigned_technician_id' => $row['assigned_technician_id'] !== null ? (int)$row['assigned_technician_id'] : null,
                'paused_at' => (string)$row['paused_at'],
                'total_pending_info_seconds' => (int)$row['total_pending_info_seconds'],
                'pending_info_reason_category' => $categoryValue,
                'pending_info_reason_category_label' => $category?->label(),
                'pending_info_reason_text' => $row['pending_info_reason_text'] !== null
                    ? (string)$row['pending_info_reason_text']
                    : null,
            ];
        }, $rows);
    }

    /**
     * Inserta un evento de auditoría con marca temporal explícita (RNF-01).
     *
     * `insertHistory()` sella `created_at = CURRENT_TIMESTAMP` porque documenta el
     * instante de la transición en curso; los eventos de pausa y reanudación, en cambio,
     * reciben el instante exacto que el dominio calculó, de modo que el intervalo
     * auditado y el acumulador descontable miden lo mismo al segundo. Escritura de solo
     * adición: nunca actualiza ni borra filas previas (Art. III).
     */
    private function insertDatedHistoryEvent(
        int $incidentId,
        ?int $userId,
        ?string $fromStatus,
        string $toStatus,
        string $actionNote,
        DateTimeImmutable $occurredAt
    ): int {
        $sql = "
            INSERT INTO incident_history (
                incident_id,
                user_id,
                from_status,
                to_status,
                action_note,
                created_at
            ) VALUES (
                :incident_id,
                :user_id,
                :from_status,
                :to_status,
                :action_note,
                :created_at
            )
        ";

        $stmt = $this->pdo->prepare($sql);
        $stmt->bindValue(':incident_id', $incidentId, PDO::PARAM_INT);
        $stmt->bindValue(':user_id', $userId, $userId !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
        $stmt->bindValue(':from_status', $fromStatus, $fromStatus !== null ? PDO::PARAM_STR : PDO::PARAM_NULL);
        $stmt->bindValue(':to_status', $toStatus, PDO::PARAM_STR);
        $stmt->bindValue(':action_note', $actionNote, PDO::PARAM_STR);
        // La marca del hito del historial viaja **anclada** (con el desfase de la zona en que ocurrió):
        // `incident_history.created_at` lleva zona horaria y el motor interpreta en la suya una pared
        // sin zona, de modo que el intervalo de pausa quedaba datado el huso entero por delante del
        // instante que el servicio declaró (Contrato del Reloj Operativo, §1).
        $stmt->bindValue(':created_at', $occurredAt->format('Y-m-d\TH:i:sP'), PDO::PARAM_STR);
        $stmt->execute();

        return (int)$this->pdo->lastInsertId();
    }

    public function autoCloseResolvedIncidents(int $hours = 48): array
    {
        // 1. Buscar todas las incidencias en estado RESOLVED con más de 48h desde resolved_at
        $sqlSelect = "
            SELECT id FROM incidents
            WHERE status = 'RESOLVED'
              AND resolved_at IS NOT NULL
              AND resolved_at <= {$this->dialect->subtractInterval('NOW()', ':hours', 'HOUR')}
              AND deleted_at IS NULL
            ORDER BY resolved_at ASC
        ";

        $stmt = $this->pdo->prepare($sqlSelect);
        $stmt->bindValue(':hours', $hours, PDO::PARAM_INT);
        $stmt->execute();
        $idsToClose = $stmt->fetchAll(PDO::FETCH_COLUMN);

        if (empty($idsToClose)) {
            return [];
        }

        $closedIncidents = [];

        foreach ($idsToClose as $incidentId) {
            $id = (int)$incidentId;
            $isOwnTx = !$this->pdo->inTransaction();
            if ($isOwnTx) {
                $this->pdo->beginTransaction();
            }

            try {
                // Actualizar a CLOSED
                $sqlUpdate = "
                    UPDATE incidents
                    SET status = 'CLOSED',
                        closed_at = CURRENT_TIMESTAMP
                    WHERE id = :id
                      AND status = 'RESOLVED'
                      AND deleted_at IS NULL
                ";
                $updateStmt = $this->pdo->prepare($sqlUpdate);
                $updateStmt->bindValue(':id', $id, PDO::PARAM_INT);
                $updateStmt->execute();

                // Custodia (Módulo 26): el cierre automático a las 48 h sella cualquier
                // tramo que siguiera abierto por un camino legado. Normalmente ya cerró
                // en la resolución y esta llamada no escribe nada (QA 4).
                $this->closeActiveCustodySegmentInTransaction(
                    $id,
                    IncidentUnassignmentReasonType::RESOLVED,
                    null,
                    'Cierre automático tras vencer la ventana de garantía de 48 h sin reapertura.'
                );
                // Registrar en historial inmutable
                $this->insertHistory(
                    $id,
                    null, // Automatismo del sistema (cron batch)
                    'RESOLVED',
                    'CLOSED',
                    "Cierre automático y archivado definitivo tras vencer la ventana de garantía de {$hours}h sin réplica."
                );

                if ($isOwnTx) {
                    $this->pdo->commit();
                }

                $closed = $this->findById($id);
                if ($closed !== null) {
                    $closedIncidents[] = $closed;
                }
            } catch (Throwable $e) {
                if ($isOwnTx && $this->pdo->inTransaction()) {
                    $this->pdo->rollBack();
                }
                // Continuar con los demás si uno fallara
            }
        }

        return $closedIncidents;
    }

    /**
     * Expedientes candidatos al barrido de fondo del Reloj Sanitario Biológico
     * (T-PAUSE-38, RF-03.5.1, Art. II): vivos, sobre una máquina bajo vigilancia
     * sanitaria y con la apertura por encima del umbral indicado.
     *
     * El prefiltro es **capacidad, no decisión**: deja fuera lo que el reloj no puede
     * considerar —tipologías sin producto fresco, expedientes liquidados y máquinas ya
     * en cuarentena— y ordena por antigüedad para que una pasada acotada atienda primero
     * lo más urgente. La regla sigue viviendo en
     * `IncidentPauseService::evaluateSanitaryBiologicalClock()`, que revalida tipología,
     * estado, apertura y umbral sobre cada entidad hidratada, de modo que un candidato
     * devuelto aquí puede legítimamente no entrar en cuarentena.
     *
     * Los dos criterios del `WHERE` se derivan de sus únicas autoridades —la vigilancia
     * sanitaria de `MachineType::requiresSanitaryWatch()` y el ciclo de vida de
     * `IncidentStatus::isTerminal()`— y no se escriben a mano, para que una tipología o
     * un estado nuevo no queden fuera del barrido por un descuido de esta consulta. El
     * literal `QUARANTINE` de la exclusión es el valor del `ENUM` de la columna.
     *
     * La hidratación replica la lista de columnas de `findByIdUnlocked()` (incluidas
     * `m.machine_type`, `l.name` y `u.name`) para que el agregado llegue completo al
     * reloj, que usa la tipología enriquecida como respaldo cuando no hay ficha.
     *
     * @param int $thresholdSeconds Umbral del reloj en segundos naturales (14.400 s = 4 h).
     * @param int $limit Cota superior del lote, para acotar el coste de una pasada.
     * @return list<Incident> Candidatos ordenados por apertura ascendente.
     *
     * @throws InvalidArgumentException Si el umbral o la cota no son valores positivos.
     */
    public function findSanitaryClockCandidates(int $thresholdSeconds, int $limit = 500): array
    {
        if ($thresholdSeconds < 1) {
            throw new InvalidArgumentException('El umbral del barrido sanitario debe ser de al menos un segundo.');
        }

        if ($limit < 1) {
            throw new InvalidArgumentException('La cota del barrido sanitario debe ser de al menos un expediente.');
        }

        $watchTypes = array_values(array_map(
            static fn (MachineType $type): string => $type->value,
            array_filter(MachineType::cases(), static fn (MachineType $type): bool => $type->requiresSanitaryWatch())
        ));

        // Estados vivos: el catálogo menos los terminales (`isTerminal()`) y la resolución
        // técnica (`isResolved()`), que es exactamente el trío —`RESOLVED`, `CLOSED`,
        // `CANCELLED`— que el reloj descarta antes de disparar. `RESOLVED` queda fuera a
        // propósito: un expediente ya resuelto no dispara esta cuarentena, así que no se
        // gasta una evaluación en él.
        $liveStatuses = array_values(array_map(
            static fn (IncidentStatus $status): string => $status->value,
            array_filter(
                IncidentStatus::cases(),
                static fn (IncidentStatus $status): bool => !$status->isTerminal() && !$status->isResolved()
            )
        ));

        $typePlaceholders = implode(', ', array_map(
            static fn (int $index): string => ':watch_type_' . $index,
            array_keys($watchTypes)
        ));
        $statusPlaceholders = implode(', ', array_map(
            static fn (int $index): string => ':live_status_' . $index,
            array_keys($liveStatuses)
        ));

        $sql = "
            SELECT
                i.*,
                m.code AS machine_code,
                m.model AS machine_model,
                m.machine_type AS machine_type,
                l.name AS location_name,
                l.site_code AS location_site_code,
                u.name AS technician_name
            FROM incidents i
            INNER JOIN machines m ON m.id = i.machine_id
            LEFT JOIN locations l ON l.id = i.location_id
            LEFT JOIN users u ON u.id = i.assigned_technician_id
            WHERE i.deleted_at IS NULL
              AND m.deleted_at IS NULL
              AND m.sanitary_status <> 'QUARANTINE'
              AND m.machine_type IN ({$typePlaceholders})
              AND i.status IN ({$statusPlaceholders})
              AND i.created_at <= {$this->dialect->subtractInterval('NOW()', ':threshold_seconds', 'SECOND')}
            ORDER BY i.created_at ASC, i.id ASC
            LIMIT {$limit}
        ";

        $stmt = $this->pdo->prepare($sql);

        foreach ($watchTypes as $index => $machineType) {
            $stmt->bindValue(':watch_type_' . $index, $machineType, PDO::PARAM_STR);
        }

        foreach ($liveStatuses as $index => $liveStatus) {
            $stmt->bindValue(':live_status_' . $index, $liveStatus, PDO::PARAM_STR);
        }

        $stmt->bindValue(':threshold_seconds', $thresholdSeconds, PDO::PARAM_INT);
        $stmt->execute();

        return array_map(
            static fn (array $row): Incident => Incident::fromDatabaseRow($row),
            $stmt->fetchAll(PDO::FETCH_ASSOC)
        );
    }
    /**
     * Cierra el tramo de custodia activo de una avería dentro de la transacción en curso.
     *
     * Toma la fila con `SELECT ... FOR UPDATE` —el mismo cerrojo que protege el cambio de
     * titular— y sella el cierre con el suelo temporal `GREATEST(assigned_at, closed_at)`:
     * una resolución sincronizada desde la cola PWA puede llegar con la hora del cliente
     * anterior a la apertura y el tramo nunca puede durar menos que cero (QA 4). El nombre
     * del actor se congela desde `users` en este instante; un renombrado posterior no
     * reescribe el pasado (D2, Art. III.3).
     *
     * No abre transacción: la unidad de trabajo pertenece al caso de uso que asigna,
     * reasigna, releva, resuelve o cancela. Si no había tramo activo, no escribe nada.
     *
     * @return bool `true` si había un tramo abierto y se selló.
     */
    private function closeActiveCustodySegmentInTransaction(
        int $incidentId,
        IncidentUnassignmentReasonType $reasonType,
        ?int $closedBy,
        string $reason,
        ?string $closedByNameSnapshot = null,
        ?DateTimeImmutable $closedAt = null
    ): bool {
        $cleanReason = trim($reason);
        if ($cleanReason === '') {
            $cleanReason = 'Cierre de custodia registrado por el sistema.';
        }
        $cleanReason = mb_substr($cleanReason, 0, 1000);

        $stmt = $this->pdo->prepare(
            'UPDATE incident_assignments'
            . ' SET unassigned_at = GREATEST(assigned_at, COALESCE(CAST(:closed_at AS timestamptz), CURRENT_TIMESTAMP)),'
            . '     unassigned_by = :closed_by,'
            . '     unassigned_by_name_snapshot = COALESCE('
            . '         CAST(:closed_by_name AS text),'
            . '         (SELECT NULLIF(btrim(name), \'\') FROM users WHERE id = :closed_by_lookup),'
            . '         \'Coordinación / Sistema\'),'
            . '     unassignment_reason_type = CAST(:reason_type AS incident_unassignment_reason_type),'
            . '     reassignment_reason = :reason'
            . ' WHERE incident_id = :incident_id'
            . '   AND unassigned_at IS NULL'
            . ' RETURNING id'
        );
        $stmt->bindValue(
            ':closed_at',
            $closedAt?->format('Y-m-d H:i:sP'),
            $closedAt !== null ? PDO::PARAM_STR : PDO::PARAM_NULL
        );
        $stmt->bindValue(':closed_by', $closedBy, $closedBy !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
        $stmt->bindValue(':closed_by_lookup', $closedBy, $closedBy !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
        $stmt->bindValue(
            ':closed_by_name',
            $closedByNameSnapshot,
            $closedByNameSnapshot !== null ? PDO::PARAM_STR : PDO::PARAM_NULL
        );
        $stmt->bindValue(':reason_type', $reasonType->value, PDO::PARAM_STR);
        $stmt->bindValue(':reason', $cleanReason, PDO::PARAM_STR);
        $stmt->bindValue(':incident_id', $incidentId, PDO::PARAM_INT);
        $stmt->execute();

        return $stmt->fetchColumn() !== false;
    }

    /**
     * Abre un tramo de custodia dentro de la transacción en curso.
     *
     * Congela los snapshots del técnico (nombre y código de operario, con el respaldo
     * determinista `SIN-CODIGO`) y del autor de la apertura (`Coordinación / Sistema`
     * cuando no hay usuario humano, como en el alta histórica o la guardia del sistema)
     * en la misma sentencia que inserta, sin una lectura previa que pudiera leer un
     * directorio ya cambiado (D2, QA 5). El índice único parcial del motor es la última
     * garantía de que la avería no acumula dos custodios activos (Art. V.3).
     */
    private function openCustodySegmentInTransaction(
        int $incidentId,
        int $technicianId,
        IncidentAssignmentSource $source,
        ?int $assignedBy = null,
        ?DateTimeImmutable $assignedAt = null,
        ?string $assignedByNameSnapshot = null
    ): void {
        $stmt = $this->pdo->prepare(
            'INSERT INTO incident_assignments ('
            . ' incident_id, technician_id, technician_name_snapshot, technician_code_snapshot,'
            . ' assignment_source, assigned_by, assigned_by_name_snapshot, assigned_at'
            . ')'
            . ' SELECT :incident_id, u.id, u.name,'
            . "        COALESCE(NULLIF(btrim(u.operator_code), ''), 'SIN-CODIGO'),"
            . '        CAST(:source AS incident_assignment_source),'
            . '        actor.id,'
            . "        COALESCE(CAST(:assigned_by_name AS text), NULLIF(btrim(actor.name), ''), 'Coordinación / Sistema'),"
            . '        COALESCE(CAST(:assigned_at AS timestamptz), CURRENT_TIMESTAMP)'
            . '   FROM users u'
            . '   LEFT JOIN users actor ON actor.id = CAST(:assigned_by AS bigint)'
            . '  WHERE u.id = :technician_id'
            . ' RETURNING id'
        );
        $stmt->bindValue(':incident_id', $incidentId, PDO::PARAM_INT);
        $stmt->bindValue(':technician_id', $technicianId, PDO::PARAM_INT);
        $stmt->bindValue(':source', $source->value, PDO::PARAM_STR);
        $stmt->bindValue(':assigned_by', $assignedBy, $assignedBy !== null ? PDO::PARAM_INT : PDO::PARAM_NULL);
        $stmt->bindValue(
            ':assigned_by_name',
            $assignedByNameSnapshot,
            $assignedByNameSnapshot !== null ? PDO::PARAM_STR : PDO::PARAM_NULL
        );
        $stmt->bindValue(
            ':assigned_at',
            $assignedAt?->format('Y-m-d H:i:sP'),
            $assignedAt !== null ? PDO::PARAM_STR : PDO::PARAM_NULL
        );
        $stmt->execute();

        if ($stmt->fetchColumn() === false) {
            throw new DomainException(
                "No se pudo abrir el tramo de custodia: el técnico {$technicianId} no existe en el directorio."
            );
        }
    }

    /**
     * Libera la avería a la bandeja general cerrando su tramo en el mismo acto.
     *
     * Es la única vía de salida sin custodio entrante (Protocolo Sanitario Art. II,
     * Nivel 2): sin este cierre, la cadena mostraría un custodio activo sobre una
     * avería que ya no tiene técnico y el tramo nunca computaría en el contador de
     * reasignaciones ni en los huecos de bandeja (`EARS 01.1`, `EARS 02.4.3`).
     */
    public function releaseCustodyToInbox(
        int $incidentId,
        IncidentUnassignmentReasonType $reasonType,
        string $reason,
        ?int $actorUserId = null,
        ?string $actorNameSnapshot = null
    ): ?Incident {
        $isOwnTransaction = !$this->pdo->inTransaction();
        if ($isOwnTransaction) {
            $this->pdo->beginTransaction();
        }

        try {
            $lock = $this->pdo->prepare(
                'SELECT id FROM incidents WHERE id = :id AND deleted_at IS NULL FOR UPDATE'
            );
            $lock->execute([':id' => $incidentId]);
            if ($lock->fetchColumn() === false) {
                if ($isOwnTransaction) {
                    $this->pdo->rollBack();
                }

                return null;
            }

            $this->closeActiveCustodySegmentInTransaction(
                $incidentId,
                $reasonType,
                $actorUserId,
                $reason,
                $actorNameSnapshot
            );

            $stmt = $this->pdo->prepare(
                "UPDATE incidents
                    SET status = 'REGISTERED',
                        assigned_technician_id = NULL,
                        assigned_at = NULL
                  WHERE id = :id
                    AND deleted_at IS NULL"
            );
            $stmt->execute([':id' => $incidentId]);

            if ($isOwnTransaction) {
                $this->pdo->commit();
            }

            return $this->findById($incidentId);
        } catch (\Throwable $e) {
            if ($isOwnTransaction && $this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }

            throw $e;
        }
    }

}



