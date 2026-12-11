<?php

declare(strict_types=1);

namespace VendGuard\Application\Service;

use DateTimeImmutable;
use DateTimeZone;
use Throwable;
use VendGuard\Core\Domain\Enum\BatchRecallCampaignStatus;
use VendGuard\Core\Domain\Enum\BatchRecallMachineTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallTargetOrigin;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallVanTargetType;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Exception\BatchRecallForbiddenException;
use VendGuard\Core\Domain\Exception\BatchRecallNotFoundException;
use VendGuard\Core\Domain\Exception\ProductNotFoundException;
use VendGuard\Core\Domain\Model\AuditEvent;
use VendGuard\Core\Domain\Model\BatchRecallCampaign;
use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;
use VendGuard\Core\Domain\Model\BatchRecallVanTarget;
use VendGuard\Core\Domain\Model\VendingProduct;
use VendGuard\Core\Domain\Repository\BatchRecallCampaignRepositoryInterface;
use VendGuard\Core\Domain\Repository\BatchRecallGatewayInterface;
use VendGuard\Core\Domain\Repository\BatchRecallNotificationEnqueuerInterface;
use VendGuard\Core\Domain\Repository\BatchRecallTargetRepositoryInterface;
use VendGuard\Core\Domain\Repository\LocationRepositoryInterface;
use VendGuard\Core\Domain\Repository\TransactionManagerInterface;
use VendGuard\Core\Domain\Repository\UserRepositoryInterface;
use VendGuard\Core\Domain\Repository\VendingProductRepositoryInterface;
use VendGuard\Core\Service\BatchRecallValidator;

/**
 * BatchRecallCampaignService
 *
 * Casos de uso de Coordinación para la retirada sanitaria de lotes (Módulo 41,
 * RF-02, RF-07, RF-08, D2–D6, Q4, Q6, QA-7, Art. II, III.3, V.1 y V.4).
 *
 * **Preview sin mutaciones.** El radar doble se agrupa por máquina sin escribir
 * una sola fila ni encolar un aviso: el Coordinador ve el impacto antes de
 * decidir.
 *
 * **Activación atómica.** En una única transacción: reserva `RET-AAAA-NNNN`,
 * congela producto y coste, crea la campaña, inserta objetivos de máquina,
 * furgoneta y línea M33, bloquea las filas afectadas por `id ASC`, sella
 * `QUARANTINE`, encola `CRITICAL_SANITARY` y audita. Cero objetivos vivos es un
 * resultado válido: el bloqueo global preventivo existe desde el primer segundo.
 *
 * **Cierre y falsa alarma.** El cierre exige cero objetivos pendientes. La
 * anulación exige cero objetivos resueltos, libera los pendientes, restituye la
 * cuarentena solo cuando la aplicó este recall y **no envía correos extra**
 * (QA-7). Ambas transiciones se auditan.
 *
 * **Dossier sanitario.** El Informe A4 omite todo importe y coste (Art. V.4).
 * El CSV de Coordinación sí incluye los importes, sale en UTF-8 BOM con `;`,
 * fechas de `Europe/Madrid` y celdas textuales neutralizadas contra fórmulas.
 *
 * Dogma Vanilla: PHP 8.2+ puro, depende solo de puertos y motores puros.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */
final class BatchRecallCampaignService
{
    public const ACTION_ACTIVATE = 'ACTIVATE_BATCH_RECALL';
    public const ACTION_CLOSE = 'CLOSE_BATCH_RECALL';
    public const ACTION_CANCEL = 'CANCEL_BATCH_RECALL';
    public const ACTION_VIEW = 'VIEW_BATCH_RECALL';
    public const ACTION_VIEW_REPORT = 'VIEW_BATCH_RECALL_REPORT';
    public const ACTION_EXPORT_CSV = 'EXPORT_BATCH_RECALL_CSV';

    private const ROLE_COORDINATOR = 'COORDINATOR';
    private const ROLE_RESTOCKER = 'RESTOCKER';
    private const CSV_SEPARATOR = ';';
    private const CSV_BOM = "\xEF\xBB\xBF";
    private const MADRID = 'Europe/Madrid';

    private BatchRecallCampaignRepositoryInterface $campaigns;
    private BatchRecallTargetRepositoryInterface $targets;
    private BatchRecallGatewayInterface $gateway;
    private VendingProductRepositoryInterface $products;
    private UserRepositoryInterface $users;
    private LocationRepositoryInterface $locations;
    private TransactionManagerInterface $transactions;
    private BatchRecallNotificationEnqueuerInterface $notifications;
    private AuditLogger $audit;

    public function __construct(
        BatchRecallCampaignRepositoryInterface $campaigns,
        BatchRecallTargetRepositoryInterface $targets,
        BatchRecallGatewayInterface $gateway,
        VendingProductRepositoryInterface $products,
        UserRepositoryInterface $users,
        LocationRepositoryInterface $locations,
        TransactionManagerInterface $transactions,
        BatchRecallNotificationEnqueuerInterface $notifications,
        ?AuditLogger $audit = null
    ) {
        $this->campaigns = $campaigns;
        $this->targets = $targets;
        $this->gateway = $gateway;
        $this->products = $products;
        $this->users = $users;
        $this->locations = $locations;
        $this->transactions = $transactions;
        $this->notifications = $notifications;
        $this->audit = $audit ?? new AuditLogger();
    }

