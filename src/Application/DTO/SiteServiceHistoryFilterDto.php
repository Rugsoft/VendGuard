<?php

declare(strict_types=1);

namespace VendGuard\Application\DTO;

use DateTimeImmutable;
use InvalidArgumentException;
use JsonSerializable;

/**
 * SiteServiceHistoryFilterDto
 *
 * Filtros validados del Archivo Histórico de Actuaciones, SLA y Albaranes A4 en
 * el Portal de Sede (Módulo 43; `RF-01.2`, `C1`, `C3`, `Q5`, `QA-4`).
 *
 * El DTO es la frontera de validación del controlador: cuando el repositorio lo
 * recibe, el mes ya está normalizado y su ventana es semiabierta
 * `[YYYY-MM-01 00:00:00, mes_siguiente-01 00:00:00)` en `Europe/Madrid`, los
 * identificadores son positivos, los catálogos cerrados ya se comprobaron y la
 * paginación cae dentro de `1..50`.
 *
 * `month = 'all'` solo existe en el listado paginado (`Q5`): en ese caso no hay
 * ventana mensual y `fromAt()` / `toExclusiveAt()` son `null`. El resumen
 * mensual y el informe A4 exigen un `YYYY-MM` concreto y lo valida
 * `SiteServiceHistoryFilterValidator::validateMonthQuery()`.
 *
 * Dogma Vanilla: PHP 8.2+ puro, propiedades `readonly`, sin dependencias.
 * Dualismo Lingüístico: código en inglés, mensajes en castellano.
 */
final class SiteServiceHistoryFilterDto implements JsonSerializable
{
    /** Mes completo del histórico, solo en el listado paginado (`Q5`). */
    public const MONTH_ALL = 'all';

    /** Tamaño de página por defecto (`C3`). */
    public const DEFAULT_PER_PAGE = 20;

    /** Techo de página admitido por el contrato (`C3`). */
    public const MAX_PER_PAGE = 50;

    /**
     * @throws InvalidArgumentException Si un mes concreto llega sin ventana.
     */
    public function __construct(
        private readonly string $month,
        private readonly ?DateTimeImmutable $fromAt,
        private readonly ?DateTimeImmutable $toExclusiveAt,
        private readonly ?int $machineId,
        private readonly ?string $status,
        private readonly ?string $slaOutcome,
        private readonly ?string $query,
        private readonly int $page,
        private readonly int $perPage,
    ) {
        if ($this->month !== self::MONTH_ALL && ($this->fromAt === null || $this->toExclusiveAt === null)) {
            throw new InvalidArgumentException(
                'SiteServiceHistoryFilterDto: un mes concreto exige fromAt y toExclusiveAt.'
            );
        }
    }

    /** `YYYY-MM` o `'all'` (`C1`, `Q5`). */
    public function month(): string
    {
        return $this->month;
    }

    /** Inicio inclusivo de la ventana mensual; `null` con `month=all`. */
    public function fromAt(): ?DateTimeImmutable
    {
        return $this->fromAt;
    }

    /** Fin exclusivo de la ventana mensual; `null` con `month=all`. */
    public function toExclusiveAt(): ?DateTimeImmutable
    {
        return $this->toExclusiveAt;
    }

    /** Máquina filtrada; `null` sin filtro (`C2`). */
    public function machineId(): ?int
    {
        return $this->machineId;
    }

    /** `RESOLVED`, `CLOSED` o `CANCELLED`; `null` sin filtro (`C3`). */
    public function status(): ?string
    {
        return $this->status;
    }

    /** `COMPLIANT`, `BREACHED` o `NOT_APPLICABLE`; `null` sin filtro (`C3`). */
    public function slaOutcome(): ?string
    {
        return $this->slaOutcome;
    }

    /** Búsqueda normalizada de `ticket_code` (`QA-4`). */
    public function query(): ?string
    {
        return $this->query;
    }

    public function page(): int
    {
        return $this->page;
    }

    public function perPage(): int
    {
        return $this->perPage;
    }

    /** ¿El listado recorre todo el histórico de la sede? (`Q5`). */
    public function isAllMonths(): bool
    {
        return $this->month === self::MONTH_ALL;
    }

    /**
     * Bloque `filters` del contrato §2.1.
     *
     * @return array{month: string, machine_id: int|null, status: string|null,
     *               sla_outcome: string|null, q: string|null, page: int, per_page: int}
     */
    public function toArray(): array
    {
        return [
            'month' => $this->month,
            'machine_id' => $this->machineId,
            'status' => $this->status,
            'sla_outcome' => $this->slaOutcome,
            'q' => $this->query,
            'page' => $this->page,
            'per_page' => $this->perPage,
        ];
    }

    /**
     * @return array{month: string, machine_id: int|null, status: string|null,
     *               sla_outcome: string|null, q: string|null, page: int, per_page: int}
     */
    public function jsonSerialize(): array
    {
        return $this->toArray();
    }
}
