<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Model;

use ArrayAccess;
use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;
use JsonSerializable;
use VendGuard\Core\Domain\Exception\InvalidTransitionException;
use VendGuard\Core\Domain\ValueObject\IncidentCategory;
use VendGuard\Core\Domain\ValueObject\IncidentDispatchLevel;
use VendGuard\Core\Domain\ValueObject\IncidentPauseReasonCategory;
use VendGuard\Core\Domain\ValueObject\IncidentStatus;
use VendGuard\Core\Domain\ValueObject\Level1IssueType;
use VendGuard\Core\Domain\ValueObject\OpportunisticMode;
use VendGuard\Core\Domain\ValueObject\OpportunisticOriginReason;
use VendGuard\Core\Domain\ValueObject\SlaTier;
use VendGuard\Core\Domain\ValueObject\TicketCode;
use VendGuard\Core\Domain\ValueObject\UrgencyLevel;

/**
 * Incident
 * 
 * Entidad Raíz de Agregado que modela una avería o incidencia en una máquina de vending.
 * Incorpora reglas de negocio, ciclo de vida, trazabilidad y enriquecimiento relacional.
 */
class Incident implements ArrayAccess, JsonSerializable
{
    /**
     * Ventana mínima de justificación real de la pausa (RF-01.3, Art. V.1).
     * Espejo de `IncidentPauseRequestDto::MIN_REASON_TEXT_LENGTH`: el DTO la aplica
     * al cuerpo HTTP crudo y la entidad la vuelve a exigir al cambiar de estado.
     */
    public const MIN_PAUSE_REASON_LENGTH = 20;

    /** Los cinco objetivos de la matriz RF-01 que el motor admite. */
    private const VALID_SLA_TARGET_MINUTES = [240, 360, 480, 720, 1440];

    /** Franja de deriva tolerada entre la marca de la base y el reloj de PHP. */
    private const CLOCK_SKEW_TOLERANCE_SECONDS = 300;

    private ?int $id;
    private string $ticketCode;
    private int $machineId;
    private int $locationId;
    private ?int $assignedTechnicianId;
    private ?string $reporterName;
    private ?string $reporterPhone;
    private ?string $reporterEmail;
    private IncidentCategory $category;
    private string $description;
    private ?float $retainedMoneyAmount;
    private ?string $photoPath;
    private UrgencyLevel $urgency;
    private IncidentStatus $status;
    private ?string $assignedAt;
    private ?string $startedAt;
    private ?string $pendingPartsReason;
    private ?string $resolutionDiagnosis;
    private ?string $resolutionAction;
    private ?string $resolvedAt;
    private ?string $reopenReason;
    private ?string $reopenedAt;
    private ?string $closedAt;
    private ?string $cancellationReason;
    private ?string $cancelledAt;
    private ?int $isActiveTicket;
    private ?string $createdAt;
    private ?string $updatedAt;
    private ?string $deletedAt;

    // Campos de ciclo sanitario y alertas de notificación (módulo 14)
    private ?string $cycleStartedAt;
    private ?string $coldAlertSentAt;
    private ?string $sla2hAlertSentAt;
    private ?string $sla3hAlertSentAt;

    // Campos del estado operativo "Pendiente de Información" con pausa de SLA (módulo 11)
    private ?IncidentPauseReasonCategory $pendingInfoReasonCategory;
    private ?string $pendingInfoReasonText;
    private ?string $pausedAt;
    private int $totalPendingInfoSeconds;
    private ?string $slaTargetAt;

    /** Perfil contractual congelado al abrir el aviso (Módulo 30, D2, C1). */
    private SlaTier $slaTierSnapshot;

    /** Objetivo en minutos naturales de la matriz RF-01. */
    private int $slaTargetMinutes;

    // Nivel de despacho y rastro de escalado (Módulo 36, D1, D2). El expediente
    // es único: el nivel decide si interviene primero el reponedor o el SAT.
    private IncidentDispatchLevel $dispatchLevel;
    private ?Level1IssueType $level1IssueType;
    private ?int $escalatedFromRestockerId;
    private ?string $escalatedToSatAt;

    // Campos de la avería oportunista in situ (módulo 16)
    private ?OpportunisticMode $opportunisticMode;
    private ?OpportunisticOriginReason $opportunisticOriginReason;
    private ?string $opportunisticInformantName;
    private ?int $chronicPredecessorIncidentId;

    // Clasificación de resolución en la taxonomía de causas raíz (módulo 25).
    // Los siete campos se congelan juntos al resolver (EARS 02.5): las dos
    // referencias al catálogo y los cinco nombres/códigos del episodio, de modo
    // que un renombrado posterior del catálogo no reescriba el histórico.
    private ?int $rootCauseId;
    private ?int $standardSolutionId;
    private ?string $rootCauseCodeSnapshot;
    private ?IncidentCategory $rootCauseCategorySnapshot;
    private ?string $rootCauseNameSnapshot;
    private ?string $standardSolutionCodeSnapshot;
    private ?string $standardSolutionNameSnapshot;

    // Campos enriquecidos opcionales (vía JOIN)
    private ?string $machineCode;
    private ?string $machineModel;
    private ?string $machineType;
    private ?string $locationName;
    private ?string $locationSiteCode;
    private ?string $machineFloorWing;
    private ?string $locationAddress;
    private ?string $locationContactEmail;
    private bool $notificationContextHydrated;
    private ?string $technicianName;
    private ?string $technicianOperatorCode;