    /**
     * Previsualización *dry-run* del doble radar. No escribe ni notifica.
     *
     * @return array<string, mixed>
     *
     * @throws ProductNotFoundException
     * @throws \VendGuard\Core\Domain\Exception\BatchRecallValidationException
     */
    public function preview(int $productId, string $batchCode): array
    {
        $product = $this->productOrFail($productId);
        $batch = BatchRecallValidator::normalizeBatchCode($batchCode);

        $radar = $this->gateway->findRadarCandidates($productId, $batch);
        $machines = $this->aggregateMachines($radar);
        $vanStocks = $this->gateway->findVanStockCandidates($productId, $batch);
        $orderItems = $this->gateway->findLoadingOrderItemCandidates($productId, $batch);

        $active = $this->campaigns->findActiveByProductBatch($productId, $batch);
        $blocking = $this->campaigns->findBlockingByProductBatch($productId, $batch);
        $closed = $blocking !== null && $blocking->getStatus() === BatchRecallCampaignStatus::CLOSED
            ? [$blocking->toCoordinatorArray()]
            : [];

        $direct = 0;
        $mixed = 0;
        foreach ($machines as $machine) {
            if ($machine['target_origin'] === BatchRecallTargetOrigin::DIRECT_LIVE_SLOT->value) {
                $direct++;
            } else {
                $mixed++;
            }
        }

        return [
            'product' => [
                'id' => (int)$product->getId(),
                'sku' => $product->getSku(),
                'name' => $product->getName(),
                'unit_cost_eur' => $product->getUnitCostEur(),
                'requires_cold_chain' => $product->requiresColdChain(),
            ],
            'batch_code' => $batch,
            'already_active' => $active !== null,
            'existing_active_campaign' => $active?->toCoordinatorArray(),
            'previously_closed_campaigns' => $closed,
            'machines' => $machines,
            'van_stocks' => $vanStocks,
            'loading_order_items' => $orderItems,
            'summary' => [
                'machines_direct' => $direct,
                'machines_mixed' => $mixed,
                'machines_total' => count($machines),
                'van_stocks_total' => count($vanStocks),
                'loading_order_items_total' => count($orderItems),
                'estimated_machine_units' => array_sum(array_column($machines, 'estimated_units')),
                'estimated_van_units' => array_sum(array_column($vanStocks, 'quantity_available')),
                'estimated_order_units' => array_sum(array_column($orderItems, 'live_qty')),
            ],
        ];
    }

