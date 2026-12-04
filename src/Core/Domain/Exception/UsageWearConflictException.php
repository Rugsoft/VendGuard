<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Exception;

use DomainException;
use Throwable;

/**
 * UsageWearConflictException
 *
 * Conflicto de estado del mantenimiento por desgaste (Módulo 40, RF-02,
 * RF-05, RF-07, QA-1, QA-4, QA-5, Art. II.2 y Art. III.3).
 *
 * El dato puede ser válido y el choque nace del estado: una regla activa
 * duplicada por `(machine_model_key, component_code)`, una lectura manual en
 * máquina en cuarentena o con avería térmica abierta, una anulación repetida,
 * un reseteo sobre una orden ya `IN_INSPECTION` o un ítem que ya dejó
 * `PENDING`. Todos se traducen a `409 Conflict` con código funcional estable.
 *
 * Dogma Vanilla: PHP 8.2+ puro, excepción de dominio sin dependencias.
 * Dualismo Lingüístico: código en inglés, mensajes en castellano.
 */
final class UsageWearConflictException extends DomainException
{
    public const HTTP_STATUS = 409;
    public const ERROR_CODE = 'USAGE_WEAR_CONFLICT';

    public const WEAR_RULE_ALREADY_EXISTS = 'WEAR_RULE_ALREADY_EXISTS';
    public const WEAR_RULE_IDENTITY_IMMUTABLE = 'WEAR_RULE_IDENTITY_IMMUTABLE';
    public const SANITARY_USAGE_READING_BLOCKED = 'SANITARY_USAGE_READING_BLOCKED';
    public const SANITARY_QUARANTINE_BLOCKED = 'SANITARY_QUARANTINE_BLOCKED';
    public const USAGE_WEAR_ORDER_IN_INSPECTION = 'USAGE_WEAR_ORDER_IN_INSPECTION';
    public const USAGE_READING_ALREADY_VOIDED = 'USAGE_READING_ALREADY_VOIDED';
    public const USAGE_READING_NOT_VOIDABLE = 'USAGE_READING_NOT_VOIDABLE';
    public const USAGE_WEAR_ORDER_CANNOT_CANCEL = 'USAGE_WEAR_ORDER_CANNOT_CANCEL';
    public const WEAR_ITEM_ALREADY_CLOSED = 'WEAR_ITEM_ALREADY_CLOSED';
    public const USAGE_WEAR_ORDER_ALREADY_OPEN = 'USAGE_WEAR_ORDER_ALREADY_OPEN';
    public const USAGE_WEAR_ORDER_INVALID_STATE = 'USAGE_WEAR_ORDER_INVALID_STATE';

    private string $errorCode;

    private int $httpStatusCode;

    private ?string $field;

    /** @var array<string, mixed> */
    private array $details;

    /**
     * @param array<string, mixed> $details Contexto del conflicto, nunca secretos.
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

    public static function duplicateRule(string $machineModelKey, string $componentCode): self
    {
        return new self(
            sprintf(
                'Ya existe una regla activa para «%s» y el componente «%s» (409 WEAR_RULE_ALREADY_EXISTS).',
                $machineModelKey,
                $componentCode
            ),
            self::WEAR_RULE_ALREADY_EXISTS,
            ['machine_model_key' => $machineModelKey, 'component_code' => $componentCode],
            'component_code'
        );
    }

    /**
     * La identidad funcional de una regla activa no se puede reescribir: los
     * estados y las órdenes vivas quedarían reasignados al otro componente.
     */
    public static function ruleIdentityImmutable(string $field, string $currentValue, string $requestedValue): self
    {
        return new self(
            sprintf(
                'La identidad funcional de una regla activa es inmutable: %s no puede pasar de «%s» a «%s». Dé de baja la regla y cree una nueva identidad.',
                $field,
                $currentValue,
                $requestedValue
            ),
            self::WEAR_RULE_IDENTITY_IMMUTABLE,
            ['field' => $field, 'current' => $currentValue, 'requested' => $requestedValue],
            $field
        );
    }

    public static function sanitaryReadingBlocked(int $machineId, string $reason): self
    {
        return new self(
            sprintf(
                'El Reponedor no puede registrar lecturas manuales en la máquina %d: primacía sanitaria (%s) — QA-1.',
                $machineId,
                $reason
            ),
            self::SANITARY_USAGE_READING_BLOCKED,
            ['machine_id' => $machineId, 'reason' => $reason],
            'machine_id'
        );
    }

    public static function sanitaryWearOrderBlocked(int $preventiveOrderId, int $machineId): self
    {
        return new self(
            sprintf(
                'La orden USAGE_WEAR %d no puede reclamarse, iniciarse ni cerrarse: la máquina %d está en cuarentena (Art. II.2).',
                $preventiveOrderId,
                $machineId
            ),
            self::SANITARY_QUARANTINE_BLOCKED,
            ['preventive_order_id' => $preventiveOrderId, 'machine_id' => $machineId],
            'machine_id'
        );
    }

