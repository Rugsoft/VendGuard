<?php

declare(strict_types=1);

namespace VendGuard\Core\Service;

/**
 * SiteServiceSheetProjector
 *
 * Proyector puro por **lista blanca explícita** del Albarán A4 de Sede
 * (Módulo 43; `RF-03.2`, `Q6`, `QA-4`, Art. V.4).
 *
 * La lista negra heredada de `LocationPortalController::sanitizeIncidentForSite()`
 * no sirve aquí: eliminaría las piezas que el conserje ya firmó. Este proyector
 * hace lo contrario —declara qué campos salen y descarta todo lo demás—, de modo
 * que un campo nuevo en `signed_document` nunca se filtra por olvido.
 *
 * Qué conserva:
 *
 *   - `document.parts` con exclusivamente `{name, quantity}`: cero importes,
 *     códigos internos de repuesto y destinos `TALLER`/`DESGUACE`.
 *   - `document.technician.name` sustituido por el alias oficial a partir del
 *     `s.technician_id` que el repositorio lee de la hoja (`QA-4`), sin exponer
 *     jamás el identificador crudo.
 *   - `sheet.signer_name` y `sheet.png_base64` íntegros, pero
 *     `sheet.signer_document` enmascarado a los 4 últimos caracteres
 *     (`*****567A`, o `*` cuando la longitud normalizada es `<= 4`, `Q6`).
 *   - `history` reducido a las cinco claves de visita, sin documentos de
 *     firmantes previos.
 *
 * Qué descarta siempre: `technician_id`, correos, notas internas, causa raíz,
 * solución estándar, custodia, zona, stock, costes, `cancellation_reason` y
 * cualquier metadato que no esté en el contrato §2.4.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias, sin E/S.
 * Dualismo Lingüístico: código en inglés, claves del contrato en castellano.
 */
final class SiteServiceSheetProjector
{
    /** Alias sin identificador cuando la hoja no conoce al operario (`Q3`). */
    public const DEFAULT_TECHNICIAN_NAME = SiteServiceHistoryCalculator::SAT_ALIAS;

    /** Visibilidad del documento del firmante en Sede (`Q6`). */
    public const SIGNER_DOCUMENT_VISIBLE_CHARS = 4;

    /**
     * Proyecta el albarán A4 completo.
     *
     * Acepta tanto el contexto que devolverá
     * `PdoSiteServiceHistoryRepository::findServiceSheetContext()` —con las
     * claves `ticket_code`, `status`, `current`, `document`, `sheet` y
     * `history`— como un documento suelto, para que las pruebas y la proyección
     * viva compartan el mismo camino.
     *
     * @param array<string, mixed> $rawDocument
     * @param int|null $operatorId `s.technician_id` de la hoja o
     *                             `assigned_technician_id` en proyección viva.
     * @param string|null $machineIsActive `'true'` / `'false'` cuando el
     *                                     repositorio conoce la baja lógica.
     * @return array<string, mixed>
     */
    public static function project(array $rawDocument, ?int $operatorId = null, ?string $machineIsActive = null): array
    {
        $isContext = array_key_exists('document', $rawDocument);
        $context = $isContext ? $rawDocument : [];
        $document = $isContext
            ? (is_array($rawDocument['document'] ?? null) ? $rawDocument['document'] : [])
            : $rawDocument;

        $ticketCode = self::text($context['ticket_code'] ?? $document['ticket_code'] ?? '');

        $machine = [
            'code' => self::text($document['machine']['code'] ?? ''),
            'model' => self::text($document['machine']['model'] ?? ''),
        ];
        if ($machineIsActive !== null) {
            $machine['is_active'] = self::toBool($machineIsActive);
        }

        $technicianAlias = SiteServiceHistoryCalculator::maskOperatorAlias(
            $operatorId,
            SiteServiceHistoryCalculator::LEVEL_SAT
        );

        return [
            'ticket_code' => $ticketCode,
            'status' => self::text($context['status'] ?? ''),
            'current' => self::toBool($context['current'] ?? true),
            'document' => [
                'version' => max(1, self::asInt($document['version'] ?? 1)),
                'ticket_code' => self::text($document['ticket_code'] ?? $ticketCode),
                'resolved_at' => self::nullableText($document['resolved_at'] ?? null),
                'location' => [
                    'name' => self::text($document['location']['name'] ?? ''),
                    'address' => self::text($document['location']['address'] ?? ''),
                ],
                'machine' => $machine,
                'technician' => [
                    'name' => $technicianAlias === '' ? self::DEFAULT_TECHNICIAN_NAME : $technicianAlias,
                ],
                'diagnosis' => self::nullableText($document['diagnosis'] ?? null),
                'action' => self::nullableText($document['action'] ?? null),
                'parts' => self::projectParts($document['parts'] ?? []),
            ],
            'sheet' => self::projectSheet($context['sheet'] ?? null),
            'history' => self::projectHistory($context['history'] ?? []),
        ];
    }

