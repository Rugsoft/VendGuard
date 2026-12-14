<?php

declare(strict_types=1);

namespace VendGuard\Core\Service;

use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;
use VendGuard\Application\DTO\SiteServiceHistoryFilterDto;

/**
 * SiteServiceHistoryFilterValidator
 *
 * Validador puro de los filtros del Archivo Histórico de Actuaciones, SLA y
 * Albaranes A4 en el Portal de Sede (Módulo 43; `RF-01.2`, `C1`, `C3`, `Q5`,
 * `QA-4`).
 *
 * Reglas que muerde, en el orden del contrato:
 *
 *   1. **Mes por defecto y ventana semiabierta (`C1`, `D2`).** Sin `month` o con
 *      `month` vacío, se toma el mes actual en `Europe/Madrid` —no en la zona
 *      del servidor— y se construye `[YYYY-MM-01 00:00:00, mes_siguiente-01
 *      00:00:00)`. El intervalo es semiabierto para no perder los últimos
 *      segundos del mes ni duplicar el primer instante del siguiente.
 *   2. **`month=all` solo en el listado (`Q5`).** El resumen mensual y el
 *      informe A4 exigen un `YYYY-MM` concreto: `'all'` se rechaza con
 *      `400 INVALID_FILTER_PARAMS` en `validateMonthQuery()`.
 *   3. **Catálogos cerrados (`C3`).** `status` pertenece a
 *      `{RESOLVED, CLOSED, CANCELLED}` y `sla_outcome` a
 *      `{COMPLIANT, BREACHED, NOT_APPLICABLE}`; un valor fuera del catálogo es
 *      error de contrato, nunca un filtro ignorado.
 *   4. **Búsqueda acotada (`QA-4`).** `q` recorta espacios y los `#` iniciales,
 *      admite como máximo `64` caracteres y jamás se escapa aquí: el escape de
 *      `\`, `%` y `_` es responsabilidad del repositorio, que conoce el `ILIKE`.
 *   5. **Paginación (`C3`).** `page >= 1` y `per_page` en `1..50` con `20` por
 *      defecto.
 *   6. **`sheet_id` (`C3`).** Ausente o vacío equivale a la hoja vigente;
 *      informado, exige entero estrictamente positivo o
 *      `400 INVALID_SHEET_ID`.
 *
 * Cada rechazo viaja con `(field: <campo>)` en el mensaje para que el
 * controlador lo publique en `error.details.field` sin reinterpretar el texto.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias, sin E/S.
 * Dualismo Lingüístico: código en inglés, mensajes en castellano.
 */
final class SiteServiceHistoryFilterValidator
{
    /** Código del contrato REST para el filtro inválido (`C3`). */
    public const INVALID_FILTER_PARAMS = 'INVALID_FILTER_PARAMS';

    /** Código del contrato REST para `?sheet_id=` inválido (`C3`). */
    public const INVALID_SHEET_ID = 'INVALID_SHEET_ID';

    /** Zona horaria de negocio del módulo (`C1`). */
    public const TIMEZONE = 'Europe/Madrid';

    /** Mes completo, solo admitido en el listado paginado (`Q5`). */
    public const MONTH_ALL = SiteServiceHistoryFilterDto::MONTH_ALL;

    /** Tamaño de página por defecto (`C3`). */
    public const DEFAULT_PER_PAGE = SiteServiceHistoryFilterDto::DEFAULT_PER_PAGE;

    /** Techo de página admitido (`C3`). */
    public const MAX_PER_PAGE = SiteServiceHistoryFilterDto::MAX_PER_PAGE;

    /** Cota de la búsqueda por código de ticket (`QA-4`). */
    public const MAX_QUERY_LENGTH = 64;

    /** Estados finalizados consultables en el archivo (`D1`). */
    public const STATUSES = ['RESOLVED', 'CLOSED', 'CANCELLED'];

    /** Dictamen SLA admitido como filtro (`C3`). */
    public const SLA_OUTCOMES = ['COMPLIANT', 'BREACHED', 'NOT_APPLICABLE'];

    /** Forma canónica de un mes del contrato. */
    private const MONTH_PATTERN = '/^[0-9]{4}-(0[1-9]|1[0-2])$/';

    /** Etiquetas legibles del selector único de mes (`Q5`). */
    private const MONTH_LABELS = [
        1 => 'Enero',
        2 => 'Febrero',
        3 => 'Marzo',
        4 => 'Abril',
        5 => 'Mayo',
        6 => 'Junio',
        7 => 'Julio',
        8 => 'Agosto',
        9 => 'Septiembre',
        10 => 'Octubre',
        11 => 'Noviembre',
        12 => 'Diciembre',
    ];