    public function __construct(
        ?int $id,
        string $ticketCode,
        int $machineId,
        int $locationId,
        IncidentCategory $category,
        string $description,
        UrgencyLevel $urgency,
        IncidentStatus $status = IncidentStatus::REGISTERED,
        ?int $assignedTechnicianId = null,
        ?string $reporterName = null,
        ?string $reporterPhone = null,
        ?float $retainedMoneyAmount = null,
        ?string $photoPath = null,
        ?string $assignedAt = null,
        ?string $startedAt = null,
        ?string $pendingPartsReason = null,
        ?string $resolutionDiagnosis = null,
        ?string $resolutionAction = null,
        ?string $resolvedAt = null,
        ?string $reopenReason = null,
        ?string $reopenedAt = null,
        ?string $closedAt = null,
        ?string $cancellationReason = null,
        ?string $cancelledAt = null,
        ?int $isActiveTicket = 1,
        ?string $createdAt = null,
        ?string $updatedAt = null,
        ?string $deletedAt = null,
        ?string $machineCode = null,
        ?string $machineModel = null,
        ?string $machineType = null,
        ?string $locationName = null,
        ?string $locationSiteCode = null,
        ?string $technicianName = null,
        ?string $technicianOperatorCode = null,
        ?IncidentPauseReasonCategory $pendingInfoReasonCategory = null,
        ?string $pendingInfoReasonText = null,
        ?string $pausedAt = null,
        int $totalPendingInfoSeconds = 0,
        ?string $slaTargetAt = null,
        ?string $reporterEmail = null,
        ?string $cycleStartedAt = null,
        ?string $coldAlertSentAt = null,
        ?string $sla2hAlertSentAt = null,
        ?string $sla3hAlertSentAt = null,
        ?OpportunisticMode $opportunisticMode = null,
        ?OpportunisticOriginReason $opportunisticOriginReason = null,
        ?string $opportunisticInformantName = null,
        ?int $chronicPredecessorIncidentId = null,
        ?string $machineFloorWing = null,
        ?string $locationAddress = null,
        ?string $locationContactEmail = null,
        bool $notificationContextHydrated = false,
        ?int $rootCauseId = null,
        ?int $standardSolutionId = null,
        ?string $rootCauseCodeSnapshot = null,
        ?IncidentCategory $rootCauseCategorySnapshot = null,
        ?string $rootCauseNameSnapshot = null,
        ?string $standardSolutionCodeSnapshot = null,
        ?string $standardSolutionNameSnapshot = null,
        ?SlaTier $slaTierSnapshot = null,
        ?int $slaTargetMinutes = null,
        ?IncidentDispatchLevel $dispatchLevel = null,
        ?Level1IssueType $level1IssueType = null,
        ?int $escalatedFromRestockerId = null,
        ?string $escalatedToSatAt = null
    ) {
        $this->id = $id;
        $this->ticketCode = strtoupper(trim($ticketCode));
        $this->machineId = $machineId;
        $this->locationId = $locationId;
        $this->category = $category;
        $this->description = trim($description);
        $this->urgency = $urgency;
        $this->status = $status;
        $this->assignedTechnicianId = $assignedTechnicianId;
        $this->reporterName = $reporterName !== null ? trim($reporterName) : null;
        $this->reporterPhone = $reporterPhone !== null ? trim($reporterPhone) : null;
        $this->reporterEmail = $reporterEmail !== null && trim($reporterEmail) !== '' ? trim($reporterEmail) : null;
        $this->retainedMoneyAmount = $retainedMoneyAmount;
        $this->photoPath = $photoPath;
        $this->assignedAt = $assignedAt;
        $this->startedAt = $startedAt;
        $this->pendingPartsReason = $pendingPartsReason;
        $this->resolutionDiagnosis = $resolutionDiagnosis;
        $this->resolutionAction = $resolutionAction;
        $this->resolvedAt = $resolvedAt;
        $this->reopenReason = $reopenReason;
        $this->reopenedAt = $reopenedAt;
        $this->closedAt = $closedAt;
        $this->cancellationReason = $cancellationReason;
        $this->cancelledAt = $cancelledAt;
        $this->isActiveTicket = $isActiveTicket;
        $this->createdAt = $createdAt;
        $this->updatedAt = $updatedAt;
        $this->deletedAt = $deletedAt;
        $this->cycleStartedAt = $cycleStartedAt;
        $this->coldAlertSentAt = $coldAlertSentAt;
        $this->sla2hAlertSentAt = $sla2hAlertSentAt;
        $this->sla3hAlertSentAt = $sla3hAlertSentAt;
        $this->machineCode = $machineCode;
        $this->machineModel = $machineModel;
        $this->machineType = $machineType;
        $this->locationName = $locationName;
        $this->locationSiteCode = $locationSiteCode;
        $this->machineFloorWing = $machineFloorWing;
        $this->locationAddress = $locationAddress;
        $this->locationContactEmail = $locationContactEmail;
        $this->notificationContextHydrated = $notificationContextHydrated;
        $this->technicianName = $technicianName;
        $this->technicianOperatorCode = $technicianOperatorCode;
        $this->pendingInfoReasonCategory = $pendingInfoReasonCategory;
        $this->pendingInfoReasonText = $pendingInfoReasonText !== null ? trim($pendingInfoReasonText) : null;
        $this->pausedAt = $pausedAt;

        // El acumulador nace a cero y sólo crece (RF-04.1): un valor negativo
        // delataría una resta invertida y corrompería el descuento de MTTR, así
        // que se rechaza en el borde de la entidad. La longitud de la
        // justificación NO se valida aquí a propósito: la entidad debe poder
        // hidratar cualquier fila persistida (histórico, tickets reanudados) sin
        // reventar en lectura; esa regla muerde en `pausePendingInfo()`.
        if ($totalPendingInfoSeconds < 0) {
            throw new InvalidArgumentException('El tiempo acumulado en "Pendiente de Información" no puede ser negativo.');
        }

        $this->totalPendingInfoSeconds = $totalPendingInfoSeconds;
        $this->slaTargetAt = $slaTargetAt;

        $resolvedSlaTargetMinutes = $slaTargetMinutes ?? 1440;
        if (!in_array($resolvedSlaTargetMinutes, self::VALID_SLA_TARGET_MINUTES, true)) {
            throw new InvalidArgumentException(
                'El objetivo de SLA debe ser uno de los cinco valores de la matriz RF-01: 240, 360, 480, 720 o 1440 minutos.'
            );
        }
        $this->slaTierSnapshot = $slaTierSnapshot ?? SlaTier::STANDARD;
        $this->slaTargetMinutes = $resolvedSlaTargetMinutes;

        // Coherencia oportunista (RF-04.1): la modalidad y su submotivo se
        // acompañan siempre, y cada modalidad admite sólo sus motivos. La base
        // de datos impone la misma regla; aquí se falla antes de persistir, para
        // que el error llegue como validación de dominio y no como SQLSTATE.
        if (($opportunisticMode === null) !== ($opportunisticOriginReason === null)) {
            throw new InvalidArgumentException(
                'La modalidad oportunista y su submotivo de origen deben declararse juntos o no declararse.'
            );
        }

        if ($opportunisticMode !== null && $opportunisticOriginReason !== null
            && !$opportunisticOriginReason->isAllowedFor($opportunisticMode)) {
            throw new InvalidArgumentException(sprintf(
                'El submotivo «%s» no es coherente con la modalidad «%s».',
                $opportunisticOriginReason->value,
                $opportunisticMode->value
            ));
        }

        $informant = $opportunisticInformantName !== null ? trim($opportunisticInformantName) : null;
        if ($informant === '') {
            $informant = null;
        }
        if ($informant !== null && mb_strlen($informant) > 100) {
            throw new InvalidArgumentException('El nombre del informante en sede no puede superar los 100 caracteres.');
        }

        $this->opportunisticMode = $opportunisticMode;
        $this->opportunisticOriginReason = $opportunisticOriginReason;
        $this->opportunisticInformantName = $informant;
        $this->chronicPredecessorIncidentId = $chronicPredecessorIncidentId;

        // Espejo de `chk_incidents_taxonomy_coherence`: la clasificación es
        // todo-o-nada. Una hidratación histórica trae los siete en NULL y un
        // cierre clasificado los trae todos; un estado intermedio delataría una
        // escritura a medias y se rechaza antes de tocar el motor.
        $taxonomyValues = [
            $rootCauseId,
            $standardSolutionId,
            $rootCauseCodeSnapshot,
            $rootCauseCategorySnapshot,
            $rootCauseNameSnapshot,
            $standardSolutionCodeSnapshot,
            $standardSolutionNameSnapshot,
        ];
        $declaredTaxonomyValues = array_filter(
            $taxonomyValues,
            static fn (mixed $value): bool => $value !== null
        );
        if (count($declaredTaxonomyValues) !== 0 && count($declaredTaxonomyValues) !== count($taxonomyValues)) {
            throw new InvalidArgumentException(
                'La clasificación de la avería es todo-o-nada: los siete campos de taxonomía deben declararse juntos o quedar todos vacíos.'
            );
        }

        $this->rootCauseId = $rootCauseId;
        $this->standardSolutionId = $standardSolutionId;
        $this->rootCauseCodeSnapshot = $rootCauseCodeSnapshot;
        $this->rootCauseCategorySnapshot = $rootCauseCategorySnapshot;
        $this->rootCauseNameSnapshot = $rootCauseNameSnapshot;
        $this->standardSolutionCodeSnapshot = $standardSolutionCodeSnapshot;
        $this->standardSolutionNameSnapshot = $standardSolutionNameSnapshot;

        // Nivel de despacho (Módulo 36). La fila histórica sin columna se hidrata
        // en `L2_SAT`, que es el nivel que ya tenía de facto; la coherencia con
        // `chk_incidents_l1_dispatch_coherence` se replica aquí para que una
        // escritura a medias falle como validación de dominio y no como SQLSTATE
        // (Art. II, QA-LIM-03).
        $this->dispatchLevel = $dispatchLevel ?? IncidentDispatchLevel::DEFAULT;
        $this->level1IssueType = $level1IssueType;

        if ($this->dispatchLevel->isLevel1()) {
            if ($category === IncidentCategory::TEMPERATURE_COLD || $category === IncidentCategory::ELECTRICAL_OFF) {
                throw new InvalidArgumentException(
                    'Una avería térmica o eléctrica no puede quedar en Nivel 1: exige Técnico SAT (Art. II).'
                );
            }
            if ($status === IncidentStatus::PENDING_PARTS || $pendingPartsReason !== null) {
                throw new InvalidArgumentException(
                    'El Nivel 1 no admite el bloqueo por repuestos: debe resolverse o escalarse (QA-LIM-03).'
                );
            }
            // La pareja motivo/categoría solo se exige en L1: en L2 el motivo
            // puede sobrevivir como rastro histórico (EARS 01.1.2, QA-AMB-01).
            if ($level1IssueType !== null && !$level1IssueType->isCompatibleWith($category)) {
                throw new InvalidArgumentException(sprintf(
                    'El motivo de Nivel 1 «%s» exige la categoría «%s»; se recibió «%s» (QA-AMB-01).',
                    $level1IssueType->value,
                    $level1IssueType->mappedCategory()->value,
                    $category->value
                ));
            }
        }

        $normalizedEscalatedAt = $escalatedToSatAt !== null && trim($escalatedToSatAt) !== ''
            ? $escalatedToSatAt
            : null;
        if (($escalatedFromRestockerId === null) !== ($normalizedEscalatedAt === null)) {
            throw new InvalidArgumentException(
                'El rastro de escalado exige el custodio de origen y la marca temporal juntos, o ninguno de los dos.'
            );
        }
        $this->escalatedFromRestockerId = $escalatedFromRestockerId;
        $this->escalatedToSatAt = $normalizedEscalatedAt;
    }

