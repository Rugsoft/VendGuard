<?php

declare(strict_types=1);

namespace VendGuard\Core\Service;

use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Exception\BatchRecallValidationException;
use VendGuard\Core\Domain\Exception\SanitarySpoilageValidationException;
use VendGuard\Core\Domain\Model\MachineType;

/**
 * BatchRecallValidator
 *
 * Validador puro de la retirada sanitaria de lotes (Módulo 41, RF-02.1, RF-03.1,
 * RF-03.2, RF-04.1, RF-04.2, RF-07.1, RF-07.2, D2, Q1–Q3, Q6, QA-1, Art. V.1,
 * Art. V.4 y Art. V.5).
 *
 * Reglas que muerde:
 *   1. **Lote.** Normaliza `UPPER(TRIM(...))`, exige `^[A-Z0-9_-]{2,40}$` y
 *      prohíbe `SIN-LOTE` (`422 INVALID_BATCH_CODE`).
 *   2. **Motivos Art. V.1.** `alert_reason` (20..1000), `cancel_reason`,
 *      `purge_reason` y `sanitary_notes` (20..500/1000) con al menos tres bloques
 *      alfanuméricos reales; los espacios repetidos se colapsan.
 *   3. **Asignaciones multi-campaña (`Q1=A`).** Toda campaña `PENDING` de la
 *      máquina debe aparecer exactamente una vez, sin campañas ajenas, con
 *      unidades no negativas y total `0..500`; el total cero exige confirmar la
 *      máquina vacía y el total positivo la prohíbe.
 *   4. **Techos térmicos.** Delega en `SanitarySpoilageValidator` para que M29 y
 *      el Módulo 41 compartan el mismo techo por tipología (Art. II).
 *   5. **Foto Art. V.5.** Exige un archivo real de hasta 5 MB cuya cabecera sea
 *      JPEG, PNG o WebP; el MIME se deduce de los magic bytes, nunca del nombre.
 *   6. **Guarda `QA-1`.** Si la cuarentena previa es ajena al recall y ningún
 *      target `PENDING` la aplicó, el Reponedor no puede ejecutar la retirada.
 *   7. **CSV.** Neutraliza celdas que comienzan por `=`, `+`, `-`, `@`, tabulador
 *      o retorno de carro, incluso con espacios previos.
 *
 * Dogma Vanilla: PHP 8.2+ puro, métodos estáticos sin estado.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

final class BatchRecallValidator
{
    public const BATCH_CODE_PATTERN = '/^[A-Z0-9_-]{2,40}$/';
    public const FORBIDDEN_BATCH_CODE = 'SIN-LOTE';

    public const MIN_ALERT_REASON_LENGTH = 20;
    public const MAX_ALERT_REASON_LENGTH = 1000;
    public const MIN_REASON_LENGTH = 20;
    public const MAX_REASON_LENGTH = 500;
    public const MIN_NOTES_LENGTH = 20;
    public const MAX_NOTES_LENGTH = 1000;
    public const MIN_ALPHANUMERIC_BLOCKS = 3;

    public const MAX_ALLOCATED_UNITS = 500;

    public const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
    public const MAX_REFERENCE_LENGTH = 120;

    /**
     * @throws BatchRecallValidationException
     */
    public static function normalizeBatchCode(string $rawBatchCode): string
    {
        $batchCode = strtoupper(trim($rawBatchCode));

        if ($batchCode === self::FORBIDDEN_BATCH_CODE
            || preg_match(self::BATCH_CODE_PATTERN, $batchCode) !== 1) {
            throw BatchRecallValidationException::invalidBatchCode($rawBatchCode);
        }

        return $batchCode;
    }

    /**
     * @throws BatchRecallValidationException
     */
    public static function validateAlertReason(string $rawReason): string
    {
        return self::normalizeReason(
            'alert_reason',
            $rawReason,
            self::MIN_ALERT_REASON_LENGTH,
            self::MAX_ALERT_REASON_LENGTH
        );
    }

    /**
     * @throws BatchRecallValidationException
     */
    public static function validateCancelReason(string $rawReason): string
    {
        return self::normalizeReason(
            'cancel_reason',
            $rawReason,
            self::MIN_REASON_LENGTH,
            self::MAX_REASON_LENGTH
        );
    }

    /**
     * @throws BatchRecallValidationException
     */
    public static function validatePurgeReason(string $rawReason): string
    {
        return self::normalizeReason(
            'purge_reason',
            $rawReason,
            self::MIN_REASON_LENGTH,
            self::MAX_REASON_LENGTH
        );
    }

    /**
     * @throws BatchRecallValidationException
     */
    public static function validateSanitaryNotes(string $rawNotes): string
    {
        return self::normalizeReason(
            'sanitary_notes',
            $rawNotes,
            self::MIN_NOTES_LENGTH,
            self::MAX_NOTES_LENGTH
        );
    }

    /**
     * @throws BatchRecallValidationException
     */
    public static function validateOptionalReference(?string $rawReference, string $field = 'reference'): ?string
    {
        if ($rawReference === null) {
            return null;
        }

        $reference = SanitarySpoilageValidator::normalizeText($rawReference);
        if ($reference === '') {
            return null;
        }

        if (mb_strlen($reference) > self::MAX_REFERENCE_LENGTH) {
            throw BatchRecallValidationException::invalidCampaign(
                sprintf('%s no puede superar los %d caracteres.', $field, self::MAX_REFERENCE_LENGTH),
                ['field' => $field, 'value_length' => mb_strlen($reference)]
            );
        }

        return $reference;
    }

    /**
     * Valida y normaliza las unidades por campaña de una retirada unificada.
     *
     * Acepta una lista de filas `['campaign_id' => int, 'units' => int]` o un mapa
     * `campaignId => units`.
     *
     * @param array<int|string, mixed> $rawAllocations
     * @param list<int> $pendingCampaignIds
     *
     * @return array{campaign_allocations: array<int, int>, total_units: int, empty_machine_confirmed: bool}
     *
     * @throws BatchRecallValidationException
     */
    public static function validateCampaignAllocations(
        array $rawAllocations,
        array $pendingCampaignIds,
        bool $emptyMachineConfirmed
    ): array {
        $pending = [];
        foreach ($pendingCampaignIds as $pendingId) {
            $id = (int)$pendingId;
            if ($id > 0) {
                $pending[$id] = true;
            }
        }
        $pendingIds = array_keys($pending);
        sort($pendingIds);

        $allocations = [];
        foreach ($rawAllocations as $key => $value) {
            if (is_array($value)) {
                $campaignId = (int)($value['campaign_id'] ?? 0);
                $units = $value['units'] ?? null;
            } else {
                $campaignId = (int)$key;
                $units = $value;
            }

            if ($campaignId <= 0) {
                throw BatchRecallValidationException::invalidCampaignAllocations(
                    'Cada asignación exige un campaign_id positivo.',
                    ['campaign_id' => $campaignId]
                );
            }

            if (array_key_exists($campaignId, $allocations)) {
                throw BatchRecallValidationException::invalidCampaignAllocations(
                    sprintf('La campaña %d aparece duplicada en campaign_allocations[].', $campaignId),
                    ['campaign_id' => $campaignId]
                );
            }

            $normalizedUnits = self::normalizeUnits($units);
            if ($normalizedUnits === null || $normalizedUnits < 0 || $normalizedUnits > self::MAX_ALLOCATED_UNITS) {
                throw BatchRecallValidationException::invalidCampaignAllocations(
                    sprintf('Las unidades de la campaña %d deben ser un entero entre 0 y %d.', $campaignId, self::MAX_ALLOCATED_UNITS),
                    ['campaign_id' => $campaignId, 'units' => $units]
                );
            }

            $allocations[$campaignId] = $normalizedUnits;
        }

        $missing = array_values(array_diff($pendingIds, array_keys($allocations)));
        if ($missing !== []) {
            throw BatchRecallValidationException::invalidCampaignAllocations(
                sprintf('Faltan campañas pendientes en campaign_allocations[]: %s.', implode(', ', $missing)),
                ['missing_campaign_ids' => $missing]
            );
        }

        $foreign = array_values(array_diff(array_keys($allocations), $pendingIds));
        if ($foreign !== []) {
            throw BatchRecallValidationException::invalidCampaignAllocations(
                sprintf('campaign_allocations[] incluye campañas ajenas a esta máquina: %s.', implode(', ', $foreign)),
                ['foreign_campaign_ids' => $foreign]
            );
        }

        ksort($allocations);
        $total = array_sum($allocations);

        if ($total > self::MAX_ALLOCATED_UNITS) {
            throw BatchRecallValidationException::invalidCampaignAllocations(
                sprintf('El total acumulado de unidades no puede superar %d; se recibieron %d.', self::MAX_ALLOCATED_UNITS, $total),
                ['total_units' => $total]
            );
        }

        if ($total === 0 && !$emptyMachineConfirmed) {
            throw BatchRecallValidationException::invalidCampaignAllocations(
                'Un total de cero unidades exige confirmar que la máquina estaba vacía y sin stock expuesto.',
                ['total_units' => 0]
            );
        }

        if ($total > 0 && $emptyMachineConfirmed) {
            throw BatchRecallValidationException::invalidCampaignAllocations(
                'Una retirada con unidades no admite la confirmación de máquina vacía.',
                ['total_units' => $total]
            );
        }

        return [
            'campaign_allocations' => $allocations,
            'total_units' => $total,
            'empty_machine_confirmed' => $emptyMachineConfirmed,
        ];
    }

    /**
     * Bloque térmico compartido con M29: rango físico y techo por tipología.
     *
     * @param array<string, mixed> $payload
     *
     * @return array{cabin_temp_at_removal: float, restored_stabilized_temp_c: float}
     *
     * @throws BatchRecallValidationException
     */
    public static function validateTemperatures(array $payload, MachineType|string $machineType): array
    {
        try {
            return SanitarySpoilageValidator::validateTemperatures($payload, $machineType);
        } catch (SanitarySpoilageValidationException $exception) {
            throw BatchRecallValidationException::invalidTemperature($exception->getMessage());
        }
    }

    /**
     * Valida la fotografía de evidencia por tamaño y magic bytes (Art. V.5).
     *
     * @return array{path: string, mime_type: string, size_bytes: int}
     *
     * @throws BatchRecallValidationException
     */
    public static function validateEvidencePhoto(string $filePath): array
    {
        $path = trim($filePath);
        if ($path === '' || !is_file($path)) {
            throw BatchRecallValidationException::invalidEvidencePhoto(
                sprintf('La foto de evidencia no existe o no es un archivo legible: «%s».', $filePath)
            );
        }

        $size = filesize($path);
        if ($size === false || $size <= 0) {
            throw BatchRecallValidationException::invalidEvidencePhoto(
                'La foto de evidencia está vacía.'
            );
        }

        if ($size > self::MAX_PHOTO_BYTES) {
            throw BatchRecallValidationException::invalidEvidencePhoto(
                sprintf(
                    'La foto de evidencia no puede superar los 5 MB; se recibieron %.2f MB.',
                    $size / (1024 * 1024)
                )
            );
        }

        $handle = fopen($path, 'rb');
        if ($handle === false) {
            throw BatchRecallValidationException::invalidEvidencePhoto(
                'No se pudo leer la cabecera de la foto de evidencia.'
            );
        }

        $header = fread($handle, 12);
        fclose($handle);
        $header = $header === false ? '' : $header;

        if (str_starts_with($header, "\xFF\xD8\xFF")) {
            $mime = 'image/jpeg';
        } elseif (str_starts_with($header, "\x89PNG\r\n\x1A\n")) {
            $mime = 'image/png';
        } elseif (str_starts_with($header, 'RIFF') && substr($header, 8, 4) === 'WEBP') {
            $mime = 'image/webp';
        } else {
            throw BatchRecallValidationException::invalidEvidencePhoto(
                'La foto de evidencia debe ser una imagen real JPEG, PNG o WebP validada por magic bytes (Art. V.5).'
            );
        }

        return ['path' => $path, 'mime_type' => $mime, 'size_bytes' => $size];
    }

    /**
     * Guarda QA-1: cuarentena previa ajena al recall exige Técnico. No devuelve
     * nada cuando el actor puede ejecutar.
     *
     * @throws BatchRecallConflictException
     */
    public static function assertRestockerAuthorized(
        bool $anyPendingTargetAppliedByRecall,
        bool $hasPriorNonRecallQuarantine
    ): void {
        if ($hasPriorNonRecallQuarantine && !$anyPendingTargetAppliedByRecall) {
            throw BatchRecallConflictException::priorNonRecallQuarantineRequiresTechnician(0);
        }
    }

    /**
     * Neutraliza una celda CSV que Excel podría interpretar como fórmula.
     */
    public static function neutralizeCsvCell(string $cell): string
    {
        if (preg_match('/^\s*[=+\-@\t\r]/u', $cell) === 1) {
            return "'" . $cell;
        }

        return $cell;
    }

    /**
     * @throws BatchRecallValidationException
     */
    private static function normalizeReason(string $field, string $rawReason, int $min, int $max): string
    {
        $reason = SanitarySpoilageValidator::normalizeText($rawReason);
        $length = mb_strlen($reason);

        if ($length < $min || $length > $max
            || SanitarySpoilageValidator::countAlphanumericBlocks($reason) < self::MIN_ALPHANUMERIC_BLOCKS) {
            throw BatchRecallValidationException::reasonRequired($field, $min, $max);
        }

        return $reason;
    }

    private static function normalizeUnits(mixed $rawUnits): ?int
    {
        if (is_int($rawUnits)) {
            return $rawUnits;
        }

        if (is_float($rawUnits) && is_finite($rawUnits) && floor($rawUnits) === $rawUnits) {
            return (int)$rawUnits;
        }

        if (is_string($rawUnits) && preg_match('/^\d+$/', trim($rawUnits)) === 1) {
            return (int)trim($rawUnits);
        }

        return null;
    }
}
