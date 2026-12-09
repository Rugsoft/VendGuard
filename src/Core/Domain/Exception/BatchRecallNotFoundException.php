<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Exception;

use DomainException;

/**
 * BatchRecallNotFoundException
 *
 * La campaña de retirada solicitada no existe (Módulo 41, RF-02/RF-07,
 * HTTP 404, `BATCH_RECALL_NOT_FOUND`).
 *
 * No se inventa una campaña vacía para continuar: el cierre, la cancelación, el
 * detalle, el informe A4 y el CSV exigen un expediente real. El controlador
 * traduce esta excepción a `404` sin filtrar datos internos.
 *
 * Dogma Vanilla: PHP 8.2+ puro, excepción de dominio sin dependencias.
 * Dualismo Lingüístico: código en inglés, mensajes en castellano.
 */
final class BatchRecallNotFoundException extends DomainException
{
    public const HTTP_STATUS = 404;
    public const ERROR_CODE = 'BATCH_RECALL_NOT_FOUND';

    private int $campaignId;

    public function __construct(int $campaignId)
    {
        $this->campaignId = $campaignId;
        parent::__construct(
            sprintf('No existe la campaña de retirada sanitaria %d.', $campaignId),
            self::HTTP_STATUS
        );
    }

    public function getErrorCode(): string
    {
        return self::ERROR_CODE;
    }

    public function getHttpStatusCode(): int
    {
        return self::HTTP_STATUS;
    }

    public function getCampaignId(): int
    {
        return $this->campaignId;
    }
}