    /**
     * Factoría para reconstruir la entidad desde una fila asociativa de base de datos.
     *
     * @param array<string, mixed> $row
     * @return self
     */
    public static function fromDatabaseRow(array $row): self
    {
        $category = IncidentCategory::fromString((string)$row['category']);
        $urgency = UrgencyLevel::fromString((string)$row['urgency']);
        $status = IncidentStatus::fromString((string)$row['status']);

        return new self(
            isset($row['id']) ? (int)$row['id'] : null,
            (string)$row['ticket_code'],
            (int)$row['machine_id'],
            (int)$row['location_id'],
            $category,
            (string)$row['description'],
            $urgency,
            $status,
            isset($row['assigned_technician_id']) && $row['assigned_technician_id'] !== null ? (int)$row['assigned_technician_id'] : null,
            isset($row['reporter_name']) && $row['reporter_name'] !== null ? (string)$row['reporter_name'] : null,
            isset($row['reporter_phone']) && $row['reporter_phone'] !== null ? (string)$row['reporter_phone'] : null,
            isset($row['retained_money_amount']) && $row['retained_money_amount'] !== null ? (float)$row['retained_money_amount'] : null,
            isset($row['photo_path']) && $row['photo_path'] !== null ? (string)$row['photo_path'] : null,
            isset($row['assigned_at']) && $row['assigned_at'] !== null ? (string)$row['assigned_at'] : null,
            isset($row['started_at']) && $row['started_at'] !== null ? (string)$row['started_at'] : null,
            isset($row['pending_parts_reason']) && $row['pending_parts_reason'] !== null ? (string)$row['pending_parts_reason'] : null,
            isset($row['resolution_diagnosis']) && $row['resolution_diagnosis'] !== null ? (string)$row['resolution_diagnosis'] : null,
            isset($row['resolution_action']) && $row['resolution_action'] !== null ? (string)$row['resolution_action'] : null,
            isset($row['resolved_at']) && $row['resolved_at'] !== null ? (string)$row['resolved_at'] : null,
            isset($row['reopen_reason']) && $row['reopen_reason'] !== null ? (string)$row['reopen_reason'] : null,
            isset($row['reopened_at']) && $row['reopened_at'] !== null ? (string)$row['reopened_at'] : null,
            isset($row['closed_at']) && $row['closed_at'] !== null ? (string)$row['closed_at'] : null,
            isset($row['cancellation_reason']) && $row['cancellation_reason'] !== null ? (string)$row['cancellation_reason'] : null,
            isset($row['cancelled_at']) && $row['cancelled_at'] !== null ? (string)$row['cancelled_at'] : null,
            isset($row['is_active_ticket']) && $row['is_active_ticket'] !== null ? (int)$row['is_active_ticket'] : null,
            isset($row['created_at']) ? (string)$row['created_at'] : null,
            isset($row['updated_at']) ? (string)$row['updated_at'] : null,
            isset($row['deleted_at']) && $row['deleted_at'] !== null ? (string)$row['deleted_at'] : null,
            isset($row['machine_code']) && $row['machine_code'] !== null ? (string)$row['machine_code'] : null,
            isset($row['machine_model']) && $row['machine_model'] !== null ? (string)$row['machine_model'] : null,
            isset($row['machine_type']) && $row['machine_type'] !== null ? (string)$row['machine_type'] : null,
            isset($row['location_name']) && $row['location_name'] !== null ? (string)$row['location_name'] : null,
            isset($row['location_site_code']) && $row['location_site_code'] !== null ? (string)$row['location_site_code'] : null,
            isset($row['technician_name']) && $row['technician_name'] !== null ? (string)$row['technician_name'] : null,
            isset($row['technician_operator_code']) && $row['technician_operator_code'] !== null ? (string)$row['technician_operator_code'] : null,
            isset($row['pending_info_reason_category']) && $row['pending_info_reason_category'] !== null && $row['pending_info_reason_category'] !== ''
                ? IncidentPauseReasonCategory::fromString((string)$row['pending_info_reason_category'])
                : null,
            isset($row['pending_info_reason_text']) && $row['pending_info_reason_text'] !== null ? (string)$row['pending_info_reason_text'] : null,
            isset($row['paused_at']) && $row['paused_at'] !== null ? (string)$row['paused_at'] : null,
            isset($row['total_pending_info_seconds']) ? (int)$row['total_pending_info_seconds'] : 0,
            isset($row['sla_target_at']) && $row['sla_target_at'] !== null ? (string)$row['sla_target_at'] : null,
            isset($row['reporter_email']) && $row['reporter_email'] !== null ? (string)$row['reporter_email'] : null,
            isset($row['cycle_started_at']) && $row['cycle_started_at'] !== null ? (string)$row['cycle_started_at'] : null,
            isset($row['cold_alert_sent_at']) && $row['cold_alert_sent_at'] !== null ? (string)$row['cold_alert_sent_at'] : null,
            isset($row['sla_2h_alert_sent_at']) && $row['sla_2h_alert_sent_at'] !== null ? (string)$row['sla_2h_alert_sent_at'] : null,
            isset($row['sla_3h_alert_sent_at']) && $row['sla_3h_alert_sent_at'] !== null ? (string)$row['sla_3h_alert_sent_at'] : null,
            isset($row['opportunistic_mode']) && $row['opportunistic_mode'] !== null && $row['opportunistic_mode'] !== ''
                ? OpportunisticMode::fromString((string)$row['opportunistic_mode'])
                : null,
            isset($row['opportunistic_origin_reason']) && $row['opportunistic_origin_reason'] !== null && $row['opportunistic_origin_reason'] !== ''
                ? OpportunisticOriginReason::fromString((string)$row['opportunistic_origin_reason'])
                : null,
            isset($row['opportunistic_informant_name']) && $row['opportunistic_informant_name'] !== null
                ? (string)$row['opportunistic_informant_name']
                : null,
            isset($row['chronic_predecessor_incident_id']) && $row['chronic_predecessor_incident_id'] !== null
                ? (int)$row['chronic_predecessor_incident_id']
                : null,
            isset($row['machine_floor_wing']) && $row['machine_floor_wing'] !== null
                ? (string)$row['machine_floor_wing']
                : null,
            isset($row['location_address']) && $row['location_address'] !== null
                ? (string)$row['location_address']
                : null,
            isset($row['location_contact_email']) && $row['location_contact_email'] !== null
                ? (string)$row['location_contact_email']
                : null,
            // La fila trae las columnas del contexto aunque vengan vacías: eso es lo
            // que permite al encolador de avisos no repetir la lectura de máquina y
            // sede. Un expediente construido en memoria no las trae y conserva la
            // ruta de lectura anterior.
            array_key_exists('location_address', $row),
            isset($row['root_cause_id']) && $row['root_cause_id'] !== null ? (int)$row['root_cause_id'] : null,
            isset($row['standard_solution_id']) && $row['standard_solution_id'] !== null ? (int)$row['standard_solution_id'] : null,
            isset($row['root_cause_code_snapshot']) && $row['root_cause_code_snapshot'] !== null
                ? (string)$row['root_cause_code_snapshot']
                : null,
            isset($row['root_cause_category_snapshot']) && $row['root_cause_category_snapshot'] !== null && $row['root_cause_category_snapshot'] !== ''
                ? IncidentCategory::fromString((string)$row['root_cause_category_snapshot'])
                : null,
            isset($row['root_cause_name_snapshot']) && $row['root_cause_name_snapshot'] !== null
                ? (string)$row['root_cause_name_snapshot']
                : null,
            isset($row['standard_solution_code_snapshot']) && $row['standard_solution_code_snapshot'] !== null
                ? (string)$row['standard_solution_code_snapshot']
                : null,
            isset($row['standard_solution_name_snapshot']) && $row['standard_solution_name_snapshot'] !== null
                ? (string)$row['standard_solution_name_snapshot']
                : null,
            isset($row['sla_tier_snapshot']) && $row['sla_tier_snapshot'] !== null && $row['sla_tier_snapshot'] !== ''
                ? SlaTier::fromString((string)$row['sla_tier_snapshot'])
                : null,
            isset($row['sla_target_minutes']) ? (int)$row['sla_target_minutes'] : null,
            isset($row['dispatch_level']) && $row['dispatch_level'] !== null && $row['dispatch_level'] !== ''
                ? IncidentDispatchLevel::fromString((string)$row['dispatch_level'])
                : IncidentDispatchLevel::DEFAULT,
            isset($row['level1_issue_type']) && $row['level1_issue_type'] !== null && $row['level1_issue_type'] !== ''
                ? Level1IssueType::fromString((string)$row['level1_issue_type'])
                : null,
            isset($row['escalated_from_restocker_id']) && $row['escalated_from_restocker_id'] !== null
                ? (int)$row['escalated_from_restocker_id']
                : null,
            isset($row['escalated_to_sat_at']) && $row['escalated_to_sat_at'] !== null
                ? (string)$row['escalated_to_sat_at']
                : null
        );
    }

