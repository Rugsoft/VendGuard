<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Exception;

use DomainException;
use Throwable;

/**
 * BatchRecallValidationException
 *
 * Rechazo de forma o de contrato de la retirada sanitaria de lotes (Módulo 41,
 * RF-01, RF-08, D1–D4, Art. V.1 y Art. V.5).
 *
 * Agrupa los fallos que la capa HTTP devuelve como `422 Unprocessable Entity`
 * con un código funcional estable: código `RET-AAAA-NNNN` inválido, lote
 * `SIN-LOTE` o con formato prohibido, motivo sin contenido real, coste fuera de
 * rango, carriles detectados inválidos, pérdida no cuadrada o resolución
 * incoherente. La primacía sanitaria y los choques de estado son `409` y viven en
 * `BatchRecallConflictException`.
 *
 * Dogma Vanilla: PHP 8.2+ puro, excepción de dominio sin dependencias.
 * Dualismo Lingüístico: código en inglés, mensajes en castellano.
 */
final class BatchRecallValidationException extends DomainException
{
    public const HTTP_STATUS = 422;
    public const ERROR_CODE = 'BATCH_RECALL_INVALID';

    public const INVALID_RECALL_CODE = 'INVALID_RECALL_CODE';
    public const INVALID_BATCH_CODE = 'INVALID_BATCH_CODE';
    public const INVALID_REASON = 'INVALID_REASON';
    public const INVALID_COST = 'INVALID_COST';
    public const INVALID_SLOT_CODES = 'INVALID_SLOT_CODES';
    public const INVALID_UNITS = 'INVALID_UNITS';
    public const INVALID_LOSS = 'INVALID_LOSS';
    public const INVALID_RESOLUTION = 'INVALID_RESOLUTION';
    public const INVALID_TARGET = 'INVALID_TARGET';
    public const INVALID_CAMPAIGN = 'INVALID_CAMPAIGN';
    public const INVALID_CAMPAIGN_ALLOCATIONS = 'INVALID_CAMPAIGN_ALLOCATIONS';
    public const INVALID_EVIDENCE_PHOTO = 'INVALID_EVIDENCE_PHOTO';
    public const INVALID_TEMPERATURE = 'INVALID_TEMPERATURE';
    public const EXECUTOR_USER_REQUIRED = 'EXECUTOR_USER_REQUIRED';
    public const INVALID_DISPOSAL_METHOD = 'INVALID_DISPOSAL_METHOD';

    private string $errorCode;

    private int $httpStatusCode;

    private ?string $field;

    /** @var array<string, mixed> */
    private array $details;

    /**
     * @param array<string, mixed> $details Contexto del fallo, nunca secretos.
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

    public static function invalidRecallCode(string $recallCode): self
    {
        return new self(
            sprintf(
                'El código de campaña «%s» no cumple el formato RET-AAAA-NNNN (RF-01.1).',
                $recallCode
            ),
            self::INVALID_RECALL_CODE,
            ['recall_code' => $recallCode],
            'recall_code'
        );
    }

    public static function invalidBatchCode(string $batchCode): self
    {
        return new self(
            sprintf(
                'El lote «%s» no es válido: exige 2..40 caracteres en mayúsculas, dígitos, guion o subrayado y no puede ser SIN-LOTE (D1).',
                $batchCode
            ),
            self::INVALID_BATCH_CODE,
            ['batch_code' => $batchCode],
            'batch_code'
        );
    }

    public static function reasonRequired(string $field, int $minLength = 20, int $maxLength = 500): self
    {
        return new self(
            sprintf(
                'El campo %s exige un motivo real de %d a %d caracteres con al menos tres bloques alfanuméricos (Art. V.1).',
                $field,
                $minLength,
                $maxLength
            ),
            self::INVALID_REASON,
            ['field' => $field, 'min_length' => $minLength, 'max_length' => $maxLength],
            $field
        );
    }

    public static function invalidCost(float $value, string $field = 'unit_cost_snapshot_eur'): self
    {
        return new self(
            sprintf(
                'El coste congelado %s = %.2f queda fuera del rango 0,00..9999,99 (D4).',
                $field,
                $value
            ),
            self::INVALID_COST,
            ['field' => $field, 'value' => $value],
            $field
        );
    }

    /**
     * @param mixed $slotCodes Valor recibido, para diagnóstico.
     */
    public static function invalidSlotCodes(mixed $slotCodes): self
    {
        return new self(
            'Los carriles detectados deben ser una lista de códigos de carril no vacíos y únicos (D3).',
            self::INVALID_SLOT_CODES,
            ['detected_slot_codes' => $slotCodes],
            'detected_slot_codes'
        );
    }

    public static function invalidUnits(string $field, int $value, int $min, int $max): self
    {
        return new self(
            sprintf('Las unidades del campo %s = %d quedan fuera del rango %d..%d.', $field, $value, $min, $max),
            self::INVALID_UNITS,
            ['field' => $field, 'value' => $value, 'min' => $min, 'max' => $max],
            $field
        );
    }

    public static function invalidLoss(string $message, array $details = []): self
    {
        return new self($message, self::INVALID_LOSS, $details, 'estimated_loss_eur');
    }

    public static function invalidResolution(string $message, array $details = []): self
    {
        return new self($message, self::INVALID_RESOLUTION, $details, 'status');
    }

    public static function invalidTarget(string $message, array $details = []): self
    {
        return new self($message, self::INVALID_TARGET, $details);
    }

    public static function invalidCampaign(string $message, array $details = []): self
    {
        return new self($message, self::INVALID_CAMPAIGN, $details);
    }

    /**
     * @param array<string, mixed> $details
     */
    public static function invalidCampaignAllocations(string $message, array $details = []): self
    {
        return new self($message, self::INVALID_CAMPAIGN_ALLOCATIONS, $details, 'campaign_allocations');
    }

    public static function invalidEvidencePhoto(string $message): self
    {
        return new self($message, self::INVALID_EVIDENCE_PHOTO, [], 'evidence_photo');
    }

    public static function invalidTemperature(string $message): self
    {
        return new self($message, self::INVALID_TEMPERATURE, [], 'restored_stabilized_temp_c');
    }

    public static function executorUserRequired(): self
    {
        return new self(
            'Coordinación debe indicar un executor_user_id activo con rol RESTOCKER o TECHNICIAN (422 EXECUTOR_USER_REQUIRED).',
            self::EXECUTOR_USER_REQUIRED,
            [],
            'executor_user_id'
        );
    }

    public static function invalidDisposalMethod(string $message): self
    {
        return new self($message, self::INVALID_DISPOSAL_METHOD, [], 'disposal_method');
    }
}