    /**
     * Piezas del albarán: solo nombre y cantidad (Art. V.4).
     *
     * @return list<array{name: string, quantity: int}>
     */
    private static function projectParts(mixed $parts): array
    {
        if (!is_array($parts)) {
            return [];
        }

        $projected = [];
        foreach ($parts as $part) {
            if (!is_array($part)) {
                continue;
            }

            $name = self::nullableText($part['name'] ?? null);
            if ($name === null) {
                continue;
            }

            $projected[] = [
                'name' => $name,
                'quantity' => max(0, self::asInt($part['quantity'] ?? 0)),
            ];
        }

        return $projected;
    }

    /**
     * Hoja firmada vigente o histórica, con doble enmascaramiento (`Q6`).
     *
     * @return array<string, mixed>|null
     */
    private static function projectSheet(mixed $sheet): ?array
    {
        if (!is_array($sheet)) {
            return null;
        }

        $png = $sheet['png_base64'] ?? null;

        return [
            'id' => max(0, self::asInt($sheet['id'] ?? 0)),
            'recorded_at' => self::nullableText($sheet['recorded_at'] ?? null),
            'resolved_at' => self::nullableText($sheet['resolved_at'] ?? null),
            'current' => self::toBool($sheet['current'] ?? false),
            'signed' => self::toBool($sheet['signed'] ?? (is_string($png) && $png !== '')),
            'signer_name' => self::nullableText($sheet['signer_name'] ?? null),
            'signer_document' => self::maskSignerDocument($sheet['signer_document'] ?? null),
            'png_base64' => is_string($png) && $png !== '' ? $png : null,
            'absence_reason' => self::nullableText($sheet['absence_reason'] ?? null),
        ];
    }

    /**
     * Selector de visitas históricas: cinco claves, sin firmantes ni trazos.
     *
     * @return list<array{id: int, recorded_at: string|null, resolved_at: string|null, signed: bool, current: bool}>
     */
    private static function projectHistory(mixed $history): array
    {
        if (!is_array($history)) {
            return [];
        }

        $projected = [];
        foreach ($history as $item) {
            if (!is_array($item)) {
                continue;
            }

            $projected[] = [
                'id' => max(0, self::asInt($item['id'] ?? 0)),
                'recorded_at' => self::nullableText($item['recorded_at'] ?? null),
                'resolved_at' => self::nullableText($item['resolved_at'] ?? null),
                'signed' => self::toBool($item['signed'] ?? false),
                'current' => self::toBool($item['current'] ?? false),
            ];
        }

        return $projected;
    }

    /**
     * Enmascara el documento del firmante dejando los 4 últimos caracteres (`Q6`).
     */
    private static function maskSignerDocument(mixed $value): ?string
    {
        $normalized = self::nullableText($value);
        if ($normalized === null) {
            return null;
        }

        $length = mb_strlen($normalized);
        if ($length <= self::SIGNER_DOCUMENT_VISIBLE_CHARS) {
            return '*';
        }

        return str_repeat('*', $length - self::SIGNER_DOCUMENT_VISIBLE_CHARS)
            . mb_substr($normalized, -self::SIGNER_DOCUMENT_VISIBLE_CHARS);
    }

    private static function text(mixed $value): string
    {
        return is_string($value) ? trim($value) : '';
    }

    private static function nullableText(mixed $value): ?string
    {
        $text = self::text($value);

        return $text === '' ? null : $text;
    }

    private static function asInt(mixed $value): int
    {
        if (is_int($value)) {
            return $value;
        }

        if (is_float($value)) {
            return (int)$value;
        }

        if (is_string($value) && preg_match('/^[+-]?[0-9]+$/', trim($value)) === 1) {
            return (int)trim($value);
        }

        return 0;
    }

    private static function toBool(mixed $value): bool
    {
        if (is_bool($value)) {
            return $value;
        }

        if (is_int($value)) {
            return $value !== 0;
        }

        if (is_string($value)) {
            return in_array(strtolower(trim($value)), ['1', 'true', 't', 'yes', 'si', 'sí', 'on'], true);
        }

        return false;
    }
}