    /**
     * Activación atómica de la campaña, su cuarentena y sus avisos.
     *
     * @param array<string, mixed> $input product_id, batch_code, alert_reason,
     *   supplier_reference, external_authority_ref.
     *
     * @return array<string, mixed>
     *
     * @throws BatchRecallConflictException|BatchRecallForbiddenException|ProductNotFoundException
     * @throws \VendGuard\Core\Domain\Exception\BatchRecallValidationException
     */
    public function createCampaign(
        array $input,
        int $actorId,
        string $actorRole,
        string $actorName
    ): array {
        $this->assertCoordinator($actorRole, $actorId);

        $productId = (int)($input['product_id'] ?? 0);
        $batch = BatchRecallValidator::normalizeBatchCode((string)($input['batch_code'] ?? ''));
        $alertReason = BatchRecallValidator::validateAlertReason((string)($input['alert_reason'] ?? ''));
        $supplierReference = BatchRecallValidator::validateOptionalReference(
            isset($input['supplier_reference']) ? (string)$input['supplier_reference'] : null,
            'supplier_reference'
        );
        $authorityRef = BatchRecallValidator::validateOptionalReference(
            isset($input['external_authority_ref']) ? (string)$input['external_authority_ref'] : null,
            'external_authority_ref'
        );

        return $this->transactions->runInTransaction(function () use (
            $productId,
            $batch,
            $alertReason,
            $supplierReference,
            $authorityRef,
            $actorId,
            $actorRole,
            $actorName
        ): array {
            $product = $this->productOrFail($productId);

            if ($this->campaigns->findActiveByProductBatch($productId, $batch) !== null) {
                throw BatchRecallConflictException::alreadyActive($productId, $batch);
            }

            $radar = $this->gateway->findRadarCandidates($productId, $batch);
            $machines = $this->aggregateMachines($radar);
            $vanStocks = $this->gateway->findVanStockCandidates($productId, $batch);
            $orderItems = $this->gateway->findLoadingOrderItemCandidates($productId, $batch);

            $machineIds = array_map(static fn (array $row): int => (int)$row['machine_id'], $machines);
            sort($machineIds);
            $this->gateway->lockMachines($machineIds);

            $vanStockIds = array_map(static fn (array $row): int => (int)$row['van_stock_id'], $vanStocks);
            sort($vanStockIds);
            foreach ($vanStockIds as $vanStockId) {
                $this->gateway->lockVanStock($vanStockId);
            }

            $orderIds = array_map(static fn (array $row): int => (int)$row['order_id'], $orderItems);
            sort($orderIds);
            foreach (array_values(array_unique($orderIds)) as $orderId) {
                $this->gateway->lockLoadingOrder($orderId);
            }

            $code = $this->campaigns->reserveNextRecallCode(
                (int)(new DateTimeImmutable('now', new DateTimeZone(self::MADRID)))->format('Y')
            );
            $campaign = $this->campaigns->create(new BatchRecallCampaign(
                null,
                $code,
                $productId,
                $product->getSku(),
                $product->getName(),
                $batch,
                $product->getUnitCostEur(),
                BatchRecallCampaignStatus::ACTIVE,
                $alertReason,
                $supplierReference,
                $authorityRef,
                $actorId,
                null,
                null,
                null,
                null,
                null,
                null
            ));

            $campaignId = (int)$campaign->getId();
            $machineTargets = [];
            foreach ($machines as $machine) {
                $target = $this->targets->insertMachineTarget(new BatchRecallMachineTarget(
                    null,
                    $campaignId,
                    (int)$machine['machine_id'],
                    (string)$machine['machine_code'],
                    (int)$machine['location_id'],
                    (string)$machine['location_name'],
                    BatchRecallTargetOrigin::from((string)$machine['target_origin']),
                    $machine['slot_codes'],
                    (int)$machine['estimated_units'],
                    (string)$machine['sanitary_status'],
                    (bool)$machine['quarantine_applied_by_recall'],
                    BatchRecallMachineTargetStatus::PENDING,
                    null,
                    null,
                    0.0,
                    null,
                    null
                ));
                $machineTargets[] = $target;
                $this->gateway->setMachineSanitaryStatus((int)$machine['machine_id'], 'QUARANTINE');
            }

            $vanTargets = [];
            foreach ($vanStocks as $van) {
                $vanTargets[] = $this->targets->insertVanTarget(new BatchRecallVanTarget(
                    null,
                    $campaignId,
                    BatchRecallVanTargetType::VAN_STOCK,
                    (int)$van['restocker_id'],
                    trim((string)$van['restocker_name']) !== ''
                        ? (string)$van['restocker_name']
                        : 'Reponedor #' . (int)$van['restocker_id'],
                    (int)$van['van_stock_id'],
                    null,
                    null,
                    null,
                    (int)$van['quantity_available'],
                    BatchRecallVanTargetStatus::PENDING,
                    null,
                    false,
                    null,
                    null,
                    null,
                    (float)$van['unit_cost_eur'],
                    0.0,
                    null,
                    null,
                    null
                ));
            }
            foreach ($orderItems as $line) {
                $vanTargets[] = $this->targets->insertVanTarget(new BatchRecallVanTarget(
                    null,
                    $campaignId,
                    BatchRecallVanTargetType::LOADING_ORDER_ITEM,
                    (int)$line['restocker_id'],
                    trim((string)$line['restocker_name']) !== ''
                        ? (string)$line['restocker_name']
                        : 'Reponedor #' . (int)$line['restocker_id'],
                    null,
                    (int)$line['order_id'],
                    (int)$line['item_id'],
                    (string)$line['order_code'],
                    (int)$line['live_qty'],
                    BatchRecallVanTargetStatus::PENDING,
                    null,
                    false,
                    null,
                    null,
                    null,
                    (float)$line['unit_cost_eur'],
                    0.0,
                    null,
                    null,
                    null
                ));
            }

            $restockerIds = [];
            foreach ($machines as $machine) {
                if ($machine['covering_restocker_id'] !== null) {
                    $restockerIds[(int)$machine['covering_restocker_id']] = true;
                }
            }
            foreach ($vanStocks as $van) {
                $restockerIds[(int)$van['restocker_id']] = true;
            }
            foreach ($orderItems as $line) {
                $restockerIds[(int)$line['restocker_id']] = true;
            }
            $restockers = $this->restockerRecipients(array_keys($restockerIds));
            $sites = $this->siteRecipients($machineTargets);

            $queued = $this->notifications->enqueueBatchRecallActivated(
                $campaign,
                $restockers,
                $sites,
                [
                    'recall_code' => $campaign->getRecallCode(),
                    'product_sku' => $campaign->getProductSkuSnapshot(),
                    'product_name' => $campaign->getProductNameSnapshot(),
                    'batch_code' => $campaign->getBatchCode(),
                    'alert_reason' => $campaign->getAlertReason(),
                    'affected_machines_count' => count($machineTargets),
                    'affected_van_targets_count' => count($vanTargets),
                    'event_at' => (new DateTimeImmutable('now', new DateTimeZone(self::MADRID)))->format('c'),
                    'uncovered_machine_codes' => $this->uncoveredMachineCodes($machines),
                ]
            );

            $this->auditEvent(
                self::ACTION_ACTIVATE,
                $campaignId,
                null,
                [
                    'recall_code' => $campaign->getRecallCode(),
                    'status' => $campaign->getStatus()->value,
                    'batch_code' => $campaign->getBatchCode(),
                    'machine_targets' => count($machineTargets),
                    'van_targets' => count($vanTargets),
                    'notifications_queued' => $queued,
                ],
                $actorId,
                $actorRole,
                $actorName
            );

            return $this->campaignPayload(
                $campaign,
                array_map(static fn (BatchRecallMachineTarget $target): array => $target->toCoordinatorArray(), $machineTargets),
                array_map(static fn (BatchRecallVanTarget $target): array => $target->toCoordinatorArray(), $vanTargets),
                $queued
            );
        });
    }

