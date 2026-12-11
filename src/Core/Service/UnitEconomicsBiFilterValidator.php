<?php

declare(strict_types=1);

namespace VendGuard\Core\Service;

use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;
use VendGuard\Application\DTO\UnitEconomicsBiFilterDto;

/**
 * UnitEconomicsBiFilterValidator
 *
 * Validador puro de los filtros de la Cuenta de Explotación y Rentabilidad Real
 * por Máquina y Sede (Módulo 42; `RF-01.1`, `RF-01.2`, `C1`, `C3`, `Q6`).
 *
 * Reglas que muerde, en el orden del contrato (§4):
 *
 *   1. **Ventana por defecto (`RF-01.1`).** Sin `from` ni `to`, se aplican los
 *      últimos `30` días naturales en `Europe/Madrid`: desde `today - 29 days`
 *      hasta `today`, ambos inclusive. El reloj se inyecta para que la prueba sea
 *      reproducible; sin reloj se lee el del servidor y se convierte a la zona
 *      de negocio antes de extraer la fecha civil.
 *   2. **Par obligatorio (`C3`).** Informar solo una de las dos fechas es
 *      `400 INVALID_FILTER_PARAMS`; el campo culpable viaja en el mensaje para
 *      que el controlador lo publique en `error.details.field`.
 *   3. **Fechas civiles estrictas.** Formato exacto `YYYY-MM-DD` y fecha real:
 *      `2026-02-30` se rechaza en vez de corregirse en silencio.
 *   4. **Orden y techo.** `from <= to` y `(to - from) + 1 <= 366` días
 *      naturales inclusivos. Las fechas futuras (`to > today`) están admitidas
 *      expresamente.
 *   5. **Identificadores y catálogos.** `zone_id` y `location_id` ausentes o
 *      vacíos se normalizan a `null`; informados, deben ser enteros estrictamente
 *      positivos (`>= 1`). `machine_type` y `profitability_status` solo admiten
 *      los valores de sus listas blancas, con comparación sensible a mayúsculas.
 *
 * Un identificador positivo inexistente no se rechaza aquí: el repositorio
 * devuelve `200 OK` vacío (`Q6`). El validador solo juzga la sintaxis.
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias, sin E/S.
 * Dualismo Lingüístico: código en inglés, mensajes en castellano.
 */
final class UnitEconomicsBiFilterValidator
{
    /** Código del contrato REST para el filtro inválido (`C3`). */
    public const INVALID_FILTER_PARAMS = UnitEconomicsBiFilterDto::INVALID_FILTER_PARAMS;

    /** Forma canónica de una fecha civil del contrato. */
    private const DATE_PATTERN = '/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/';

    /**
     * Normaliza y valida los parámetros de consulta del informe BI.
     *
     * @param array<string, mixed> $query Parámetros `query` sin filtrar.
     * @param DateTimeImmutable|null $now Instante de referencia; `null` usa el
     *                                    reloj del servidor. La fecha civil se
     *                                    extrae siempre en `Europe/Madrid`.
     *
     * @throws InvalidArgumentException Con `INVALID_FILTER_PARAMS` si el filtro
     *                                  no cumple el contrato.
     */
    public static function validate(array $query, ?DateTimeImmutable $now = null): UnitEconomicsBiFilterDto
    {
        $referenceToday = self::civilDateInBusinessTimezone($now);

        $from = self::readDate($query, 'from');
        $to = self::readDate($query, 'to');

        if ($from === null && $to === null) {
            $from = self::shiftDays($referenceToday, -(UnitEconomicsBiFilterDto::DEFAULT_WINDOW_DAYS - 1));
            $to = $referenceToday;
        } elseif ($from === null) {
            throw self::invalid('from es obligatorio cuando se informa to', 'from');
        } elseif ($to === null) {
            throw self::invalid('to es obligatorio cuando se informa from', 'to');
        }

        return new UnitEconomicsBiFilterDto(
            $from,
            $to,
            self::readOptionalId($query, 'zone_id'),
            self::readOptionalId($query, 'location_id'),
            self::readOptionalCatalog($query, 'machine_type', UnitEconomicsBiFilterDto::MACHINE_TYPES),
            self::readOptionalCatalog($query, 'profitability_status', UnitEconomicsBiFilterDto::PROFITABILITY_STATUSES)
        );
    }

