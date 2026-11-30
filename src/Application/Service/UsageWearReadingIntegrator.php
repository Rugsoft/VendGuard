<?php

declare(strict_types=1);

namespace VendGuard\Application\Service;

use VendGuard\Core\Domain\Repository\UsageReadingRecorderInterface;
use VendGuard\Core\Domain\Repository\UsageWearGatewayInterface;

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
 *   ciclos (QA-3).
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

        $currentQtyBefore = [];
        foreach ($lines as $line) {
            $productId = (int)($line['product_id'] ?? 0);
            if ($productId > 0) {
                $currentQtyBefore[$productId] = (int)($line['qty_before'] ?? 0);
            }
        }

        $estimatedDelta = 0;
        foreach ($previous['items'] as $item) {
            $productId = (int)($item['product_id'] ?? 0);
            if ($productId <= 0
                || strtoupper((string)($item['unit_type'] ?? '')) !== 'UNIT'
                || !array_key_exists($productId, $currentQtyBefore)) {
                continue;
            }

            $estimatedDelta += max(0, (int)($item['qty_after'] ?? 0) - $currentQtyBefore[$productId]);
        }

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