    /**
     * @param array<string, mixed> $filters
     * @return list<array<string, mixed>>
     */
    public function listCampaigns(array $filters = [], int $limit = 50, int $offset = 0): array
    {
        return $this->campaigns->listCampaigns($filters, $limit, $offset);
    }

    /**
     * Objetivos PENDING visibles para el Reponedor en su perímetro y furgoneta.
     *
     * La proyección omite costes, importes y motivos internos (Art. V.4). El
     * perímetro de máquina usa la misma cobertura M31/M37 que la ejecución, de
     * modo que la lista no promete una retirada que el servicio vaya a rechazar.
     *
     * @return array{machines:list<array<string, mixed>>,van_targets:list<array<string, mixed>>,total:int}
     */
    public function pendingForRestocker(int $restockerId): array
    {
        if ($restockerId <= 0) {
            throw BatchRecallForbiddenException::restockerRequired('');
        }

        $campaignRows = $this->campaigns->listCampaigns(['status' => 'ACTIVE'], 200, 0);
        $campaigns = [];
        foreach ($campaignRows as $row) {
            $campaignId = (int)($row['id'] ?? 0);
            if ($campaignId <= 0) {
                continue;
            }
            $campaigns[$campaignId] = $this->campaignBrief($row);
        }

        $machines = [];
        foreach (array_keys($campaigns) as $campaignId) {
            foreach ($this->targets->findPendingMachineTargetsByCampaign($campaignId) as $target) {
                if ($this->gateway->findMachineCoverage($target->getMachineId()) !== $restockerId) {
                    continue;
                }
                $row = $target->toRestockerArray();
                $row['campaign'] = $campaigns[$campaignId];
                $machines[] = $row;
            }
        }

        $vanTargets = [];
        foreach ($this->targets->findPendingVanTargetsByRestocker($restockerId) as $target) {
            $campaignId = $target->getCampaignId();
            if (!isset($campaigns[$campaignId])) {
                continue;
            }
            $row = $target->toRestockerArray();
            $row['campaign'] = $campaigns[$campaignId];
            $vanTargets[] = $row;
        }

        usort($machines, static fn (array $a, array $b): int => [(int)($a['campaign_id'] ?? 0), (int)($a['id'] ?? 0)] <=> [(int)($b['campaign_id'] ?? 0), (int)($b['id'] ?? 0)]);
        usort($vanTargets, static fn (array $a, array $b): int => [(int)($a['campaign_id'] ?? 0), (int)($a['id'] ?? 0)] <=> [(int)($b['campaign_id'] ?? 0), (int)($b['id'] ?? 0)]);

        return [
            'machines' => $machines,
            'van_targets' => $vanTargets,
            'total' => count($machines) + count($vanTargets),
        ];
    }

    /**
     * @param array<string, mixed> $campaign
     * @return array<string, mixed>
     */
    private function campaignBrief(array $campaign): array
    {
        return [
            'id' => (int)($campaign['id'] ?? 0),
            'recall_code' => (string)($campaign['recall_code'] ?? ''),
            'product_id' => (int)($campaign['product_id'] ?? 0),
            'product_sku_snapshot' => (string)($campaign['product_sku_snapshot'] ?? ''),
            'product_name_snapshot' => (string)($campaign['product_name_snapshot'] ?? ''),
            'batch_code' => (string)($campaign['batch_code'] ?? ''),
            'status' => (string)($campaign['status'] ?? ''),
            'created_at' => $campaign['created_at'] ?? null,
        ];
    }

    /**
     * @return array{active_campaigns:int, quarantined_machines:int, pending_van_targets:int, total_estimated_loss_eur:float}
     */
    public function kpis(): array
    {
        return $this->campaigns->kpis();
    }

    /**
     * Detalle completo para Coordinación. La consulta deja rastro de auditoría.
     *
     * @return array<string, mixed>
     *
     * @throws BatchRecallNotFoundException|BatchRecallForbiddenException
     */
    public function detail(int $campaignId, int $actorId, string $actorRole, string $actorName): array
    {
        $this->assertCoordinator($actorRole, $actorId);
        $campaign = $this->campaignOrFail($campaignId);
        $machineTargets = $this->targets->findMachineTargetsByCampaign($campaignId);
        $vanTargets = $this->targets->findVanTargetsByCampaign($campaignId);

        $this->auditEvent(
            self::ACTION_VIEW,
            $campaignId,
            null,
            ['recall_code' => $campaign->getRecallCode()],
            $actorId,
            $actorRole,
            $actorName
        );

        return $this->campaignPayload(
            $campaign,
            array_map(static fn (BatchRecallMachineTarget $target): array => $target->toCoordinatorArray(), $machineTargets),
            array_map(static fn (BatchRecallVanTarget $target): array => $target->toCoordinatorArray(), $vanTargets),
            null
        );
    }

