<?php

declare(strict_types=1);

namespace VendGuard\Application\Service;

use VendGuard\Core\Domain\Exception\MachineNotFoundException;
use VendGuard\Core\Domain\Model\Incident;
use VendGuard\Core\Domain\Model\Location;
use VendGuard\Core\Domain\Model\Machine;
use VendGuard\Core\Domain\Repository\IncidentRepositoryInterface;
use VendGuard\Core\Domain\Repository\LocationRepositoryInterface;
use VendGuard\Core\Domain\Repository\MachineRepositoryInterface;
use VendGuard\Core\Domain\Repository\PreventiveSettingsRepositoryInterface;
use VendGuard\Core\Domain\ValueObject\IncidentStatus;
use VendGuard\Infrastructure\Repository\PdoIncidentRepository;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoMachineRepository;
use VendGuard\Infrastructure\Repository\PdoPreventiveSettingsRepository;

/**
 * QrScanService
 * 
 * Servicio de Aplicación para la resolución de accesos mediante escaneo de código QR.
 * Valida la existencia de la máquina en el parque activo, resuelve su sede física real
 * vigente de forma transparente (EARS 5.1), y determina el modo operativo adecuado:
 * 
 * 1. CAN_REPORT: Máquina limpia lista para nuevo aviso (con alerta de frío si es perecedera).
 * 2. ACTIVE_INCIDENT: Aviso activo preexistente con blindaje estricto de privacidad (Art. V.4).
 * 3. UNDER_WARRANTY: Avería resuelta dentro de la ventana legal de garantía de 48h (EARS 4.3).
 * 4. SANITARY_QUARANTINE: Máquina en cuarentena sanitaria por rotura térmica/falta grave (Art. II).
 * 5. SEASONAL_PAUSE: Máquina en vaciado o pausa vacacional sin servicio (EARS 7.3).
 * 6. MachineNotFoundException (404): Si la máquina no existe o está dada de baja (EARS 5.2).
 * 
 * Cumple con Dogma Vanilla y los Artículos II, IV y V de la Constitución de VendGuard.
 */
class QrScanService
{
    /**
     * Distintivo literal del distintivo de riesgo térmico que RF-03.5.1 manda
     * exhibir en el escaneo QR público de una máquina en cuarentena sanitaria.
     *
     * El texto es contrato, no copy decorativo: el portal de sede pinta el mismo
     * rótulo sobre la tarjeta de la máquina y las aserciones lo anclan al literal
     * de la especificación en ambos canales, de modo que una divergencia de copy
     * entre servidor y ciudadano rompa la batería en lugar de pasar desapercibida.
     */
    public const THERMAL_RISK_BADGE_LABEL = 'Riesgo térmico: máquina en cuarentena preventiva';

    private MachineRepositoryInterface $machineRepo;
    private LocationRepositoryInterface $locationRepo;
    private IncidentRepositoryInterface $incidentRepo;
    private ?PreventiveSettingsRepositoryInterface $settingsRepo;

    public function __construct(
        ?MachineRepositoryInterface $machineRepo = null,
        ?LocationRepositoryInterface $locationRepo = null,
        ?IncidentRepositoryInterface $incidentRepo = null,
        ?PreventiveSettingsRepositoryInterface $settingsRepo = null
    ) {
        $this->machineRepo = $machineRepo ?? new PdoMachineRepository();
        $this->locationRepo = $locationRepo ?? new PdoLocationRepository();
        $this->incidentRepo = $incidentRepo ?? new PdoIncidentRepository();
        $this->settingsRepo = $settingsRepo;
    }

