<?php

declare(strict_types=1);

namespace VendGuard\Application\Service;

use VendGuard\Core\Domain\Repository\UsageReadingRecorderInterface;
use VendGuard\Core\Domain\Repository\UsageWearGatewayInterface;
use VendGuard\Core\Service\UsageCycleDeltaCalculator;

/**
 * UsageWearReadingIntegrator
 *
 * Une los hechos de M39/M34 con el libro mayor de ciclos del Módulo 40 sin
 * acoplar ambos módulos al servicio completo de lecturas (RF-03.1, RF-03.3,
 * Q1, QA-3).
 *
 * - **M39:** todo volcado `.dex` ACTIVE genera su lectura `DEX_AUDIT` en la
 *   misma transacción del alta.
 * - **M34:** una visita `COMPLETED` genera `RESTOCK_ESTIMATED` solo si no trae
 *   `dex_audit_id`, no tiene lectura manual vinculada, existe visita previa y
 *   el consumo físico `max(0, prev.qty_after - curr.qty_before)` de productos
 *   `UNIT` es mayor que cero. La primera visita y `GRAMS`/`SLEEVE` no inventan
 *   ciclos (QA-3). Los carriles vaciados por una retirada M41 resuelta entre
 *   ambas visitas aportan 0 al respaldo (QA-8).
 *
 * Dogma Vanilla: PHP 8.2+ puro, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
final class UsageWearReadingIntegrator
{
    public function __construct(
        private readonly ?UsageReadingRecorderInterface $recorder = null,
        private readonly ?UsageWearGatewayInterface $gateway = null
    ) {
    }

    /**
     * Registra la lectura `DEX_AUDIT` del volcado recién importado.
     */
    public function recordDex(int $dexAuditId, int $machineId): void
    {
        if ($this->recorder === null) {
            return;
        }

        $this->recorder->recordDexReading([
            'dex_audit_id' => $dexAuditId,
            'machine_id' => $machineId,
        ]);
    }

    /**
     * Calcula y registra el respaldo `RESTOCK_ESTIMATED` de una visita M34.
     *
     * @param list<array<string, mixed>> $lines Líneas construidas por M34.
     */
    public function recordRestockEstimate(
        int $restockVisitId,
        int $machineId,
        ?int $dexAuditId,
        array $lines
    ): void {
        if ($this->recorder === null || $this->gateway === null || $dexAuditId !== null) {
            return;
        }

        if ($this->gateway->hasManualUsageReadingForRestockVisit($restockVisitId)) {
            return;
        }

        $previous = $this->gateway->findPreviousCompletedRestockVisitItems($restockVisitId);
        if ($previous === null) {
            return;
        }

        // Las líneas que construye M34 identifican el carril pero no repiten
        // el unit_type del producto. Se toma de la visita previa para que el
        // calculador pueda seguir descartando GRAMS/SLEEVE sin duplicar aquí
        // la fórmula de consumo.
        $unitTypeByProduct = [];
        foreach ($previous['items'] as $item) {
            $productId = (int)($item['product_id'] ?? 0);
            if ($productId > 0) {
                $unitTypeByProduct[$productId] = strtoupper(trim((string)($item['unit_type'] ?? '')));
            }
        }

        $recallSlots = array_map(
            static fn (mixed $slot): string => strtoupper(trim((string)$slot)),
            $this->gateway->findRecallEmptiedSlotCodesBetweenVisits(
                (int)$previous['visit_id'],
                $restockVisitId
            )
        );

        $currentItems = [];
        foreach ($lines as $line) {
            if (is_array($line)) {
                $slotCode = strtoupper(trim((string)($line['slot_code'] ?? '')));
                if ($slotCode !== '' && in_array($slotCode, $recallSlots, true)) {
                    // QA-8: el carril lo vació la retirada; no se inventa un
                    // ciclo de venta sobre género destruido.
                    continue;
                }

                $productId = (int)($line['product_id'] ?? 0);
                $currentUnitType = strtoupper(trim((string)($line['unit_type'] ?? '')));
                if ($currentUnitType === '' && isset($unitTypeByProduct[$productId])) {
                    $line['unit_type'] = $unitTypeByProduct[$productId];
                }
            }
            $currentItems[] = $line;
        }

        $estimatedDelta = (new UsageCycleDeltaCalculator())->calculateEstimatedUnits(
            $previous['items'],
            $currentItems
        );

        if ($estimatedDelta <= 0) {
            return;
        }

        $this->recorder->recordEstimatedReading([
            'restock_visit_id' => $restockVisitId,
            'machine_id' => $machineId,
            'delta_cycles' => $estimatedDelta,
        ]);
    }
}