    /**
     * Retorna una nueva instancia con el identificador asignado tras la inserción.
     */
    public function withId(int $id): self
    {
        $clone = clone $this;
        $clone->id = $id;
        return $clone;
    }

    /**
     * Recalcula la urgencia conservando el resto del agregado (C4).
     *
     * La operación es inmutable: la absorción QR necesita elevar la prioridad
     * sin perder las marcas, la pausa ni el contexto enriquecido del expediente.
     */
    public function withUrgency(UrgencyLevel $urgency): self
    {
        $clone = clone $this;
        $clone->urgency = $urgency;

        return $clone;
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getTicketCode(): string
    {
        return $this->ticketCode;
    }

    public function getMachineId(): int
    {
        return $this->machineId;
    }

    public function getLocationId(): int
    {
        return $this->locationId;
    }

    public function getAssignedTechnicianId(): ?int
    {
        return $this->assignedTechnicianId;
    }

    public function getReporterName(): ?string
    {
        return $this->reporterName;
    }

    public function getReporterPhone(): ?string
    {
        return $this->reporterPhone;
    }

    public function getReporterEmail(): ?string
    {
        return $this->reporterEmail;
    }

    public function getCycleStartedAt(): ?string
    {
        return $this->cycleStartedAt;
    }

    public function getColdAlertSentAt(): ?string
    {
        return $this->coldAlertSentAt;
    }

    public function getSla2hAlertSentAt(): ?string
    {
        return $this->sla2hAlertSentAt;
    }

    public function getSla3hAlertSentAt(): ?string
    {
        return $this->sla3hAlertSentAt;
    }

    public function getCategory(): IncidentCategory
    {
        return $this->category;
    }

    public function getDescription(): string
    {
        return $this->description;
    }

    public function getRetainedMoneyAmount(): ?float
    {
        return $this->retainedMoneyAmount;
    }

    public function getPhotoPath(): ?string
    {
        return $this->photoPath;
    }

    public function getUrgency(): UrgencyLevel
    {
        return $this->urgency;
    }

    public function getStatus(): IncidentStatus
    {
        return $this->status;
    }

    public function getAssignedAt(): ?string
    {
        return $this->assignedAt;
    }

    public function getStartedAt(): ?string
    {
        return $this->startedAt;
    }

    public function getPendingPartsReason(): ?string
    {
        return $this->pendingPartsReason;
    }

    public function getResolutionDiagnosis(): ?string
    {
        return $this->resolutionDiagnosis;
    }

    public function getResolutionAction(): ?string
    {
        return $this->resolutionAction;
    }

    public function getResolvedAt(): ?string
    {
        return $this->resolvedAt;
    }

    public function getReopenReason(): ?string
    {
        return $this->reopenReason;
    }

    public function getReopenedAt(): ?string
    {
        return $this->reopenedAt;
    }

    public function getClosedAt(): ?string
    {
        return $this->closedAt;
    }

    public function getCancellationReason(): ?string
    {
        return $this->cancellationReason;
    }

    public function getCancelledAt(): ?string
    {
        return $this->cancelledAt;
    }

    public function getIsActiveTicket(): ?int
    {
        return $this->isActiveTicket;
    }

    public function getCreatedAt(): ?string
    {
        return $this->createdAt;
    }

    public function getUpdatedAt(): ?string
    {
        return $this->updatedAt;
    }

    public function getDeletedAt(): ?string
    {
        return $this->deletedAt;
    }

    public function getMachineCode(): ?string
    {
        return $this->machineCode;
    }

    public function getMachineModel(): ?string
    {
        return $this->machineModel;
    }

    public function getMachineType(): ?string
    {
        return $this->machineType;
    }

    public function getLocationName(): ?string
    {
        return $this->locationName;
    }

    public function getLocationSiteCode(): ?string
    {
        return $this->locationSiteCode;
    }

    /**
     * Planta o zona física de la máquina, para los avisos que la nombran.
     */
    public function getMachineFloorWing(): ?string
    {
        return $this->machineFloorWing;
    }

    public function getLocationAddress(): ?string
    {
        return $this->locationAddress;
    }

    public function getLocationContactEmail(): ?string
    {
        return $this->locationContactEmail;
    }

    /**
     * ¿La lectura trajo el contexto de máquina y sede que necesitan los avisos?
     *
     * Permite al encolador usar esos datos sin una segunda lectura y, a la vez,
     * conservar la ruta anterior para un expediente construido en memoria.
     */
    public function hasNotificationContext(): bool
    {
        return $this->notificationContextHydrated;
    }

    public function getTechnicianName(): ?string
    {
        return $this->technicianName;
    }

    public function getTechnicianOperatorCode(): ?string
    {
        return $this->technicianOperatorCode;
    }

    /**
     * Comprueba si la incidencia está activa (bloqueando nuevos avisos en la máquina).
     */
    public function isActive(): bool
    {
        return $this->status->isActive();
    }

    public function isResolved(): bool
    {
        return $this->status->isResolved();
    }

    public function isClosed(): bool
    {
        return $this->status === IncidentStatus::CLOSED;
    }

    /**
     * Indica si la incidencia está en el estado operativo "Pendiente de Información".
     */
    public function isPendingInfo(): bool
    {
        return $this->status === IncidentStatus::PENDING_INFO;
    }

    /**
     * Indica si la incidencia tiene un intervalo de pausa abierto en este momento.
     *
     * `paused_at` es la marca autoritativa del intervalo vivo: se escribe al
     * pausar y se limpia al reanudar (Algoritmo 2 del plan técnico).
     *
     * Su forma la fija el Contrato del Reloj Operativo (`specs/technical/operational_clock_contract.md`):
     * **instante anclado** (con su desfase), nunca una pared sin zona, porque la columna lleva zona
     * horaria y el motor interpretaría la pared en la suya. Al leer, la marca vuelve del motor con su
     * desfase y se compara **como instante** —`currentPauseDurationSeconds()` ya lo hace con
     * `strtotime()`—, nunca como texto.
     */
    public function isPaused(): bool
    {
        return $this->pausedAt !== null;
    }

    /**
     * Causa tipificada del bloqueo de sede (RF-01.2). Conserva el último motivo
     * conocido tras la reanudación; la bitácora inmutable de cada intervalo vive
     * en `incident_history` (Art. III, T-PAUSE-05).
     */
    public function getPendingInfoReasonCategory(): ?IncidentPauseReasonCategory
    {
        return $this->pendingInfoReasonCategory;
    }

    /**
     * Justificación textual del bloqueo (RF-01.3, Art. V.1).
     */
    public function getPendingInfoReasonText(): ?string
    {
        return $this->pendingInfoReasonText;
    }

    /**
     * Marca temporal del inicio del intervalo de pausa vivo, o `null` si no hay pausa.
     */
    public function getPausedAt(): ?string
    {
        return $this->pausedAt;
    }

    /**
     * Segundos acumulados en `PENDING_INFO` sumando todos los intervalos del ticket
     * (RF-03.1, RF-04.1). Es la cifra exacta que MTTR y el SLA contractual descuentan.
     */
    public function getTotalPendingInfoSeconds(): int
    {
        return $this->totalPendingInfoSeconds;
    }

    /**
     * Fecha límite contractual persistida, ya desplazada por los segundos naturales
     * de las pausas acumuladas (RF-03.3, EARS 02.3.1, C6). `null` mientras el ticket
     * nunca haya sufrido una pausa.
     */
    public function getSlaTargetAt(): ?string
    {
        return $this->slaTargetAt;
    }

    public function getSlaTierSnapshot(): SlaTier
    {
        return $this->slaTierSnapshot;
    }

    public function getSlaTierLabel(): string
    {
        return $this->slaTierSnapshot->label();
    }

    public function getSlaTargetMinutes(): int
    {
        return $this->slaTargetMinutes;
    }

    public function getSlaTargetHours(): float
    {
        return $this->slaTargetMinutes / 60;
    }

    /**
     * Modalidad oportunista del expediente (Módulo 16). `null` en los tickets
     * abiertos por los canales ordinarios, que son la inmensa mayoría.
     */
    /**
     * Nivel con el que se despacha el expediente (Módulo 36, D1).
     */
    public function getDispatchLevel(): IncidentDispatchLevel
    {
        return $this->dispatchLevel;
    }

    /**
     * Motivo rápido de Nivel 1 declarado en el alta, si lo hubo. Se conserva
     * como rastro de origen aunque el expediente se haya escalado a `L2_SAT`.
     */
    public function getLevel1IssueType(): ?Level1IssueType
    {
        return $this->level1IssueType;
    }

    /**
     * Reponedor que escaló el aviso desde su ruta (Módulo 36, D2).
     */
    public function getEscalatedFromRestockerId(): ?int
    {
        return $this->escalatedFromRestockerId;
    }

    /**
     * Marca del escalado «⚡ Escalar Avería al SAT» en hora del servidor.
     */
    public function getEscalatedToSatAt(): ?string
    {
        return $this->escalatedToSatAt;
    }

    public function isLevel1(): bool
    {
        return $this->dispatchLevel->isLevel1();
    }

    public function isDispatchedToSat(): bool
    {
        return $this->dispatchLevel->isSatLevel();
    }

    /**
     * ¿El expediente conserva el rastro de un escalado desde ruta?
     */
    public function wasEscalatedToSat(): bool
    {
        return $this->escalatedFromRestockerId !== null && $this->escalatedToSatAt !== null;
    }

    public function getOpportunisticMode(): ?OpportunisticMode
    {
        return $this->opportunisticMode;
    }

    public function getOpportunisticOriginReason(): ?OpportunisticOriginReason
    {
        return $this->opportunisticOriginReason;
    }

    /**
     * Nombre o cargo de quien avisó en el pasillo. Dato opcional, visible para la
     * Sede y Coordinación y **nunca** en la vista pública del Ciudadano QR (Art. V.4).
     */
    public function getOpportunisticInformantName(): ?string
    {
        return $this->opportunisticInformantName;
    }

    /**
     * Expediente crónico que este sucesor reemplaza (3.ª reincidencia in situ).
     */
    public function getChronicPredecessorIncidentId(): ?int
    {
        return $this->chronicPredecessorIncidentId;
    }

    public function getRootCauseId(): ?int
    {
        return $this->rootCauseId;
    }

    public function getStandardSolutionId(): ?int
    {
        return $this->standardSolutionId;
    }

    public function getRootCauseCodeSnapshot(): ?string
    {
        return $this->rootCauseCodeSnapshot;
    }

    public function getRootCauseCategorySnapshot(): ?IncidentCategory
    {
        return $this->rootCauseCategorySnapshot;
    }

    public function getRootCauseNameSnapshot(): ?string
    {
        return $this->rootCauseNameSnapshot;
    }

    public function getStandardSolutionCodeSnapshot(): ?string
    {
        return $this->standardSolutionCodeSnapshot;
    }

    public function getStandardSolutionNameSnapshot(): ?string
    {
        return $this->standardSolutionNameSnapshot;
    }

    /**
     * ¿El expediente quedó clasificado en la taxonomía de causas raíz?
     *
     * `false` en las averías históricas previas al Módulo 25 y en el cierre
     * directo a `CLOSED` por reemplazo en 3.ª reincidencia crónica (QA 3).
     */
    public function hasResolutionTaxonomy(): bool
    {
        return $this->rootCauseId !== null && $this->standardSolutionId !== null;
    }

    /**
     * Congela la clasificación del cierre en una NUEVA instancia (Art. III.3,
     * EARS 02.5, C4).
     *
     * La instantánea copia el código y el nombre vigentes en este instante, de
     * modo que un renombrado o una recategorización posterior del catálogo no
     * altere la trazabilidad histórica del expediente ni la exportación a
     * fabricante. La vigencia de las entidades **no** se comprueba aquí: la
     * tolerancia offline ante una baja sobrevenida la decide
     * `ResolutionTaxonomyValidator` (`EARS 03.3`), y esta entidad sólo obedece
     * una clasificación ya validada.
     *
     * @throws InvalidArgumentException Si la solución no pertenece a la causa o alguna no está persistida.
     */
    public function applyResolutionTaxonomySnapshot(RootCause $rootCause, StandardSolution $standardSolution): self
    {
        $causeId = $rootCause->getId();
        if ($causeId === null || $standardSolution->getId() === null) {
            throw new InvalidArgumentException(
                'No se puede congelar la taxonomía de una causa o una solución que aún no están persistidas.'
            );
        }

        if ($standardSolution->getRootCauseId() !== $causeId) {
            throw new InvalidArgumentException(sprintf(
                'La solución «%s» no pertenece a la causa raíz «%s» y no puede congelarse como su clasificación.',
                $standardSolution->getCode(),
                $rootCause->getCode()
            ));
        }

        $clone = clone $this;
        $clone->rootCauseId = $causeId;
        $clone->standardSolutionId = $standardSolution->getId();
        $clone->rootCauseCodeSnapshot = $rootCause->getCode();
        $clone->rootCauseCategorySnapshot = $rootCause->getCategory();
        $clone->rootCauseNameSnapshot = $rootCause->getName();
        $clone->standardSolutionCodeSnapshot = $standardSolution->getCode();
        $clone->standardSolutionNameSnapshot = $standardSolution->getName();

        return $clone;
    }

    public function isOpportunistic(): bool
    {
        return $this->opportunisticMode !== null;
    }

    /**
     * Duración viva del intervalo de pausa abierto respecto a un instante de referencia.
     *
     * Alimenta dos lecturas del módulo: el reloj contractual visualmente congelado
     * (RF-03.2) y el cómputo del desplazamiento comercial de SLA (RF-03.3). Sin pausa abierta
     * devuelve 0 y nunca un valor negativo, ni siquiera si la referencia es anterior
     * al inicio de la pausa (relojes desincronizados).
     */
    public function currentPauseDurationSeconds(DateTimeImmutable $reference): int
    {
        if (!$this->isPaused()) {
            return 0;
        }

        $pauseStartedAt = strtotime((string)$this->pausedAt);
        if ($pauseStartedAt === false) {
            return 0;
        }

        return max(0, $reference->getTimestamp() - $pauseStartedAt);
    }

    /**
     * Declara la pausa por bloqueo imputable a la sede y devuelve una NUEVA instancia
     * (RF-01.1, RF-01.2, RF-01.3, RF-01.4).
     *
     * Reglas que muerde este método:
     * 1. La transición debe ser legal según `IncidentStatus::canTransitionTo()`:
     *    sólo se pausa desde `ASSIGNED`, `IN_PROGRESS`, `PENDING_PARTS` o `REOPENED`,
     *    lo que además impide una doble pausa (PENDING_INFO -> PENDING_INFO).
     * 2. La justificación debe contener al menos 20 caracteres reales medidos con
     *    `mb_strlen()` sobre el texto recortado (Art. V.1).
     *
     * La instancia receptora no muta: el estado persistido sólo cambia cuando el
     * repositorio graba el resultado (T-PAUSE-05).
     *
     * @throws InvalidTransitionException si el estado de origen no admite la pausa.
     * @throws InvalidArgumentException si la justificación no alcanza el mínimo legal.
     */
    public function pausePendingInfo(
        IncidentPauseReasonCategory $reasonCategory,
        string $reasonText,
        ?DateTimeImmutable $pausedAt = null
    ): self {
        if (!$this->status->canTransitionTo(IncidentStatus::PENDING_INFO)) {
            throw new InvalidTransitionException(
                sprintf(
                    'No es legal pausar a "Pendiente de Información" desde el estado %s.',
                    $this->status->value
                ),
                $this->status,
                IncidentStatus::PENDING_INFO
            );
        }

        $normalizedReason = trim($reasonText);
        if (mb_strlen($normalizedReason) < self::MIN_PAUSE_REASON_LENGTH) {
            throw new InvalidArgumentException(sprintf(
                'La justificación de la pausa debe contener al menos %d caracteres reales; se recibieron %d.',
                self::MIN_PAUSE_REASON_LENGTH,
                mb_strlen($normalizedReason)
            ));
        }

        $clone = clone $this;
        $clone->status = IncidentStatus::PENDING_INFO;
        $clone->pendingInfoReasonCategory = $reasonCategory;
        $clone->pendingInfoReasonText = $normalizedReason;
        // Instante **anclado** (con su desfase), no una pared desnuda: `paused_at` es `timestamptz` y el
        // motor interpreta en la zona de su sesión (UTC) un `'Y-m-d H:i:s'` sin zona, de modo que la
        // marca del intervalo quedaba el huso entero por delante del instante que el servicio declaró y
        // la espera de sede se medía con dos horas de menos (Contrato del Reloj Operativo, §2).
        $clone->pausedAt = ($pausedAt ?? new DateTimeImmutable())->format('Y-m-d\TH:i:sP');

        return $clone;
    }

    /**
     * Cierra el intervalo de pausa vivo, acumula su duración y reingresa el ticket
     * al flujo operativo (RF-02.3, RF-04.1, RF-06.2).
     *
     * El destino sólo puede ser `IN_PROGRESS` (técnico in situ o reanudación en
     * caliente), `ASSIGNED` (la respuesta llega tarde o el ticket fue reasignado) o
     * `REGISTERED` (el ticket no tiene técnico responsable y reingresa a la cola de
     * asignación); `RESOLVED` queda expresamente prohibido (RF-06.2, Art. V.1).
     *
     * **Verdad de la responsabilidad (cierre de F-5, §6.4 de la spec).** La reanudación
     * no puede dejar el expediente en un estado que afirme un responsable inexistente:
     * `ASSIGNED` e `IN_PROGRESS` exigen técnico asignado, y sin él la única reentrada
     * legal es `REGISTERED`, que es el estado que leen la bandeja de asignación y el
     * vacío de responsabilidad. En el sentido inverso, un expediente con técnico tampoco
     * puede disfrazarse de `REGISTERED`: la reanudación debe devolverlo a la operación
     * (`IN_PROGRESS`/`ASSIGNED`).
     *
     * No desplaza `sla_target_at`: el desplazamiento por segundos naturales vive en
     * `IncidentPauseService` (T-PAUSE-06), que encadena este método con
     * `shiftSlaTarget()`. La causa y el texto de la pausa
     * se conservan como último bloqueo conocido; la auditoría inmutable de cada
     * intervalo la graba el repositorio en `incident_history` (Art. III).
     *
     * @throws InvalidTransitionException si no hay pausa abierta o el destino no es legal.
     */
    public function resumePendingInfo(
        IncidentStatus $targetStatus,
        ?DateTimeImmutable $resumedAt = null
    ): self {
        $resumedMoment = $resumedAt ?? new DateTimeImmutable();

        if (!$this->isPaused()) {
            throw new InvalidTransitionException(
                'La incidencia no tiene ninguna pausa abierta que reanudar.',
                $this->status,
                $targetStatus
            );
        }

        $allowedTargets = [
            IncidentStatus::IN_PROGRESS,
            IncidentStatus::ASSIGNED,
            IncidentStatus::REGISTERED,
        ];

        if (!$this->status->canTransitionTo($targetStatus)
            || !in_array($targetStatus, $allowedTargets, true)
        ) {
            throw new InvalidTransitionException(
                sprintf(
                    'La reanudación sólo admite los estados %s, %s o %s; se solicitó %s.',
                    IncidentStatus::IN_PROGRESS->value,
                    IncidentStatus::ASSIGNED->value,
                    IncidentStatus::REGISTERED->value,
                    $targetStatus->value
                ),
                $this->status,
                $targetStatus
            );
        }

        // La responsabilidad viaja con la verdad: sin técnico no se puede afirmar
        // «Asignada» ni «En curso»; con técnico no se puede disfrazar de «Registrada».
        if ($this->assignedTechnicianId === null
            && in_array($targetStatus, [IncidentStatus::IN_PROGRESS, IncidentStatus::ASSIGNED], true)
        ) {
            throw new InvalidTransitionException(
                sprintf(
                    'Un expediente sin técnico responsable no puede reanudarse a %s: sólo puede reingresar a %s hasta que exista una asignación formal (§6.4).',
                    $targetStatus->value,
                    IncidentStatus::REGISTERED->value
                ),
                $this->status,
                $targetStatus
            );
        }

        if ($this->assignedTechnicianId !== null && $targetStatus === IncidentStatus::REGISTERED) {
            throw new InvalidTransitionException(
                sprintf(
                    'Un expediente con técnico responsable no puede reingresar a %s: la reanudación debe devolverlo a %s o %s.',
                    IncidentStatus::REGISTERED->value,
                    IncidentStatus::IN_PROGRESS->value,
                    IncidentStatus::ASSIGNED->value
                ),
                $this->status,
                $targetStatus
            );
        }

        $clone = clone $this;
        $clone->status = $targetStatus;
        $clone->totalPendingInfoSeconds += $this->currentPauseDurationSeconds($resumedMoment);
        $clone->pausedAt = null;

        return $clone;
    }

    /**
     * Registra la nueva fecha límite contractual de SLA (RF-03.3).
     *
     * Este método es un mero grabador del resultado: el desplazamiento en ventana
     * comercial (08:00 a 18:00, lunes a viernes, saltando noches y fines de semana)
     * lo calcula el Algoritmo 3 en `IncidentPauseService` (T-PAUSE-06), que es quien
     * conoce la sede y su calendario. Se permite fijar la fecha aunque el ticket no
     * tuviera ninguna previa, para los tickets sin SLA contractual calculado.
     *
     * La marca se graba **anclada** (con el desfase de la zona en que el calendario la resolvió): una
     * pared sin zona obligaba al motor a interpretarla en la suya, así que el vencimiento persistido no
     * era el que el calendario de la sede había calculado y cada nuevo desplazamiento partía de una hora
     * ya contaminada. El calendario comercial vuelve a la zona operativa antes de razonar, de modo que el
     * viaje es ida y vuelta sobre el mismo instante (Contrato del Reloj Operativo, §2 y §3).
     */
    public function shiftSlaTarget(DateTimeImmutable $newSlaTargetAt): self
    {
        $clone = clone $this;
        $clone->slaTargetAt = $newSlaTargetAt->format('Y-m-d\TH:i:sP');

        return $clone;
    }

    /**
     * Recalcula el objetivo y su vencimiento sin tocar el perfil sellado (C4).
     *
     * La operación es inmutable: devuelve una nueva instancia con el objetivo
     * de la matriz y la marca anclada que el repositorio persistirá. El perfil
     * de la sede permanece intacto por mandato del Art. III.3.
     *
     * @throws InvalidArgumentException si el objetivo no pertenece a la matriz RF-01.
     */
    public function withRecalculatedSlaTarget(int $slaTargetMinutes, DateTimeImmutable $slaTargetAt): self
    {
        if (!in_array($slaTargetMinutes, self::VALID_SLA_TARGET_MINUTES, true)) {
            throw new InvalidArgumentException(
                'El objetivo de SLA debe ser uno de los cinco valores de la matriz RF-01: 240, 360, 480, 720 o 1440 minutos.'
            );
        }

        $clone = clone $this;
        $clone->slaTargetMinutes = $slaTargetMinutes;
        $clone->slaTargetAt = $slaTargetAt->format('Y-m-d\TH:i:sP');

        return $clone;
    }

    public function isCancelled(): bool
    {
        return $this->status === IncidentStatus::CANCELLED;
    }

    /**
     * Valida si el ticket se encuentra dentro de la ventana de garantía legal (48 horas tras resolución).
     *
     * @param int $hours Ventana en horas (por defecto 48 según Art. V Constitución).
     * @return bool
     */
    public function isInWarranty(int $hours = 48): bool
    {
        if ($this->status !== IncidentStatus::RESOLVED || $this->resolvedAt === null) {
            return false;
        }

        $resolvedTime = strtotime($this->resolvedAt);
        if ($resolvedTime === false) {
            return false;
        }

        $now = time();
        $diffSeconds = $now - $resolvedTime;

        // La marca puede adelantar unos segundos al reloj de PHP (deriva de
        // contenedor); se tolera esa franja y se rechaza un futuro real.
        return $diffSeconds >= -self::CLOCK_SKEW_TOLERANCE_SECONDS
            && $diffSeconds <= ($hours * 3600);
    }

    /**
     * Proyección genérica del expediente, de mínimo privilegio.
     *
     * El nivel de despacho, el motivo de Nivel 1 y el rastro de escalado NO se
     * publican aquí (`QA-CONST-03`, Art. V.4): la Sede y el canal público QR
     * serializan esta vista y jamás deben verlos. Los consumidores internos
     * autorizados los leen por sus getters y los exponen solo en su propia
     * proyección.
     *
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'id' => $this->id,
            'ticket_code' => $this->ticketCode,
            'machine_id' => $this->machineId,
            'location_id' => $this->locationId,
            'assigned_technician_id' => $this->assignedTechnicianId,
            'reporter_name' => $this->reporterName,
            'reporter_phone' => $this->reporterPhone,
            'reporter_email' => $this->reporterEmail,
            'category' => $this->category->value,
            'category_label' => $this->category->label(),
            'description' => $this->description,
            'retained_money_amount' => $this->retainedMoneyAmount,
            'photo_path' => $this->photoPath,
            'urgency' => $this->urgency->value,
            'urgency_label' => $this->urgency->label(),
            'urgency_color' => $this->urgency->color(),
            'status' => $this->status->value,
            'status_label' => $this->status->label(),
            'assigned_at' => $this->assignedAt,
            'started_at' => $this->startedAt,
            'pending_parts_reason' => $this->pendingPartsReason,
            'resolution_diagnosis' => $this->resolutionDiagnosis,
            'resolution_action' => $this->resolutionAction,
            'resolved_at' => $this->resolvedAt,
            'reopen_reason' => $this->reopenReason,
            'reopened_at' => $this->reopenedAt,
            'closed_at' => $this->closedAt,
            'cancellation_reason' => $this->cancellationReason,
            'cancelled_at' => $this->cancelledAt,
            'is_active_ticket' => $this->isActiveTicket,
            'is_active' => $this->isActive(),
            'is_in_warranty' => $this->isInWarranty(),
            'pending_info_reason_category' => $this->pendingInfoReasonCategory?->value,
            'pending_info_reason_category_label' => $this->pendingInfoReasonCategory?->label(),
            'pending_info_reason_text' => $this->pendingInfoReasonText,
            'paused_at' => $this->pausedAt,
            'is_paused' => $this->isPaused(),
            'total_pending_info_seconds' => $this->totalPendingInfoSeconds,
            'sla_target_at' => $this->slaTargetAt,
            'sla_tier_snapshot' => $this->slaTierSnapshot->value,
            'sla_tier_label' => $this->slaTierSnapshot->label(),
            'sla_target_minutes' => $this->slaTargetMinutes,
            'sla_target_hours' => $this->getSlaTargetHours(),
            'cycle_started_at' => $this->cycleStartedAt,
            'cold_alert_sent_at' => $this->coldAlertSentAt,
            'sla_2h_alert_sent_at' => $this->sla2hAlertSentAt,
            'sla_3h_alert_sent_at' => $this->sla3hAlertSentAt,
            'opportunistic_mode' => $this->opportunisticMode?->value,
            'opportunistic_mode_label' => $this->opportunisticMode?->label(),
            'opportunistic_origin_reason' => $this->opportunisticOriginReason?->value,
            'opportunistic_origin_label' => $this->opportunisticOriginReason?->label(),
            'opportunistic_informant_name' => $this->opportunisticInformantName,
            'chronic_predecessor_incident_id' => $this->chronicPredecessorIncidentId,
            'is_opportunistic' => $this->isOpportunistic(),
            'created_at' => $this->createdAt,
            'updated_at' => $this->updatedAt,
            'deleted_at' => $this->deletedAt,
            // Campos de visualización joined
            'machine_code' => $this->machineCode,
            'machine_model' => $this->machineModel,
            'machine_type' => $this->machineType,
            'floor_wing' => $this->machineFloorWing,
            'location_name' => $this->locationName,
            'location_site_code' => $this->locationSiteCode,
            'technician_name' => $this->technicianName,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function jsonSerialize(): array
    {
        return $this->toArray();
    }

    public function offsetExists(mixed $offset): bool
    {
        return array_key_exists((string)$offset, $this->toArray());
    }

    public function offsetGet(mixed $offset): mixed
    {
        $arr = $this->toArray();
        return $arr[(string)$offset] ?? null;
    }

    public function offsetSet(mixed $offset, mixed $value): void
    {
        // Inmutable
    }

    public function offsetUnset(mixed $offset): void
    {
        // Inmutable
    }
}