    /**
     * Normaliza y valida los filtros del listado histórico paginado.
     *
     * @param array<string, mixed> $query Parámetros `query` sin filtrar.
     * @param DateTimeImmutable|null $now Reloj inyectado para pruebas; `null`
     *                                    usa la hora real del servidor.
     *
     * @throws InvalidArgumentException Con `INVALID_FILTER_PARAMS` si un
     *                                  parámetro no cumple el contrato.
     */
    public static function validateListFilters(array $query, ?DateTimeImmutable $now = null): SiteServiceHistoryFilterDto
    {
        $window = self::resolveMonthWindow($query['month'] ?? null, $now, true);

        return new SiteServiceHistoryFilterDto(
            $window['month'],
            $window['from_at'],
            $window['to_exclusive_at'],
            self::readOptionalId($query['machine_id'] ?? null, 'machine_id'),
            self::readEnum($query['status'] ?? null, 'status', self::STATUSES),
            self::readEnum($query['sla_outcome'] ?? null, 'sla_outcome', self::SLA_OUTCOMES),
            self::readSearchTerm($query['q'] ?? null),
            self::readBoundedInt($query['page'] ?? null, 'page', 1, PHP_INT_MAX, 1),
            self::readBoundedInt($query['per_page'] ?? null, 'per_page', 1, self::MAX_PER_PAGE, self::DEFAULT_PER_PAGE),
        );
    }

    /**
     * Normaliza el mes del resumen mensual y del informe A4 (nunca `all`).
     *
     * @param array<string, mixed> $query
     * @return array{month: string, month_label: string, from_at: DateTimeImmutable,
     *               to_exclusive_at: DateTimeImmutable}
     *
     * @throws InvalidArgumentException Con `INVALID_FILTER_PARAMS` si el mes no
     *                                  es `YYYY-MM` real.
     */
    public static function validateMonthQuery(array $query, ?DateTimeImmutable $now = null): array
    {
        $window = self::resolveMonthWindow($query['month'] ?? null, $now, false);

        /** @var DateTimeImmutable $fromAt */
        $fromAt = $window['from_at'];
        /** @var DateTimeImmutable $toExclusiveAt */
        $toExclusiveAt = $window['to_exclusive_at'];

        return [
            'month' => $window['month'],
            'month_label' => self::monthLabel($window['month']),
            'from_at' => $fromAt,
            'to_exclusive_at' => $toExclusiveAt,
        ];
    }

    /**
     * Valida `?sheet_id=`: ausente o vacío devuelve `null` (hoja vigente).
     *
     * @throws InvalidArgumentException Con `INVALID_SHEET_ID` si no es un
     *                                  entero estrictamente positivo.
     */
    public static function validateSheetId(mixed $raw): ?int
    {
        if ($raw === null) {
            return null;
        }

        if (is_int($raw)) {
            if ($raw < 1) {
                throw self::invalidSheetId(sprintf('debe ser un entero positivo; se recibió «%d»', $raw));
            }

            return $raw;
        }

        if (!is_string($raw)) {
            throw self::invalidSheetId('debe ser un entero positivo');
        }

        $normalized = trim($raw);
        if ($normalized === '') {
            return null;
        }

        if (preg_match('/^[0-9]+$/', $normalized) !== 1 || (int)$normalized < 1) {
            throw self::invalidSheetId(sprintf('debe ser un entero positivo; se recibió «%s»', $raw));
        }

        return (int)$normalized;
    }

    /**
     * Resuelve el mes y su ventana semiabierta en `Europe/Madrid`.
     *
     * @return array{month: string, from_at: DateTimeImmutable|null, to_exclusive_at: DateTimeImmutable|null}
     *
     * @throws InvalidArgumentException
     */
    private static function resolveMonthWindow(mixed $raw, ?DateTimeImmutable $now, bool $allowAll): array
    {
        $timezone = new DateTimeZone(self::TIMEZONE);
        $reference = $now === null
            ? new DateTimeImmutable('now', $timezone)
            : $now->setTimezone($timezone);

        if ($raw === null || (is_string($raw) && trim($raw) === '')) {
            // Un mes ausente o vacío no es un filtro inválido: el contrato toma el
            // mes actual en `Europe/Madrid` (C1, EARS 02.1.1 y 04.1.1).
            $month = $reference->format('Y-m');
        } elseif (!is_string($raw)) {
            throw self::invalid('month debe ser una cadena YYYY-MM', 'month');
        } else {
            $month = strtolower(trim($raw));

            if ($month === self::MONTH_ALL) {
                if (!$allowAll) {
                    throw self::invalid(
                        'month no admite «all» en el resumen mensual ni en el informe A4',
                        'month'
                    );
                }

                return [
                    'month' => self::MONTH_ALL,
                    'from_at' => null,
                    'to_exclusive_at' => null,
                ];
            }

            if (preg_match(self::MONTH_PATTERN, $month) !== 1) {
                throw self::invalid(
                    sprintf('month debe ser un mes real en formato YYYY-MM; se recibió «%s»', trim($raw)),
                    'month'
                );
            }
        }

        $fromAt = new DateTimeImmutable($month . '-01 00:00:00', $timezone);
        if ($fromAt->format('Y-m') !== $month) {
            throw self::invalid(sprintf('month no es un mes real del calendario; se recibió «%s»', $month), 'month');
        }

        return [
            'month' => $month,
            'from_at' => $fromAt,
            'to_exclusive_at' => $fromAt->modify('+1 month'),
        ];
    }