    /**
     * @return array<string, mixed>
     *
     * @throws BatchRecallConflictException|BatchRecallNotFoundException|BatchRecallForbiddenException
     */
    public function close(
        int $campaignId,
        int $actorId,
        string $actorRole,
        string $actorName,
        ?string $closureNotes = null,
        ?string $now = null
    ): array {
        $this->assertCoordinator($actorRole, $actorId);

        return $this->transactions->runInTransaction(function () use (
            $campaignId,
            $actorId,
            $actorRole,
            $actorName,
            $closureNotes,
            $now
        ): array {
            $this->gateway->lockCampaign($campaignId);
            $campaign = $this->campaignOrFail($campaignId);
            if (!$campaign->getStatus()->isActive()) {
                throw BatchRecallConflictException::terminal($campaign->getRecallCode(), $campaign->getStatus()->value);
            }

            $pending = [];
            foreach ($this->targets->findPendingMachineTargetsByCampaign($campaignId) as $target) {
                $pending[] = (int)$target->getId();
            }
            foreach ($this->targets->findPendingVanTargetsByCampaign($campaignId) as $target) {
                $pending[] = (int)$target->getId();
            }
            sort($pending);
            if ($pending !== []) {
                throw BatchRecallConflictException::hasPendingTargets($pending);
            }

            $closed = $campaign->close(
                $actorId,
                $now ?? (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('c'),
                $closureNotes
            );
            if (!$this->campaigns->updateStatus($closed)) {
                throw BatchRecallConflictException::terminal($campaign->getRecallCode(), $campaign->getStatus()->value);
            }

            $this->auditEvent(
                self::ACTION_CLOSE,
                $campaignId,
                ['status' => $campaign->getStatus()->value],
                ['status' => $closed->getStatus()->value, 'recall_code' => $closed->getRecallCode()],
                $actorId,
                $actorRole,
                $actorName
            );

            return $this->campaignPayload($closed, [], [], null);
        });
    }

    /**
     * Anulación por falsa alarma, sin correos adicionales (QA-7).
     *
     * @return array<string, mixed>
     *
     * @throws BatchRecallConflictException|BatchRecallNotFoundException|BatchRecallForbiddenException
     * @throws \VendGuard\Core\Domain\Exception\BatchRecallValidationException
     */
    public function cancel(
        int $campaignId,
        int $actorId,
        string $actorRole,
        string $actorName,
        string $cancelReason,
        ?string $now = null
    ): array {
        $this->assertCoordinator($actorRole, $actorId);
        $reason = BatchRecallValidator::validateCancelReason($cancelReason);

        return $this->transactions->runInTransaction(function () use (
            $campaignId,
            $actorId,
            $actorRole,
            $actorName,
            $reason,
            $now
        ): array {
            $this->gateway->lockCampaign($campaignId);
            $campaign = $this->campaignOrFail($campaignId);
            if (!$campaign->getStatus()->isActive()) {
                throw BatchRecallConflictException::terminal($campaign->getRecallCode(), $campaign->getStatus()->value);
            }

            $machineTargets = $this->targets->findMachineTargetsByCampaign($campaignId);
            $vanTargets = $this->targets->findVanTargetsByCampaign($campaignId);

            $resolved = [];
            foreach (array_merge($machineTargets, $vanTargets) as $target) {
                if ($target->getStatus()->value === 'RESOLVED') {
                    $resolved[] = (int)$target->getId();
                }
            }
            sort($resolved);
            if ($resolved !== []) {
                throw BatchRecallConflictException::hasResolvedTargets($resolved);
            }

            $pendingMachines = array_values(array_filter(
                $machineTargets,
                static fn (BatchRecallMachineTarget $target): bool => $target->getStatus() === BatchRecallMachineTargetStatus::PENDING
            ));

            $cancelled = $campaign->cancel(
                $actorId,
                $now ?? (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('c'),
                $reason
            );
            $released = $this->targets->releaseByCampaign($campaignId);
            if (!$this->campaigns->updateStatus($cancelled)) {
                throw BatchRecallConflictException::terminal($campaign->getRecallCode(), $campaign->getStatus()->value);
            }

            $restored = 0;
            foreach ($pendingMachines as $target) {
                if (!$target->isQuarantineAppliedByRecall()) {
                    continue;
                }

                $machineId = $target->getMachineId();
                if ($this->targets->findPendingMachineTargetsByMachine($machineId) !== []) {
                    continue;
                }
                if ($this->gateway->hasOpenL2SatIncident($machineId)) {
                    continue;
                }

                if ($this->gateway->setMachineSanitaryStatus($machineId, $target->getPreRecallSanitaryStatus())) {
                    $restored++;
                }
            }

            $this->auditEvent(
                self::ACTION_CANCEL,
                $campaignId,
                ['status' => $campaign->getStatus()->value],
                [
                    'status' => $cancelled->getStatus()->value,
                    'recall_code' => $cancelled->getRecallCode(),
                    'released_targets' => $released,
                    'restored_machines' => $restored,
                ],
                $actorId,
                $actorRole,
                $actorName
            );

            return $this->campaignPayload($cancelled, [], [], null) + [
                'released_targets' => $released,
                'restored_machines' => $restored,
            ];
        });
    }

    /**
     * Informe Consolidado A4 sin importes ni costes (Art. V.4).
     *
     * @return array<string, mixed>
     *
     * @throws BatchRecallNotFoundException|BatchRecallForbiddenException
     */
    public function buildOfficialReport(
        int $campaignId,
        int $actorId,
        string $actorRole,
        string $actorName
    ): array {
        $this->assertCoordinator($actorRole, $actorId);
        $campaign = $this->campaignOrFail($campaignId);
        $machineTargets = $this->targets->findMachineTargetsByCampaign($campaignId);
        $vanTargets = $this->targets->findVanTargetsByCampaign($campaignId);

        $machines = [];
        foreach ($machineTargets as $target) {
            $machines[] = [
                'machine_code' => $target->getMachineCodeSnapshot(),
                'location_name' => $target->getLocationNameSnapshot(),
                'slot_codes' => $target->getDetectedSlotCodes(),
                'target_origin' => $target->getTargetOrigin()->value,
                'target_origin_label' => $target->getTargetOrigin()->label(),
                'estimated_affected_units' => $target->getEstimatedAffectedUnits(),
                'discarded_units_count' => $target->getDiscardedUnitsCount(),
                'spoilage_record_id' => $target->getSpoilageRecordId(),
                'status' => $target->getStatus()->value,
                'status_label' => $target->getStatusLabel(),
                'resolved_at' => $target->getResolvedAt(),
            ];
        }

        $vans = [];
        foreach ($vanTargets as $target) {
            $vans[] = [
                'target_type' => $target->getTargetType()->value,
                'target_type_label' => $target->getTargetType()->label(),
                'restocker_name' => $target->getRestockerNameSnapshot(),
                'loading_order_code' => $target->getLoadingOrderCodeSnapshot(),
                'detected_qty' => $target->getDetectedQty(),
                'withdrawn_units_count' => $target->getWithdrawnUnitsCount(),
                'disposal_method' => $target->getDisposalMethod()?->value,
                'disposal_method_label' => $target->getDisposalMethod()?->label(),
                'executed_by' => $target->getExecutedBy(),
                'status' => $target->getStatus()->value,
                'status_label' => $target->getStatusLabel(),
                'resolved_at' => $target->getResolvedAt(),
            ];
        }

        $this->auditEvent(
            self::ACTION_VIEW_REPORT,
            $campaignId,
            null,
            ['recall_code' => $campaign->getRecallCode()],
            $actorId,
            $actorRole,
            $actorName
        );

        return [
            'generated_at' => (new DateTimeImmutable('now', new DateTimeZone(self::MADRID)))->format('c'),
            'campaign' => $campaign->toOfficialReportArray(),
            'summary' => [
                'machines_total' => count($machines),
                'van_targets_total' => count($vans),
                'estimated_affected_units' => array_sum(array_column($machines, 'estimated_affected_units')) + array_sum(array_column($vans, 'detected_qty')),
                'discarded_units' => array_sum(array_map(
                    static fn (array $row): int => (int)($row['discarded_units_count'] ?? 0),
                    $machines
                )),
                'withdrawn_units' => array_sum(array_map(
                    static fn (array $row): int => (int)($row['withdrawn_units_count'] ?? 0),
                    $vans
                )),
            ],
            'machines' => $machines,
            'vans' => $vans,
        ];
    }

    /**
     * CSV de Coordinación: UTF-8 BOM, `;`, Madrid y neutralización Art. V.4.
     *
     * @throws BatchRecallNotFoundException|BatchRecallForbiddenException
     */
    public function exportCsv(
        int $campaignId,
        int $actorId,
        string $actorRole,
        string $actorName
    ): string {
        $this->assertCoordinator($actorRole, $actorId);
        $campaign = $this->campaignOrFail($campaignId);
        $machineTargets = $this->targets->findMachineTargetsByCampaign($campaignId);
        $vanTargets = $this->targets->findVanTargetsByCampaign($campaignId);

        $rows = [[
            'recall_code',
            'status',
            'product_sku',
            'product_name',
            'batch_code',
            'alert_reason',
            'supplier_reference',
            'external_authority_ref',
            'target_type',
            'machine_code',
            'location_name',
            'slot_codes',
            'estimated_units',
            'discarded_units',
            'withdrawn_units',
            'unit_cost_eur',
            'estimated_loss_eur',
            'target_status',
            'resolved_at',
        ]];

        foreach ($machineTargets as $target) {
            $rows[] = $this->csvRow(
                $campaign,
                'MACHINE',
                $target->getMachineCodeSnapshot(),
                $target->getLocationNameSnapshot(),
                implode(' ', $target->getDetectedSlotCodes()),
                $target->getEstimatedAffectedUnits(),
                $target->getDiscardedUnitsCount(),
                null,
                $campaign->getUnitCostSnapshotEur(),
                $target->getEstimatedLossEur(),
                $target->getStatus()->value,
                $target->getResolvedAt()
            );
        }
        foreach ($vanTargets as $target) {
            $rows[] = $this->csvRow(
                $campaign,
                $target->getTargetType()->value,
                $target->getLoadingOrderCodeSnapshot() ?? '',
                $target->getRestockerNameSnapshot(),
                '',
                $target->getDetectedQty(),
                null,
                $target->getWithdrawnUnitsCount(),
                $target->getUnitCostSnapshotEur(),
                $target->getEstimatedLossEur(),
                $target->getStatus()->value,
                $target->getResolvedAt()
            );
        }

        if (count($rows) === 1) {
            $rows[] = $this->csvRow(
                $campaign,
                '',
                '',
                '',
                '',
                0,
                null,
                null,
                $campaign->getUnitCostSnapshotEur(),
                0.0,
                $campaign->getStatus()->value,
                null
            );
        }

        $handle = fopen('php://temp', 'r+');
        if ($handle === false) {
            throw new \RuntimeException('No se pudo preparar el CSV de la retirada sanitaria.');
        }
        foreach ($rows as $row) {
            fputcsv($handle, $row, self::CSV_SEPARATOR, '"', '');
        }
        rewind($handle);
        $body = stream_get_contents($handle);
        fclose($handle);

        $this->auditEvent(
            self::ACTION_EXPORT_CSV,
            $campaignId,
            null,
            ['recall_code' => $campaign->getRecallCode(), 'rows' => count($rows) - 1],
            $actorId,
            $actorRole,
            $actorName
        );

        return self::CSV_BOM . ($body !== false ? $body : '');
    }

    /**
     * @param list<array<string, mixed>> $radar
     * @return list<array<string, mixed>>
     */
    private function aggregateMachines(array $radar): array
    {
        $byMachine = [];
        foreach ($radar as $row) {
            $machineId = (int)$row['machine_id'];
            if (!isset($byMachine[$machineId])) {
                $byMachine[$machineId] = [
                    'machine_id' => $machineId,
                    'machine_code' => (string)$row['machine_code'],
                    'location_id' => (int)$row['location_id'],
                    'location_name' => (string)$row['location_name'],
                    'sanitary_status' => (string)$row['sanitary_status'],
                    'is_seasonal_pause' => (bool)$row['is_seasonal_pause'],
                    'is_blocked_no_access' => (bool)$row['is_blocked_no_access'],
                    'covering_restocker_id' => $row['covering_restocker_id'] !== null
                        ? (int)$row['covering_restocker_id']
                        : null,
                    'slot_codes' => [],
                    'estimated_units' => 0,
                    'origins' => [],
                ];
            }

            $slot = (string)$row['slot_code'];
            if (!in_array($slot, $byMachine[$machineId]['slot_codes'], true)) {
                $byMachine[$machineId]['slot_codes'][] = $slot;
            }
            $byMachine[$machineId]['estimated_units'] += max(0, (int)($row['estimated_units'] ?? 0));
            $byMachine[$machineId]['origins'][(string)$row['impact_origin']] = true;
        }

        ksort($byMachine);
        $machines = [];
        foreach ($byMachine as $machine) {
            $origin = isset($machine['origins'][BatchRecallTargetOrigin::DIRECT_LIVE_SLOT->value])
                ? BatchRecallTargetOrigin::DIRECT_LIVE_SLOT
                : BatchRecallTargetOrigin::MIXED_RECENT_LOAD;
            $slots = $machine['slot_codes'];
            sort($slots);
            $machines[] = [
                'machine_id' => $machine['machine_id'],
                'machine_code' => $machine['machine_code'],
                'location_id' => $machine['location_id'],
                'location_name' => $machine['location_name'],
                'sanitary_status' => $machine['sanitary_status'],
                'is_seasonal_pause' => $machine['is_seasonal_pause'],
                'is_blocked_no_access' => $machine['is_blocked_no_access'],
                'covering_restocker_id' => $machine['covering_restocker_id'],
                'slot_codes' => $slots,
                'estimated_units' => min(BatchRecallMachineTarget::MAX_ESTIMATED_UNITS, $machine['estimated_units']),
                'target_origin' => $origin->value,
                'target_origin_label' => $origin->label(),
                'quarantine_applied_by_recall' => strtoupper($machine['sanitary_status']) !== 'QUARANTINE',
            ];
        }

        return $machines;
    }

    /**
     * @param list<int> $userIds
     * @return list<array{id:int, name:string, email:string, telegram_chat_id:string|null}>
     */
    private function restockerRecipients(array $userIds): array
    {
        $ids = [];
        foreach ($userIds as $userId) {
            $id = (int)$userId;
            if ($id > 0) {
                $ids[$id] = true;
            }
        }
        $ordered = array_keys($ids);
        sort($ordered);

        $recipients = [];
        foreach ($ordered as $userId) {
            $user = $this->users->findById($userId, true);
            if ($user === null) {
                continue;
            }
            $recipients[] = [
                'id' => $user->getId(),
                'name' => $user->getName(),
                'email' => $user->getEmail(),
                'telegram_chat_id' => $user->getTelegramChatId(),
            ];
        }

        return $recipients;
    }

    /**
     * Solo sedes con al menos una máquina recién inmovilizada por este recall.
     *
     * @param list<BatchRecallMachineTarget> $machineTargets
     * @return list<array{location_id:int, location_name:string, address:string, email:string, machine_codes:list<string>}>
     */
    private function siteRecipients(array $machineTargets): array
    {
        $sites = [];
        foreach ($machineTargets as $target) {
            if (!$target->isQuarantineAppliedByRecall()) {
                continue;
            }

            $locationId = $target->getLocationIdSnapshot();
            if (!isset($sites[$locationId])) {
                $location = $this->locations->findById($locationId);
                $sites[$locationId] = [
                    'location_id' => $locationId,
                    'location_name' => $location?->getName() ?? $target->getLocationNameSnapshot(),
                    'address' => $location?->getAddress() ?? '',
                    'email' => $location?->getContactEmail() ?? '',
                    'machine_codes' => [],
                ];
            }
            $code = $target->getMachineCodeSnapshot();
            if (!in_array($code, $sites[$locationId]['machine_codes'], true)) {
                $sites[$locationId]['machine_codes'][] = $code;
            }
        }

        ksort($sites);
        foreach ($sites as &$site) {
            sort($site['machine_codes']);
        }
        unset($site);

        return array_values($sites);
    }

    /**
     * @param list<array<string, mixed>> $machines
     * @return list<string>
     */
    private function uncoveredMachineCodes(array $machines): array
    {
        $codes = [];
        foreach ($machines as $machine) {
            if ($machine['covering_restocker_id'] === null) {
                $codes[] = (string)$machine['machine_code'];
            }
        }
        sort($codes);

        return $codes;
    }

    /**
     * @param list<array<string, mixed>> $machineTargets
     * @param list<array<string, mixed>> $vanTargets
     * @return array<string, mixed>
     */
    private function campaignPayload(
        BatchRecallCampaign $campaign,
        array $machineTargets,
        array $vanTargets,
        ?int $notificationsQueued
    ): array {
        $payload = [
            'campaign' => $campaign->toCoordinatorArray(),
            'machine_targets' => $machineTargets,
            'van_targets' => $vanTargets,
            'counts' => [
                'machine_targets' => count($machineTargets),
                'van_targets' => count($vanTargets),
            ],
        ];
        if ($notificationsQueued !== null) {
            $payload['notifications_queued'] = $notificationsQueued;
        }

        return $payload;
    }

    /**
     * @return array<int, string>
     */
    private function csvRow(
        BatchRecallCampaign $campaign,
        string $targetType,
        string $machineOrOrder,
        string $locationOrRestocker,
        string $slotCodes,
        int $estimatedUnits,
        ?int $discardedUnits,
        ?int $withdrawnUnits,
        float $unitCost,
        float $estimatedLoss,
        string $targetStatus,
        ?string $resolvedAt
    ): array {
        $text = static fn (string $value): string => BatchRecallValidator::neutralizeCsvCell($value);

        return [
            $text($campaign->getRecallCode()),
            $text($campaign->getStatus()->value),
            $text($campaign->getProductSkuSnapshot()),
            $text($campaign->getProductNameSnapshot()),
            $text($campaign->getBatchCode()),
            $text($campaign->getAlertReason()),
            $text($campaign->getSupplierReference() ?? ''),
            $text($campaign->getExternalAuthorityRef() ?? ''),
            $text($targetType),
            $text($machineOrOrder),
            $text($locationOrRestocker),
            $text($slotCodes),
            (string)$estimatedUnits,
            $discardedUnits !== null ? (string)$discardedUnits : '',
            $withdrawnUnits !== null ? (string)$withdrawnUnits : '',
            number_format($unitCost, 2, ',', ''),
            number_format($estimatedLoss, 2, ',', ''),
            $text($targetStatus),
            $text($this->madridDate($resolvedAt)),
        ];
    }

    private function madridDate(?string $value): string
    {
        if ($value === null || trim($value) === '') {
            return '';
        }

        try {
            return (new DateTimeImmutable($value))
                ->setTimezone(new DateTimeZone(self::MADRID))
                ->format('d/m/Y H:i');
        } catch (Throwable) {
            return $value;
        }
    }

    private function productOrFail(int $productId): VendingProduct
    {
        if ($productId <= 0) {
            throw ProductNotFoundException::forId($productId);
        }

        $product = $this->products->findById($productId);
        if ($product === null) {
            throw ProductNotFoundException::forId($productId);
        }

        return $product;
    }

    private function campaignOrFail(int $campaignId): BatchRecallCampaign
    {
        $campaign = $this->campaigns->findById($campaignId);
        if ($campaign === null) {
            throw new BatchRecallNotFoundException($campaignId);
        }

        return $campaign;
    }

    /**
     * @throws BatchRecallForbiddenException
     */
    private function assertCoordinator(string $actorRole, int $actorId): void
    {
        if ($actorId <= 0 || strtoupper(trim($actorRole)) !== self::ROLE_COORDINATOR) {
            throw BatchRecallForbiddenException::coordinatorRequired($actorRole);
        }
    }

    /**
     * @param array<string, mixed>|null $previous
     * @param array<string, mixed> $new
     */
    private function auditEvent(
        string $action,
        int $campaignId,
        ?array $previous,
        array $new,
        int $actorId,
        string $actorRole,
        string $actorName
    ): void {
        $this->audit->logEvent(new AuditEvent(
            null,
            AuditEvent::ENTITY_BATCH_RECALL_CAMPAIGN,
            $campaignId,
            $action,
            $actorId,
            $actorRole,
            $actorName,
            $previous,
            $new
        ));
    }
}
