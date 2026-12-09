<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Exception;

use DomainException;
use Throwable;

/**
 * BatchRecallForbiddenException
 *
 * Rechazo de rol o de perímetro de la retirada sanitaria (Módulo 41, RF-08,
 * Art. V.4).
 *
 * Es la respuesta `403 Forbidden` cuando el dato existe y la operación es
 * formalmente válida, pero el actor no puede ejecutarla: Coordinación es el
 * único rol que abre, cierra o cancela campañas; el Reponedor solo opera su
 * perímetro y su furgoneta; el Técnico solo máquinas de su ámbito. La primacía
 * sanitaria es un conflicto de estado (`409`) y no vive aquí.
 *
 * Dogma Vanilla: PHP 8.2+ puro, excepción de dominio sin dependencias.
 * Dualismo Lingüístico: código en inglés, mensajes en castellano.
 */
final class BatchRecallForbiddenException extends DomainException
{
    public const HTTP_STATUS = 403;
    public const ERROR_CODE = 'BATCH_RECALL_FORBIDDEN';

    public const COORDINATOR_ROLE_REQUIRED = 'COORDINATOR_ROLE_REQUIRED';
    public const RESTOCKER_ROLE_REQUIRED = 'RESTOCKER_ROLE_REQUIRED';
    public const TECHNICIAN_ROLE_REQUIRED = 'TECHNICIAN_ROLE_REQUIRED';
    public const MACHINE_OUTSIDE_RESTOCKER_ZONES = 'MACHINE_OUTSIDE_RESTOCKER_ZONES';
    public const TARGET_OF_ANOTHER_RESTOCKER = 'TARGET_OF_ANOTHER_RESTOCKER';
    public const RECALL_ACCESS_FORBIDDEN = 'RECALL_ACCESS_FORBIDDEN';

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
            sprintf('Solo un usuario COORDINATOR puede abrir, cerrar o cancelar campañas de retirada; se recibió «%s».', $role),
            self::COORDINATOR_ROLE_REQUIRED,
            ['role' => $role],
            'role'
        );
    }

    public static function restockerRequired(string $role): self
    {
        return new self(
            sprintf('Solo un usuario RESTOCKER puede ejecutar la retirada de su furgoneta; se recibió «%s».', $role),
            self::RESTOCKER_ROLE_REQUIRED,
            ['role' => $role],
            'role'
        );
    }

    public static function technicianRequired(string $role): self
    {
        return new self(
            sprintf('La retirada de esta máquina exige un TECHNICIAN; se recibió «%s» (QA-1).', $role),
            self::TECHNICIAN_ROLE_REQUIRED,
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

    public static function targetOfAnotherRestocker(int $restockerId): self
    {
        return new self(
            sprintf('El objetivo pertenece a la furgoneta del reponedor %d: fuera del perímetro del actor (403).', $restockerId),
            self::TARGET_OF_ANOTHER_RESTOCKER,
            ['restocker_id' => $restockerId],
            'restocker_id'
        );
    }

    /**
     * @param array<string, mixed> $details
     */
    public static function accessForbidden(string $message, array $details = []): self
    {
        return new self($message, self::RECALL_ACCESS_FORBIDDEN, $details);
    }
}