    private function getSettingsRepo(): ?PreventiveSettingsRepositoryInterface
    {
        if ($this->settingsRepo !== null) {
            return $this->settingsRepo;
        }

        try {
            return new PdoPreventiveSettingsRepository();
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * Resuelve el contexto completo de una máquina escaneada a partir de su código visible.
     *
     * @param string $machineCode Código alfanumérico visible rotulado en la máquina (ej: 'VEND-0101').
     * @param string|null $siteCode Código de sede opcional recibido en la URL (para detección de reubicación).
     * @return array<string, mixed> Estructura estandarizada con status_mode, datos de máquina, sede e incidencia.
     * @throws MachineNotFoundException Si la máquina no existe, está inactiva o su sede está dada de baja.
     */
    public function resolve(string $machineCode, ?string $siteCode = null): array
    {
        $cleanMachineCode = strtoupper(trim($machineCode));
        if ($cleanMachineCode === '') {
            throw new MachineNotFoundException();
        }

        // 1. Localizar la máquina en el repositorio (incluyendo inactivas/dadas de baja para respuesta informativa RF-04)
        $machine = $this->machineRepo->findByCode($cleanMachineCode, withIncident: true, allowDeleted: true);
        if ($machine === null) {
            throw new MachineNotFoundException();
        }

        // Si la máquina está dada de baja o inactiva (RF-04, EARS 2.12)
        if (!$machine->isActive()) {
            $location = $this->locationRepo->findById($machine->getLocationId());
            return $this->buildInactiveMachineResponse($machine, $location);
        }

        // 2. Resolver la sede física real vigente (EARS 5.1: Transparente ante reubicaciones)
        $location = $this->locationRepo->findById($machine->getLocationId());
        if ($location === null || !$location->isActive()) {
            return $this->buildInactiveMachineResponse($machine, $location);
        }

        // 2.5. Comprobar Modos Preventivos Especiales: Cuarentena Sanitaria y Pausa Estacional (RF-PREV-01, EARS 7.3)
        $settingsRepo = $this->getSettingsRepo();
        if ($settingsRepo !== null) {
            $settings = $settingsRepo->getMachineSettings($machine->getId());
            if ($settings !== null) {
                // Caso A: Máquina en Cuarentena Sanitaria (Art. II Constitución)
                if (($settings['sanitary_status'] ?? '') === 'QUARANTINE') {
                    $activeIncident = $this->incidentRepo->findActiveByMachineId($machine->getId());
                    return $this->buildSanitaryQuarantineResponse($machine, $location, $activeIncident);
                }

                // Caso B: Máquina en Pausa Estacional / Vaciado Sanitario Programado
                if (!empty($settings['is_seasonal_pause']) || ($settings['sanitary_status'] ?? '') === 'SEASONAL_PAUSE') {
                    return $this->buildSeasonalPauseResponse($machine, $location);
                }
            }
        }

        // 3. Inspeccionar el estado de incidencias vinculadas
        // A) Buscar aviso en curso activo
        $activeIncident = $this->incidentRepo->findActiveByMachineId($machine->getId());

        if ($activeIncident !== null) {
            $status = $activeIncident->getStatus();

            // Si está resuelta, evaluar periodo de garantía de 48 horas (EARS 4.3)
            if ($status->isResolved()) {
                if ($activeIncident->isInWarranty(48)) {
                    return $this->buildUnderWarrantyResponse($machine, $location, $activeIncident);
                }
                // Si la garantía venció, la máquina se considera limpia
                return $this->buildCanReportResponse($machine, $location);
            }

            // Si es un estado terminal (CLOSED o CANCELLED), la máquina está limpia (EARS 4.4)
            if ($status->isTerminal()) {
                return $this->buildCanReportResponse($machine, $location);
            }

            // Avería activa en curso: Blindaje estricto de privacidad del Artículo V.4
            return $this->buildActiveIncidentResponse($machine, $location, $activeIncident);
        }

        // B) Si no hay ticket activo, verificar si existe una avería resuelta recientemente en garantía
        $resolvedIncident = $this->incidentRepo->findActiveOrResolvedByMachineId($machine->getId());
        if ($resolvedIncident !== null && $resolvedIncident->getStatus()->isResolved() && $resolvedIncident->isInWarranty(48)) {
            return $this->buildUnderWarrantyResponse($machine, $location, $resolvedIncident);
        }

        // C) Máquina limpia sin avisos en curso: lista para emitir nuevo reporte (EARS 3.1)
        return $this->buildCanReportResponse($machine, $location);
    }

    /**
     * Teléfono público de asistencia de una sede para la pantalla de máquina no identificada
     * (EARS-03.4). Devuelve null si no llega código de sede o la sede no tiene teléfono.
     */
    public function contactPhoneForSite(?string $siteCode): ?string
    {
        $cleanSiteCode = $siteCode !== null ? strtoupper(trim($siteCode)) : '';
        if ($cleanSiteCode === '') {
            return null;
        }

        $location = $this->locationRepo->findBySiteCode($cleanSiteCode);
        $phone = $location !== null ? trim((string) $location->getContactPhone()) : '';

        return $phone !== '' ? $phone : null;
    }

    /**
     * Construye la respuesta para máquinas inactivas o retiradas del parque (RF-04, EARS 2.12).
     */
    private function buildInactiveMachineResponse(Machine $machine, ?Location $location): array
    {
        return [
            'status_mode'        => 'INACTIVE',
            'status'             => 'INACTIVE',
            'is_active'          => false,
            'allow_reporting'    => false,
            'can_report'         => false,
            'code'               => $machine->getCode(),
            'model'              => $machine->getModel(),
            'machine_type_label' => $machine->getMachineType()->label(),
            'location_name'      => $location !== null ? $location->getName() : 'Sede no disponible',
            'message'            => 'Esta máquina de vending se encuentra temporalmente retirada o fuera de servicio. No es posible registrar nuevas incidencias sobre este dispositivo.',
            'machine'            => $this->formatMachineData($machine),
            'location'           => $location !== null ? $this->formatLocationData($location) : null,
            'active_incident'    => null,
        ];
    }

    /**
     * Construye la respuesta para el modo SANITARY_QUARANTINE (bloqueo cautelar sanitario Art. II).
     */
    private function buildSanitaryQuarantineResponse(Machine $machine, Location $location, ?Incident $activeIncident): array
    {
        $activeIncidentData = null;
        if ($activeIncident !== null) {
            $activeIncidentData = [
                'ticket_code' => $activeIncident->getTicketCode(),
                'status_label' => 'Intervención técnica prioritaria en curso',
            ];
        }

        return [
            'status_mode' => 'SANITARY_QUARANTINE',
            'machine' => [
                'id' => $machine->getId(),
                'code' => $machine->getCode(),
                'model' => $machine->getModel(),
                'machine_type' => $machine->getMachineType()->value,
                'floor_wing' => $machine->getFloorWing(),
                'is_perishable' => $machine->getMachineType()->isPerishable(),
            ],
            'location' => [
                'name' => $location->getName(),
            ],
            'alert' => [
                'title' => 'MÁQUINA FUERA DE SERVICIO POR CONTROL HIGIÉNICO-SANITARIO',
                'message' => 'Por imperativo del Artículo II de la Constitución (Seguridad Alimentaria), queda prohibida la adquisición y consumo de productos de esta unidad.',
                'severity' => 'CRITICAL_DANGER',
                // Distintivo literal de RF-03.5.1: el mismo rótulo que pinta la tarjeta
                // de la máquina en el portal de sede.
                'thermal_risk_label' => self::THERMAL_RISK_BADGE_LABEL,
            ],
            'can_report' => false,
            'active_incident' => $activeIncidentData,
        ];
    }

    /**
     * Construye la respuesta para el modo SEASONAL_PAUSE (pausa estacional programada).
     */
    private function buildSeasonalPauseResponse(Machine $machine, Location $location): array
    {
        return [
            'status_mode' => 'SEASONAL_PAUSE',
            'machine' => [
                'id' => $machine->getId(),
                'code' => $machine->getCode(),
                'model' => $machine->getModel(),
                'machine_type' => $machine->getMachineType()->value,
                'floor_wing' => $machine->getFloorWing(),
                'is_perishable' => $machine->getMachineType()->isPerishable(),
            ],
            'location' => [
                'name' => $location->getName(),
            ],
            'alert' => [
                'title' => 'DISPOSITIVO EN PAUSA ESTACIONAL PROGRAMADA',
                'message' => 'Esta máquina se encuentra vacía de productos perecederos por periodo vacacional. Reanudará el servicio tras revisión sanitaria previa.',
                'severity' => 'INFO',
            ],
            'can_report' => false,
        ];
    }

    /**
     * Construye la respuesta para el modo CAN_REPORT (formulario limpio de aviso).
     */
    private function buildCanReportResponse(Machine $machine, Location $location): array
    {
        return [
            'status_mode' => 'CAN_REPORT',
            'can_report' => true,
            'machine' => $this->formatMachineData($machine),
            'location' => $this->formatLocationData($location),
            'active_incident' => null,
        ];
    }

    /**
     * Construye la respuesta para el modo ACTIVE_INCIDENT aplicando el blindaje constitucional de privacidad.
     * 
     * Regla Constitucional de Oro (Art. V.4):
     * Los datos personales de técnicos, notas de taller, teléfonos privados y costes
     * son eliminados en origen de esta carga útil.
     */
    private function buildActiveIncidentResponse(Machine $machine, Location $location, Incident $incident): array
    {
        return [
            'status_mode' => 'ACTIVE_INCIDENT',
            'can_report' => false,
            'machine' => $this->formatMachineData($machine),
            'location' => $this->formatLocationData($location),
            'active_incident' => [
                'ticket_code' => $incident->getTicketCode(),
                'category' => $incident->getCategory()->value,
                'public_status' => $this->getPublicStatusCode($incident->getStatus()),
                'status_label' => $this->getPublicStatusLabel($incident->getStatus()),
                'reported_at' => $incident->getCreatedAt(),
            ],
        ];
    }

    /**
     * Construye la respuesta para el modo UNDER_WARRANTY (máquina recién reparada con opción de reapertura).
     */
    private function buildUnderWarrantyResponse(Machine $machine, Location $location, Incident $incident): array
    {
        $resolvedAt = $incident->getResolvedAt();
        $warrantyExpiresAt = null;

        if ($resolvedAt !== null) {
            $time = strtotime($resolvedAt);
            if ($time !== false) {
                $warrantyExpiresAt = gmdate('Y-m-d\TH:i:s\Z', $time + (48 * 3600));
            }
        }

        return [
            'status_mode' => 'UNDER_WARRANTY',
            'can_report' => false,
            'machine' => $this->formatMachineData($machine),
            'location' => $this->formatLocationData($location),
            'resolved_incident' => [
                'ticket_code' => $incident->getTicketCode(),
                'category' => $incident->getCategory()->value,
                'resolved_at' => $resolvedAt,
                'warranty_expires_at' => $warrantyExpiresAt,
            ],
        ];
    }

    /**
     * Formatea los datos identificativos y públicos de la máquina dispensadora.
     */
    private function formatMachineData(Machine $machine): array
    {
        $machineType = $machine->getMachineType();

        return [
            'id' => $machine->getId(),
            'code' => $machine->getCode(),
            'model' => $machine->getModel(),
            'machine_type' => $machineType->value,
            'floor_wing' => $machine->getFloorWing(),
            'is_perishable' => $machineType->isPerishable(),
            'notes' => $machine->getNotes(),
        ];
    }

    /**
     * Formatea los datos públicos de la sede física cliente.
     */
    private function formatLocationData(Location $location): array
    {
        return [
            'id' => $location->getId(),
            'site_code' => $location->getSiteCode(),
            'name' => $location->getName(),
            'contact_phone' => $location->getContactPhone() ?? '',
            'has_physical_reception' => $location->hasPhysicalReception(),
        ];
    }

    /**
     * Mapea un estado técnico a una etiqueta amigable y tranquilizadora para el consumidor final.
     *
     * `PENDING_INFO` no tiene etiqueta propia de pausa: para el ciudadano la avería está
     * «en proceso de atención técnica», sin motivos internos de bloqueo ni llaves ausentes
     * (RF-06.1, Art. V.4).
     */
    private function getPublicStatusLabel(IncidentStatus $status): string
    {
        return match ($status) {
            IncidentStatus::REGISTERED => 'Aviso registrado - En espera de asignación técnica',
            IncidentStatus::ASSIGNED => 'Técnico de guardia asignado en camino',
            IncidentStatus::IN_PROGRESS => 'Técnico interviniendo en la máquina',
            IncidentStatus::PENDING_PARTS => 'Aviso en espera de repuesto especializado',
            IncidentStatus::PENDING_INFO => 'En proceso de atención técnica',
            IncidentStatus::REOPENED => 'Incidencia reabierta en revisión técnica',
            default => 'Aviso en gestión por el servicio técnico',
        };
    }

    /**
     * Código público del estado del aviso (RF-06.1, Art. V.4).
     *
     * Todos los estados operativos viajan con su propio código, que el ciudadano puede leer
     * sin riesgo. La única excepción es la pausa por bloqueo de sede: `PENDING_INFO` se
     * neutraliza como «en curso» porque su nombre delata una espera interna de la operación
     * —acceso cerrado, llaves ausentes, discrepancias con el inmueble— que jamás debe
     * asomar al escaneo público del QR. Lo que el ciudadano necesita saber es que el aviso
     * está atendido, y eso es exactamente lo que declara este código.
     */
    private function getPublicStatusCode(IncidentStatus $status): string
    {
        return $status === IncidentStatus::PENDING_INFO
            ? IncidentStatus::IN_PROGRESS->value
            : $status->value;
    }
}