    /**
     * Lee una fecha del query; `null` si el parámetro no viaja o va vacío.
     *
     * @param array<string, mixed> $query
     *
     * @throws InvalidArgumentException
     */
    private static function readDate(array $query, string $field): ?string
    {
        if (!array_key_exists($field, $query) || $query[$field] === null) {
            return null;
        }

        $value = $query[$field];
        if (!is_string($value)) {
            throw self::invalid(sprintf('%s debe ser una cadena YYYY-MM-DD', $field), $field);
        }

        $normalized = trim($value);
        if ($normalized === '') {
            return null;
        }

        $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $normalized);
        if (preg_match(self::DATE_PATTERN, $normalized) !== 1
            || $parsed === false
            || $parsed->format('Y-m-d') !== $normalized
        ) {
            throw self::invalid(sprintf(
                '%s debe ser una fecha civil real en formato YYYY-MM-DD; se recibió «%s»',
                $field,
                $value
            ), $field);
        }

        return $normalized;
    }

    /**
     * Lee un identificador opcional; `null` si no viaja o va vacío.
     *
     * @param array<string, mixed> $query
     *
     * @throws InvalidArgumentException
     */
    private static function readOptionalId(array $query, string $field): ?int
    {
        if (!array_key_exists($field, $query) || $query[$field] === null) {
            return null;
        }

        $value = $query[$field];

        if (is_int($value)) {
            if ($value < 1) {
                throw self::invalid(sprintf('%s debe ser un entero positivo; se recibió «%d»', $field, $value), $field);
            }

            return $value;
        }

        if (!is_string($value)) {
            throw self::invalid(sprintf('%s debe ser un entero positivo', $field), $field);
        }

        $normalized = trim($value);
        if ($normalized === '') {
            return null;
        }

        if (preg_match('/^[0-9]+$/', $normalized) !== 1 || (int)$normalized < 1) {
            throw self::invalid(sprintf(
                '%s debe ser un entero positivo; se recibió «%s»',
                $field,
                $value
            ), $field);
        }

        return (int)$normalized;
    }

    /**
     * Lee un valor de lista blanca; `null` si no viaja o va vacío.
     *
     * @param array<string, mixed> $query
     * @param list<string> $whitelist
     *
     * @throws InvalidArgumentException
     */
    private static function readOptionalCatalog(array $query, string $field, array $whitelist): ?string
    {
        if (!array_key_exists($field, $query) || $query[$field] === null) {
            return null;
        }

        $value = $query[$field];
        if (!is_string($value)) {
            throw self::invalid(sprintf('%s debe ser una cadena de la lista blanca', $field), $field);
        }

        $normalized = trim($value);
        if ($normalized === '') {
            return null;
        }

        if (!in_array($normalized, $whitelist, true)) {
            throw self::invalid(sprintf(
                '%s debe ser uno de {%s}; se recibió «%s»',
                $field,
                implode(', ', $whitelist),
                $value
            ), $field);
        }

        return $normalized;
    }

    /**
     * Desplaza una fecha civil en días naturales sin cruzar zonas horarias.
     *
     * @throws InvalidArgumentException
     */
    private static function shiftDays(string $date, int $days): string
    {
        $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', trim($date));
        if ($parsed === false) {
            throw self::invalid('la fecha de referencia del informe no es válida', 'from');
        }

        return $parsed->modify(sprintf('%+d days', $days))->format('Y-m-d');
    }

    private static function civilDateInBusinessTimezone(?DateTimeImmutable $now): string
    {
        $instant = $now ?? new DateTimeImmutable('now');

        return $instant
            ->setTimezone(new DateTimeZone(UnitEconomicsBiFilterDto::TIMEZONE))
            ->format('Y-m-d');
    }

    /**
     * @param array<string, mixed> $context
     */
    private static function invalid(string $message, string $field, array $context = []): InvalidArgumentException
    {
        $suffix = $context === [] ? '' : ' ' . json_encode($context, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        return new InvalidArgumentException(sprintf(
            '%s: %s (field: %s).%s',
            self::INVALID_FILTER_PARAMS,
            $message,
            $field,
            $suffix
        ));
    }
}
