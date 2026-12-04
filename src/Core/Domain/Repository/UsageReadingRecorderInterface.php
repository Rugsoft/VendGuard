<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Repository;

/**
 * Puerto de escritura del libro mayor de ciclos que consumen las integraciones
 * automáticas M39/M34 (Módulo 40, RF-03.1, RF-03.3, QA-3).
 *
 * La implementación real es `MachineUsageReadingService`; este contrato permite
 * que las integraciones de otros módulos dependan solo de las dos operaciones
 * necesarias y no de todo el servicio de aplicación.
 *
 * Dogma Vanilla: PHP 8.2+ puro, contrato sin infraestructura.
 */
interface UsageReadingRecorderInterface
{
    /**
     * Ingesta automática de un volcado `.dex` ACTIVE (RF-03.1).
     *
     * @param array<string, mixed> $input
     * @return array{reading:\VendGuard\Core\Domain\Model\MachineUsageReading, idempotent_replay:bool, state_updates:int}
     */
    public function recordDexReading(array $input): array;

    /**
     * Respaldo estimado de una visita M34 COMPLETED, solo `UNIT` (RF-03.3).
     *
     * @param array<string, mixed> $input
     * @return array{reading:\VendGuard\Core\Domain\Model\MachineUsageReading, idempotent_replay:bool, state_updates:int}|null
     */
    public function recordEstimatedReading(array $input): ?array;
}