    public static function sanitaryWearMachineBlocked(int $machineId): self
    {
        return new self(
            sprintf(
                'La máquina %d está en cuarentena: no se puede emitir una orden USAGE_WEAR (Art. II.2).',
                $machineId
            ),
            self::SANITARY_QUARANTINE_BLOCKED,
            ['machine_id' => $machineId],
            'machine_id'
        );
    }

    public static function orderInInspection(int $preventiveOrderId): self
    {
        return new self(
            sprintf(
                'La orden USAGE_WEAR %d ya está IN_INSPECTION: no admite reseteo manual ni cancelación (QA-4).',
                $preventiveOrderId
            ),
            self::USAGE_WEAR_ORDER_IN_INSPECTION,
            ['preventive_order_id' => $preventiveOrderId],
            'preventive_order_id'
        );
    }

    public static function readingAlreadyVoided(int $readingId): self
    {
        return new self(
            sprintf('La lectura %d ya está anulada: la transición ACTIVE → VOIDED es única y terminal (QA-2).', $readingId),
            self::USAGE_READING_ALREADY_VOIDED,
            ['reading_id' => $readingId],
            'reading_id'
        );
    }

    public static function readingNotVoidable(int $readingId, string $source): self
    {
        return new self(
            sprintf(
                'La lectura %d tiene fuente %s: solo las lecturas MANUAL_* admiten anulación lógica (QA-2).',
                $readingId,
                $source
            ),
            self::USAGE_READING_NOT_VOIDABLE,
            ['reading_id' => $readingId, 'source' => $source],
            'source'
        );
    }

    /**
     * La misma mutación Offline M24 ya se usó sobre otra máquina (RF-06.1).
     */
    public static function clientMutationIdAlreadyUsed(string $clientMutationId): self
    {
        return new self(
            'El client_mutation_id ya se usó sobre otra máquina; no puede reutilizarse para un destino distinto.',
            'CLIENT_MUTATION_ID_ALREADY_USED',
            ['client_mutation_id' => $clientMutationId]
        );
    }

    /**
     * El generador de códigos no encontró hueco tras los reintentos acotados
     * ante colisiones transitorias `23505` (QA-5).
     */
    public static function readingCodeExhausted(int $attempts): self
    {
        return new self(
            sprintf('No se pudo reservar un reading_code libre tras %d intentos.', $attempts),
            'READING_CODE_COLLISION',
            ['attempts' => $attempts]
        );
    }

    public static function usageWearOrderAlreadyOpen(int $preventiveOrderId): self
    {
        return new self(
            sprintf('La máquina ya tiene una orden USAGE_WEAR abierta (%d).', $preventiveOrderId),
            self::USAGE_WEAR_ORDER_ALREADY_OPEN,
            ['preventive_order_id' => $preventiveOrderId],
            'preventive_order_id'
        );
    }

    public static function usageWearOrderInvalidState(int $preventiveOrderId, string $status): self
    {
        return new self(
            sprintf('La orden USAGE_WEAR %d está en estado %s y no admite esta transición.', $preventiveOrderId, $status),
            self::USAGE_WEAR_ORDER_INVALID_STATE,
            ['preventive_order_id' => $preventiveOrderId, 'status' => $status],
            'status'
        );
    }

    public static function orderNotCancellable(int $preventiveOrderId, string $status): self
    {
        return new self(
            sprintf(
                'La orden USAGE_WEAR %d está en estado %s y no admite cancelación manual (QA-5).',
                $preventiveOrderId,
                $status
            ),
            self::USAGE_WEAR_ORDER_CANNOT_CANCEL,
            ['preventive_order_id' => $preventiveOrderId, 'status' => $status],
            'status'
        );
    }

    public static function itemAlreadyClosed(int $wearItemId): self
    {
        return new self(
            sprintf('El ítem de desgaste %d ya dejó PENDING: su dictamen está congelado (Art. III.3).', $wearItemId),
            self::WEAR_ITEM_ALREADY_CLOSED,
            ['wear_item_id' => $wearItemId],
            'wear_item_id'
        );
    }

    /**
     * Una orden `USAGE_WEAR` no admite el checklist sanitario de M05 (Art. II).
     */
    public static function sanitaryChecklistNotApplicable(int $preventiveOrderId): self
    {
        return new self(
            sprintf(
                'La orden %d es USAGE_WEAR: el checklist higiénico-sanitario solo aplica al ciclo M05 (Art. II).',
                $preventiveOrderId
            ),
            self::USAGE_WEAR_ORDER_INVALID_STATE,
            ['preventive_order_id' => $preventiveOrderId, 'order_type' => 'USAGE_WEAR'],
            'preventive_order_id'
        );
    }
}
