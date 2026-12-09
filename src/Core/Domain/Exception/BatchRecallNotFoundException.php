<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Exception;

use DomainException;

/**
 * BatchRecallNotFoundException
 *
 * El recurso de la retirada solicitada no existe (Módulo 41, RF-02/RF-03/RF-04,
 * HTTP 404, `BATCH_RECALL_NOT_FOUND`).
 *
 * No se inventa una campaña, una máquina ni un objetivo vacío para continuar:
 * el cierre, la cancelación, el detalle, el informe A4, el CSV y la ejecución
 * exigen un recurso real. El controlador traduce esta excepción a `404` sin
 * filtrar datos internos.
 *
 * Dogma Vanilla: PHP 8.2+ puro, excepción de dominio sin dependencias.
 * Dualismo Lingüístico: código en inglés, mensajes en castellano.
 */
final class BatchRecallNotFoundException extends DomainException
{
    public const HTTP_STATUS = 404;
    public const ERROR_CODE = 'BATCH_RECALL_NOT_FOUND';

    private int $campaignId;

    private string $resource;

    private int $resourceId;

    public function __construct(int $campaignId, string $resource = 'campaign', ?int $resourceId = null)
    {
        $this->campaignId = $campaignId;
        $this->resource = strtolower(trim($resource));
        $this->resourceId = $resourceId ?? $campaignId;

        $message = match ($this->resource) {
            'machine' => sprintf('No existe la máquina %d de la retirada sanitaria.', $this->resourceId),
            'target' => sprintf('No existe el objetivo %d de la retirada sanitaria.', $this->resourceId),
            default => sprintf('No existe la campaña de retirada sanitaria %d.', $campaignId),
        };

        parent::__construct($message, self::HTTP_STATUS);
    }

    public static function machine(int $machineId): self
    {
        return new self(0, 'machine', $machineId);
    }

    public static function target(int $targetId): self
    {
        return new self(0, 'target', $targetId);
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

    public function getResource(): string
    {
        return $this->resource;
    }

    public function getResourceId(): int
    {
        return $this->resourceId;
    }
}
