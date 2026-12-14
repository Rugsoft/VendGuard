<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Exception;

use DomainException;

/**
 * SiteServiceSheetException
 *
 * La lectura del albarán A4 de una incidencia terminada no puede completarse
 * (Módulo 43; `RF-03.1`, `C4`, `C5`, `Q1`).
 *
 * Los cinco rechazos comparten forma —código de contrato y estado HTTP— pero no
 * significado: `404 INCIDENT_NOT_FOUND` dice que el expediente no existe,
 * `403 SITE_MISMATCH` que existe pero es de otra sede, `422
 * SERVICE_SHEET_NOT_AVAILABLE_L1` que lo atendió reposición y no genera albarán
 * técnico, `404 SERVICE_SHEET_NOT_FOUND` que la hoja pedida no pertenece al
 * expediente y `422 SERVICE_SHEET_NOT_AVAILABLE` que la incidencia sigue activa
 * sin hoja previa o está cancelada.
 *
 * El controlador no decide nada: lee `getErrorCode()` y `getHttpStatusCode()`.
 * La precedencia del contrato la impone el orden en que el servicio invoca
 * estas factorías, no el orden de este fichero.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
class SiteServiceSheetException extends DomainException
{
    /** El expediente no existe o está borrado lógicamente (404). */
    public const INCIDENT_NOT_FOUND_CODE = 'INCIDENT_NOT_FOUND';

    /** El expediente pertenece a otra sede (403). */
    public const SITE_MISMATCH_CODE = 'SITE_MISMATCH';

    /** Lo atendió reposición: no hay albarán técnico A4 (422). */
    public const NOT_AVAILABLE_L1_CODE = 'SERVICE_SHEET_NOT_AVAILABLE_L1';

    /** El expediente no admite lectura de albarán (422). */
    public const NOT_AVAILABLE_CODE = 'SERVICE_SHEET_NOT_AVAILABLE';

    /** La hoja pedida no pertenece al expediente (404). */
    public const SHEET_NOT_FOUND_CODE = 'SERVICE_SHEET_NOT_FOUND';

    private const NOT_FOUND_HTTP_STATUS = 404;
    private const FORBIDDEN_HTTP_STATUS = 403;
    private const UNPROCESSABLE_HTTP_STATUS = 422;

    public function __construct(
        string $message,
        private readonly string $errorCode,
        private readonly int $httpStatusCode
    ) {
        parent::__construct($message);
    }

    public function getErrorCode(): string
    {
        return $this->errorCode;
    }

    public function getHttpStatusCode(): int
    {
        return $this->httpStatusCode;
    }

    /**
     * El expediente indicado no existe o tiene baja lógica.
     */
    public static function incidentNotFound(): self
    {
        return new self(
            'La incidencia solicitada no existe.',
            self::INCIDENT_NOT_FOUND_CODE,
            self::NOT_FOUND_HTTP_STATUS
        );
    }

    /**
     * El expediente existe pero no pertenece a la sede autenticada.
     */
    public static function siteMismatch(): self
    {
        return new self(
            'La incidencia no pertenece a su sede.',
            self::SITE_MISMATCH_CODE,
            self::FORBIDDEN_HTTP_STATUS
        );
    }

    /**
     * Lo atendió el servicio de reposición y no existe albarán técnico que leer.
     */
    public static function notAvailableLevel1(): self
    {
        return new self(
            'Esta incidencia la atendió el servicio de reposición y no genera albarán técnico.',
            self::NOT_AVAILABLE_L1_CODE,
            self::UNPROCESSABLE_HTTP_STATUS
        );
    }

    /**
     * La hoja solicitada no pertenece al expediente.
     */
    public static function sheetNotFound(): self
    {
        return new self(
            'La hoja de servicio solicitada no pertenece a esta incidencia.',
            self::SHEET_NOT_FOUND_CODE,
            self::NOT_FOUND_HTTP_STATUS
        );
    }

    /**
     * La incidencia está cancelada o sigue activa sin ninguna hoja previa.
     */
    public static function notAvailable(): self
    {
        return new self(
            'La incidencia no tiene un albarán de servicio consultable.',
            self::NOT_AVAILABLE_CODE,
            self::UNPROCESSABLE_HTTP_STATUS
        );
    }
}
