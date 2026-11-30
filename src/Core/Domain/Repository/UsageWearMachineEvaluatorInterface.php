<?php

declare(strict_types=1);

namespace VendGuard\Core\Domain\Repository;

use DateTimeImmutable;

/**
 * Puerto de evaluación del desgaste que consumen las lecturas aplicadas y el
 * barrido/traslado de M05 (Módulo 40, RF-04.2).
 *
 * Dogma Vanilla: PHP 8.2+ puro, contrato sin infraestructura.
 */
interface UsageWearMachineEvaluatorInterface
{
    /**
     * Evalúa una máquina y crea/anexa la orden `USAGE_WEAR` que corresponda.
     *
     * @return array<string, mixed>
     */
    public function evaluateMachine(int $machineId, ?DateTimeImmutable $now = null): array;

    /**
     * Barrido periódico de todas las máquinas con estados de desgaste.
     *
     * @return array{evaluated:int, created:int, appended:int, skipped:int, errors:list<array<string,mixed>>}
     */
    public function evaluateAll(?DateTimeImmutable $now = null): array;
}