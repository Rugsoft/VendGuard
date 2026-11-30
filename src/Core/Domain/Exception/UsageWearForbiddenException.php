<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Exception;

use DomainException;
use Throwable;

/**
 * UsageWearForbiddenException
 *
 * Rechazo de rol o de perímetro en el mantenimiento por desgaste (Módulo 40,
 * RF-02, RF-05, RF-08, QA-5, Art. V.4).
 *
 * Es la respuesta `403 Forbidden` cuando el dato existe y la operación es
 * formalmente válida, pero el actor no puede ejecutarla: solo Coordinación
 * gestiona reglas, reseteo manual, anulación y emisión/cancelación; el Técnico
 * queda limitado a sus órdenes y zonas; el Reponedor solo captura lecturas en
 * máquinas de sus zonas operativas vigentes. La primacía sanitaria es un
 * conflicto de estado (`409`) y no vive aquí.
 *
 * Dogma Vanilla: PHP 8.2+ puro, excepción de dominio sin dependencias.
 * Dualismo Lingüístico: código en inglés, mensajes en castellano.
 */
final class UsageWearForbiddenException extends DomainException
{
    public const HTTP_STATUS = 403;
    public const ERROR_CODE = 'USAGE_WEAR_FORBIDDEN';

    public const COORDINATOR_ROLE_REQUIRED = 'COORDINATOR_ROLE_REQUIRED';
    public const TECHNICIAN_ROLE_REQUIRED = 'TECHNICIAN_ROLE_REQUIRED';
    public const RESTOCKER_ROLE_REQUIRED = 'RESTOCKER_ROLE_REQUIRED';
    public const MACHINE_OUTSIDE_RESTOCKER_ZONES = 'MACHINE_OUTSIDE_RESTOCKER_ZONES';
    public const MACHINE_OUTSIDE_TECHNICIAN_SCOPE = 'MACHINE_OUTSIDE_TECHNICIAN_SCOPE';
    public const WEAR_ACCESS_FORBIDDEN = 'WEAR_ACCESS_FORBIDDEN';

    private string $errorCode;

    private int $httpStatusCode;

    private ?string $field;

    /** @var array<string, mixed> */
    private array $details;

    /**
     * @param array<string, mixed> $details Contexto del rechazo, nunca secretos.
     */
    public function __construct(
        string $message,
        string $errorCode = self::ERROR_CODE,
        array $details = [],
        ?string $field = null,
        int $httpStatusCode = self::HTTP_STATUS,
        ?Throwable $previous = null
    ) {
        parent::__construct($message, $httpStatusCode, $previous);
        $this->errorCode = $errorCode;
        $this->httpStatusCode = $httpStatusCode;
        $this->field = $field;
        $this->details = $details;
    }

    public function getErrorCode(): string
    {
        return $this->errorCode;
    }

    public function getHttpStatusCode(): int
    {
        return $this->httpStatusCode;
    }

    public function getField(): ?string
    {
        return $this->field;
    }

    /**
     * @return array<string, mixed>
     */
    public function getDetails(): array
    {
        return $this->details;
    }

    public static function coordinatorRequired(string $role): self
    {
        return new self(
            sprintf('Solo un usuario COORDINATOR puede gestionar el catálogo y el gobierno del desgaste; se recibió «%s».', $role),
            self::COORDINATOR_ROLE_REQUIRED,
            ['role' => $role],
            'role'
        );
    }

    public static function technicianRequired(string $role): self
    {
        return new self(
            sprintf('Solo un usuario TECHNICIAN puede ejecutar órdenes USAGE_WEAR; se recibió «%s».', $role),
            self::TECHNICIAN_ROLE_REQUIRED,
            ['role' => $role],
            'role'
        );
    }

    public static function restockerRequired(string $role): self
    {
        return new self(
            sprintf('Solo un usuario RESTOCKER puede registrar esta lectura manual de contador; se recibió «%s».', $role),
            self::RESTOCKER_ROLE_REQUIRED,
            ['role' => $role],
            'role'
        );
    }

    public static function machineOutsideRestockerZones(int $machineId): self
    {
        return new self(
            sprintf('La máquina %d no pertenece a las zonas operativas vigentes del Reponedor (403).', $machineId),
            self::MACHINE_OUTSIDE_RESTOCKER_ZONES,
            ['machine_id' => $machineId],
            'machine_id'
        );
    }

    public static function machineOutsideTechnicianScope(int $machineId, int $technicianId): self
    {
        return new self(
            sprintf(
                'La máquina %d queda fuera del perímetro del Técnico %d (sin intervención ni cobertura de zona).',
                $machineId,
                $technicianId
            ),
            self::MACHINE_OUTSIDE_TECHNICIAN_SCOPE,
            ['machine_id' => $machineId, 'technician_id' => $technicianId],
            'machine_id'
        );
    }

    /**
     * @param array<string, mixed> $details
     */
    public static function accessForbidden(string $message, array $details = []): self
    {
        return new self($message, self::WEAR_ACCESS_FORBIDDEN, $details);
    }
}
