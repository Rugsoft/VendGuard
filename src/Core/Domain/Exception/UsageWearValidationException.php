<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Exception;

use DomainException;
use Throwable;

/**
 * UsageWearValidationException
 *
 * Rechazo de validación del mantenimiento por desgaste (Módulo 40, RF-02,
 * RF-03, RF-05, RF-07, QA-2, QA-3, QA-4, Art. I.3 y Art. V.1).
 *
 * Agrupa los fallos de forma y de contrato que la capa HTTP debe devolver como
 * `422 Unprocessable Entity`, con un código funcional estable que el cliente
 * Offline puede interpretar sin leer el mensaje: deriva temporal
 * (`FUTURE_CAPTURED_AT_NOT_ALLOWED`), retroceso sin reseteo justificado
 * (`COUNTER_REGRESSION_REQUIRES_RESET`), motivo Art. V.1 insuficiente,
 * repuesto inválido, emisión manual sin alertas o dictamen incoherente.
 *
 * La primacía sanitaria y los choques de estado no viven aquí: son conflictos
 * `409` y los transporta `UsageWearConflictException`.
 *
 * Dogma Vanilla: PHP 8.2+ puro, excepción de dominio sin dependencias.
 * Dualismo Lingüístico: código en inglés, mensajes en castellano.
 */
final class UsageWearValidationException extends DomainException
{
    public const HTTP_STATUS = 422;
    public const ERROR_CODE = 'USAGE_WEAR_INVALID';

    public const INVALID_WEAR_RULE = 'INVALID_WEAR_RULE';
    public const INVALID_USAGE_READING = 'INVALID_USAGE_READING';
    public const FUTURE_CAPTURED_AT_NOT_ALLOWED = 'FUTURE_CAPTURED_AT_NOT_ALLOWED';
    public const COUNTER_REGRESSION_REQUIRES_RESET = 'COUNTER_REGRESSION_REQUIRES_RESET';
    public const COUNTER_RESET_NOTES_REQUIRED = 'COUNTER_RESET_NOTES_REQUIRED';
    public const VOID_REASON_REQUIRED = 'VOID_REASON_REQUIRED';
    public const INVALID_REASON = 'INVALID_REASON';
    public const DEFER_REASON_REQUIRED = 'DEFER_REASON_REQUIRED';
    public const RESET_REASON_REQUIRED = 'RESET_REASON_REQUIRED';
    public const CANCELLATION_REASON_REQUIRED = 'CANCELLATION_REASON_REQUIRED';
    public const NO_ALERT_COMPONENTS_TO_TRIGGER = 'NO_ALERT_COMPONENTS_TO_TRIGGER';
    public const INVALID_WEAR_ITEM_OUTCOME = 'INVALID_WEAR_ITEM_OUTCOME';
    public const INVALID_SPARE_PART = 'INVALID_SPARE_PART';
    public const INVALID_USAGE_WEAR_ORDER = 'INVALID_USAGE_WEAR_ORDER';
    public const WEAR_ITEMS_DECISION_INCOMPLETE = 'WEAR_ITEMS_DECISION_INCOMPLETE';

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

    /**
     * @param array<string, mixed> $details
     */
    public static function invalidRule(string $message, ?string $field = null, array $details = []): self
    {
        return new self($message, self::INVALID_WEAR_RULE, $details, $field);
    }

    /**
     * @param array<string, mixed> $details
     */
    public static function invalidReading(string $message, ?string $field = null, array $details = []): self
    {
        return new self($message, self::INVALID_USAGE_READING, $details, $field);
    }

    public static function futureCapturedAt(string $capturedAt): self
    {
        return new self(
            sprintf(
                'La lectura no puede declarar una captura futura más allá de cinco minutos; se recibió «%s» (QA-2).',
                $capturedAt
            ),
            self::FUTURE_CAPTURED_AT_NOT_ALLOWED,
            ['captured_at' => $capturedAt],
            'captured_at'
        );
    }

    public static function counterRegressionRequiresReset(int $previousCounter, int $counterValue): self
    {
        return new self(
            sprintf(
                'El contador retrocede de %d a %d: exige reseteo justificado o queda UNAVAILABLE en un .dex sin VA104 (QA-3).',
                $previousCounter,
                $counterValue
            ),
            self::COUNTER_REGRESSION_REQUIRES_RESET,
            ['previous_counter' => $previousCounter, 'counter_value' => $counterValue],
            'counter_value'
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

    public static function counterResetNotesRequired(): self
    {
        return new self(
            'El reseteo manual exige counter_reset_notes de 20 a 500 caracteres reales con al menos tres bloques alfanuméricos (Art. V.1).',
            self::COUNTER_RESET_NOTES_REQUIRED,
            [],
            'counter_reset_notes'
        );
    }

    public static function voidReasonRequired(): self
    {
        return new self(
            'La anulación de una lectura manual exige void_reason de 20 a 500 caracteres reales con al menos tres bloques alfanuméricos (Art. V.1).',
            self::VOID_REASON_REQUIRED,
            [],
            'void_reason'
        );
    }

    public static function deferReasonRequired(): self
    {
        return new self(
            'El dictamen DEFERRED exige technician_notes de 20 a 500 caracteres reales con al menos tres bloques alfanuméricos (Art. V.1).',
            self::DEFER_REASON_REQUIRED,
            [],
            'technician_notes'
        );
    }

    public static function resetReasonRequired(): self
    {
        return new self(
            'El reseteo manual exige reset_reason de 20 a 500 caracteres reales con al menos tres bloques alfanuméricos (Art. V.1).',
            self::RESET_REASON_REQUIRED,
            [],
            'reset_reason'
        );
    }

    public static function cancellationReasonRequired(): self
    {
        return new self(
            'La cancelación manual exige cancellation_reason de 20 a 500 caracteres reales con al menos tres bloques alfanuméricos (Art. V.1).',
            self::CANCELLATION_REASON_REQUIRED,
            [],
            'cancellation_reason'
        );
    }

    public static function noAlertComponentsToTrigger(): self
    {
        return new self(
            'La emisión manual de una orden USAGE_WEAR exige al menos un componente en etapa de alerta; todos están OK (QA-4).',
            self::NO_ALERT_COMPONENTS_TO_TRIGGER,
            [],
            'component_codes'
        );
    }

    public static function invalidOutcome(string $message, ?string $field = 'outcome', array $details = []): self
    {
        return new self($message, self::INVALID_WEAR_ITEM_OUTCOME, $details, $field);
    }

    public static function invalidSparePart(int $sparePartId): self
    {
        return new self(
            sprintf('El repuesto %d no existe o está inactivo (422 INVALID_SPARE_PART).', $sparePartId),
            self::INVALID_SPARE_PART,
            ['spare_part_id' => $sparePartId],
            'spare_part_id'
        );
    }

    public static function invalidOrder(string $message, array $details = []): self
    {
        return new self(
            $message,
            self::INVALID_USAGE_WEAR_ORDER,
            $details,
            'preventive_order_id'
        );
    }

    /**
     * @param list<int> $pendingItemIds
     */
    public static function wearItemsDecisionIncomplete(array $pendingItemIds): self
    {
        return new self(
            'Todos los componentes PENDING deben recibir dictamen explícito antes de cerrar la orden USAGE_WEAR.',
            self::WEAR_ITEMS_DECISION_INCOMPLETE,
            ['pending_item_ids' => $pendingItemIds],
            'items'
        );
    }
}