    /**
     * Etiqueta legible del mes (`Diciembre 2026`) para el contrato §2.2.
     */
    private static function monthLabel(string $month): string
    {
        [$year, $number] = explode('-', $month);

        return (self::MONTH_LABELS[(int)$number] ?? '') . ' ' . $year;
    }

    /**
     * Identificador opcional; ausente o vacío se normaliza a `null`.
     *
     * @throws InvalidArgumentException
     */
    private static function readOptionalId(mixed $raw, string $field): ?int
    {
        if ($raw === null) {
            return null;
        }

        if (is_int($raw)) {
            if ($raw < 1) {
                throw self::invalid(sprintf('%s debe ser un entero positivo; se recibió «%d»', $field, $raw), $field);
            }

            return $raw;
        }

        if (!is_string($raw)) {
            throw self::invalid(sprintf('%s debe ser un entero positivo', $field), $field);
        }

        $normalized = trim($raw);
        if ($normalized === '') {
            return null;
        }

        if (preg_match('/^[0-9]+$/', $normalized) !== 1 || (int)$normalized < 1) {
            throw self::invalid(sprintf('%s debe ser un entero positivo; se recibió «%s»', $field, $raw), $field);
        }

        return (int)$normalized;
    }

    /**
     * Entero acotado con valor por defecto (`page`, `per_page`).
     *
     * @throws InvalidArgumentException
     */
    private static function readBoundedInt(mixed $raw, string $field, int $min, int $max, int $default): int
    {
        if ($raw === null) {
            return $default;
        }

        if (is_int($raw)) {
            $value = $raw;
        } elseif (is_string($raw) && trim($raw) !== '' && preg_match('/^[0-9]+$/', trim($raw)) === 1) {
            $value = (int)trim($raw);
        } elseif (is_string($raw) && trim($raw) === '') {
            return $default;
        } else {
            throw self::invalid(sprintf('%s debe ser un entero entre %d y %d', $field, $min, $max), $field);
        }

        if ($value < $min || $value > $max) {
            throw self::invalid(
                sprintf('%s debe estar entre %d y %d; se recibió «%d»', $field, $min, $max, $value),
                $field
            );
        }

        return $value;
    }

    /**
     * Catálogo cerrado en mayúsculas (`status`, `sla_outcome`).
     *
     * @param list<string> $allowed
     *
     * @throws InvalidArgumentException
     */
    private static function readEnum(mixed $raw, string $field, array $allowed): ?string
    {
        if ($raw === null) {
            return null;
        }

        if (!is_string($raw)) {
            throw self::invalid(sprintf('%s debe ser una cadena del catálogo', $field), $field);
        }

        $normalized = strtoupper(trim($raw));
        if ($normalized === '') {
            return null;
        }

        if (!in_array($normalized, $allowed, true)) {
            throw self::invalid(
                sprintf('%s debe ser uno de {%s}; se recibió «%s»', $field, implode(', ', $allowed), $raw),
                $field
            );
        }

        return $normalized;
    }

    /**
     * Búsqueda por código de ticket: recorta espacios y `#` iniciales (`QA-4`).
     *
     * @throws InvalidArgumentException
     */
    private static function readSearchTerm(mixed $raw): ?string
    {
        if ($raw === null) {
            return null;
        }

        if (!is_string($raw)) {
            throw self::invalid('q debe ser una cadena de texto', 'q');
        }

        $normalized = trim(ltrim(trim($raw), '#'));
        if ($normalized === '') {
            return null;
        }

        if (mb_strlen($normalized) > self::MAX_QUERY_LENGTH) {
            throw self::invalid(
                sprintf('q admite como máximo %d caracteres; se recibieron %d', self::MAX_QUERY_LENGTH, mb_strlen($normalized)),
                'q'
            );
        }

        return $normalized;
    }

    /**
     * @throws InvalidArgumentException
     */
    private static function invalid(string $message, string $field): InvalidArgumentException
    {
        return new InvalidArgumentException(sprintf(
            '%s: %s (field: %s).',
            self::INVALID_FILTER_PARAMS,
            $message,
            $field
        ));
    }

    /**
     * @throws InvalidArgumentException
     */
    private static function invalidSheetId(string $message): InvalidArgumentException
    {
        return new InvalidArgumentException(sprintf(
            '%s: sheet_id %s (field: sheet_id).',
            self::INVALID_SHEET_ID,
            $message
        ));
    }
}
