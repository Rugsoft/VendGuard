<?php

declare(strict_types=1);

/**
 * BatchRecallConstitutionalTest · T-BRC-11
 *
 * Certifica el blindaje constitucional de la retirada sanitaria de lotes
 * (Módulo 41) sobre PostgreSQL aislado y servicios reales:
 *
 *   1. Opacidad Art. V.4: aviso a la Sede, canal QR, Informe A4 y acta del
 *      Reponedor sin lote, proveedor, motivo interno, notas ni importes.
 *   2. Costes ocultos a RESTOCKER y TECHNICIAN en la ejecución y el listado.
 *   3. Guardas tipadas: `409 ACTIVE_BATCH_RECALL_PENDING` (M29),
 *      `409 ACTIVE_BATCH_RECALL_BLOCKS_TRANSFER` (M04),
 *      `409 RECALLED_BATCH_FORBIDDEN` (M33 y M34), `409 OFFLINE_VISIT_CONFLICT`
 *      (M24), `409 PRIOR_NON_RECALL_QUARANTINE_REQUIRES_TECHNICIAN` (QA-1),
 *      `409 RECALL_HAS_RESOLVED_TARGETS`, `409 RECALL_HAS_PENDING_TARGETS` y
 *      `409 MULTI_CAMPAIGN_RECALL_ACT_NOT_ADJUSTABLE` (QA-4).
 *   4. Reactivación cautelar M04 (QA-9), exclusión M38 (Q5=A) y exclusión M40
 *      de carriles vaciados por recall (QA-8).
 *
 * AISLAMIENTO: esquema `t_brc41_constitutional` creado y borrado con CASCADE.
 *
 * Uso:
 *   source deploy/local/postgres/.env.battery && \
 *       PG_TEST_DSN="$DATABASE_URL" php tests/integration/BatchRecallConstitutionalTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/PostgresMigrationRunner.php';

use VendGuard\Application\DTO\RestockingBiFilterDto;
use VendGuard\Application\Service\AdminMachineService;
use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\BatchRecallCampaignService;
use VendGuard\Application\Service\BatchRecallExecutionService;
use VendGuard\Application\Service\MachineRestockVisitService;
use VendGuard\Application\Service\ProductLoadingOrderService;
use VendGuard\Application\Service\SanitarySpoilageService;
use VendGuard\Core\Domain\Enum\BatchRecallCampaignStatus;
use VendGuard\Core\Domain\Enum\BatchRecallMachineTargetStatus;
use VendGuard\Core\Domain\Enum\BatchRecallTargetOrigin;
use VendGuard\Core\Domain\Exception\BatchRecallConflictException;
use VendGuard\Core\Domain\Exception\MachineTransferBlockedException;
use VendGuard\Core\Domain\Model\BatchRecallCampaign;
use VendGuard\Core\Domain\Model\BatchRecallMachineTarget;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Database\PdoTransactionManager;
use VendGuard\Infrastructure\Notification\NotificationOutboxEnqueuerFactory;
use VendGuard\Infrastructure\Repository\PdoAuditLogRepository;
use VendGuard\Infrastructure\Repository\PdoBatchRecallCampaignRepository;
use VendGuard\Infrastructure\Repository\PdoBatchRecallGateway;
use VendGuard\Infrastructure\Repository\PdoBatchRecallTargetRepository;
use VendGuard\Infrastructure\Repository\PdoInSituRestockVisitGateway;
use VendGuard\Infrastructure\Repository\PdoLocationRepository;
use VendGuard\Infrastructure\Repository\PdoMachinePlanogramRepository;
use VendGuard\Infrastructure\Repository\PdoMachineRepository;
use VendGuard\Infrastructure\Repository\PdoMachineRestockVisitRepository;
use VendGuard\Infrastructure\Repository\PdoNotificationOutboxRepository;
use VendGuard\Infrastructure\Repository\PdoNotificationSettingsRepository;
use VendGuard\Infrastructure\Repository\PdoProductLoadingOrderRepository;
use VendGuard\Infrastructure\Repository\PdoRestockerVanStockRepository;
use VendGuard\Infrastructure\Repository\PdoRestockingBiAnalyticsRepository;
use VendGuard\Infrastructure\Repository\PdoSanitarySpoilageRecordRepository;
use VendGuard\Infrastructure\Repository\PdoUsageWearGateway;
use VendGuard\Infrastructure\Repository\PdoUserRepository;
use VendGuard\Infrastructure\Repository\PdoVendingProductRepository;
use VendGuard\Presentation\Http\Request;
use VendGuard\Presentation\Routing\AppRouter;

const BATCH_RECALL_CONSTITUTIONAL_SCHEMA = 't_brc41_constitutional';

$projectRoot = dirname(__DIR__, 2);
$assertions = 0;
$failures = 0;

$assert = static function (string $what, bool $ok, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    echo ($ok ? '  [OK]  ' : '  [FAIL]') . " {$what}" . ($detail !== '' ? " · {$detail}" : '') . "\n";
    if (!$ok) {
        $failures++;
    }
};

/**
 * Recorre un payload y devuelve las claves o valores con superficie económica.
 *
 * @param array<string, mixed> $payload
 * @return list<string>
 */
$economicLeaks = static function (array $payload) use (&$economicLeaks): array {
    $leaks = [];
    foreach ($payload as $key => $value) {
        if (is_string($key)
            && preg_match('/(unit_cost|estimated_loss|estimated_merchandise_loss|merchandise_loss|loss_eur|importe|coste)/i', $key) === 1
        ) {
            $leaks[] = $key;
        }
        if (is_string($value) && str_contains($value, '€')) {
            $leaks[] = (string)$key . '=€';
        }
        if (is_array($value)) {
            $leaks = array_merge($leaks, $economicLeaks($value));
        }
    }

    return array_values(array_unique($leaks));
};

$conflictCode = static function (callable $operation): ?string {
    try {
        $operation();
    } catch (BatchRecallConflictException $exception) {
        return $exception->getErrorCode();
    } catch (Throwable) {
        return null;
    }

    return null;
};

echo "======================================================================\n";
echo " VENDGUARD · T-BRC-11 · Blindaje constitucional de la retirada sanitaria\n";
echo "======================================================================\n\n";

PostgresFixtureBuilder::gateOrExit();
$pdo = ConnectionFactory::getConnection();
$residue = null;

try {
    PostgresFixtureBuilder::createIsolationSchema($pdo, BATCH_RECALL_CONSTITUTIONAL_SCHEMA);
    PostgresFixtureBuilder::applyRepositorySchema($pdo, $projectRoot);

    $today = (new DateTimeImmutable('now', new DateTimeZone('Europe/Madrid')))->format('Y-m-d');

    $zone = PostgresFixtureBuilder::insertMinimumRow($pdo, 'operational_zones', [], '41', [
        'name' => 'Zona T-BRC-11',
        'is_active' => true,
    ]);
    $zoneId = (int)$zone['id'];
    $location = PostgresFixtureBuilder::insertMinimumRow($pdo, 'locations', [], '41', [
        'zone_id' => $zoneId,
        'name' => 'Sede T-BRC-11',
        'contact_email' => 'sede.tbrc11@vendguard.test',
        'latitude' => 40.4168,
        'longitude' => -3.7038,
    ]);
    $locationB = PostgresFixtureBuilder::insertMinimumRow($pdo, 'locations', [], '42', [
        'zone_id' => $zoneId,
        'name' => 'Sede B T-BRC-11',
        'latitude' => 40.4200,
        'longitude' => -3.7100,
    ]);
    $locationId = (int)$location['id'];
    $locationBId = (int)$locationB['id'];

    $coordinator = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '41', [
        'role' => 'COORDINATOR',
        'name' => 'Coordinación T-BRC-11',
    ]);
    $technician = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '42', [
        'role' => 'TECHNICIAN',
        'name' => 'Técnico T-BRC-11',
    ]);
    $restocker = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '43', [
        'role' => 'RESTOCKER',
        'name' => 'Reponedor T-BRC-11',
        'email' => 'reponedor.tbrc11@vendguard.test',
        'email_key' => 'reponedor.tbrc11@vendguard.test',
    ]);
    $restockerTelegram = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '44', [
        'role' => 'RESTOCKER',
        'name' => 'Reponedor Telegram T-BRC-11',
        'email' => 'reponedor.telegram.tbrc11@vendguard.test',
        'email_key' => 'reponedor.telegram.tbrc11@vendguard.test',
    ]);
    $restockerEmail = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '45', [
        'role' => 'RESTOCKER',
        'name' => 'Reponedor Email T-BRC-11',
        'email' => 'reponedor.email.tbrc11@vendguard.test',
        'email_key' => 'reponedor.email.tbrc11@vendguard.test',
    ]);
    $restockerNoChannel = PostgresFixtureBuilder::insertMinimumRow($pdo, 'users', [], '46', [
        'role' => 'RESTOCKER',
        'name' => 'Reponedor Sin Canal T-BRC-11',
        'email' => 'reponedor.sin.canal.tbrc11@vendguard.test',
        'email_key' => 'reponedor.sin.canal.tbrc11@vendguard.test',
    ]);
    $coordinatorId = (int)$coordinator['id'];
    $technicianId = (int)$technician['id'];
    $restockerId = (int)$restocker['id'];
    $restockerTelegramId = (int)$restockerTelegram['id'];
    $restockerEmailId = (int)$restockerEmail['id'];
    $restockerNoChannelId = (int)$restockerNoChannel['id'];

    PostgresFixtureBuilder::insertMinimumRow($pdo, 'restocker_zone_assignments', [
        'users' => $restocker,
        'operational_zones' => $zone,
    ], '43', [
        'restocker_id' => $restockerId,
        'zone_id' => $zoneId,
        'role_in_zone' => 'PRIMARY',
        'is_primary' => true,
    ]);

    $product = PostgresFixtureBuilder::insertMinimumRow($pdo, 'vending_products', [], '41', [
        'sku' => 'BRC11-PROD',
        'name' => 'Yogur retirado T-BRC-11',
        'category' => 'PERISHABLE_FOOD',
        'unit_type' => 'UNIT',
        'requires_cold_chain' => true,
        'max_shelf_life_days' => 30,
        'unit_cost_eur' => 2.50,
        'sale_price_eur' => 4.00,
    ]);
    $productId = (int)$product['id'];

    $machineA = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $location], '41', [
        'location_id' => $locationId,
        'code' => 'BRC11-MA',
        'machine_type' => 'COMBO',
        'sanitary_status' => 'OK',
    ]);
    $machineB = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $location], '42', [
        'location_id' => $locationId,
        'code' => 'BRC11-MB',
        'machine_type' => 'COMBO',
        'sanitary_status' => 'QUARANTINE',
    ]);
    $machineC = PostgresFixtureBuilder::insertMinimumRow($pdo, 'machines', ['locations' => $location], '43', [
        'location_id' => $locationId,
        'code' => 'BRC11-MC',
        'machine_type' => 'COMBO',
        'sanitary_status' => 'OK',
    ]);
    $machineAId = (int)$machineA['id'];
    $machineBId = (int)$machineB['id'];
    $machineCId = (int)$machineC['id'];
    $pdo->prepare('UPDATE machines SET is_active = FALSE WHERE id = :id')->execute([':id' => $machineCId]);

    PostgresFixtureBuilder::insertMinimumRow($pdo, 'machine_planogram_slots', [
        'machines' => $machineA,
        'vending_products' => $product,
    ], '41', [
        'slot_code' => 'A1',
        'max_capacity' => 10,
        'current_estimated_qty' => 5,
        'current_batch_code' => 'BRC11-LOTE-A',
        'current_expiration_date' => '2027-01-10',
    ]);
    PostgresFixtureBuilder::insertMinimumRow($pdo, 'machine_planogram_slots', [
        'machines' => $machineB,
        'vending_products' => $product,
    ], '42', [
        'slot_code' => 'A1',
        'max_capacity' => 10,
        'current_estimated_qty' => 4,
        'current_batch_code' => 'BRC11-LOTE-B',
        'current_expiration_date' => '2027-01-10',
    ]);
    PostgresFixtureBuilder::insertMinimumRow($pdo, 'machine_planogram_slots', [
        'machines' => $machineC,
        'vending_products' => $product,
    ], '43', [
        'slot_code' => 'A1',
        'max_capacity' => 10,
        'current_estimated_qty' => 2,
        'current_batch_code' => 'BRC11-LOTE-B',
        'current_expiration_date' => '2027-01-10',
    ]);

    $vanStmt = $pdo->prepare(
        'INSERT INTO restocker_van_product_stocks (restocker_id, product_id, batch_code, expiration_date, quantity_available)
         VALUES (:restocker, :product, :batch, :expiration, 3)
         RETURNING id'
    );
    $vanStmt->execute([
        ':restocker' => $restockerId,
        ':product' => $productId,
        ':batch' => 'BRC11-LOTE-A',
        ':expiration' => '2027-01-10',
    ]);
    $vanStockId = (int)$vanStmt->fetchColumn();

    $order = PostgresFixtureBuilder::insertMinimumRow($pdo, 'product_loading_orders', [
        'users' => $restocker,
    ], '41', [
        'order_code' => 'PLO-2026-9411',
        'restocker_id' => $restockerId,
        'created_by' => $restockerId,
        'status' => 'PENDING_PICKING',
    ]);
    $orderId = (int)$order['id'];
    $itemStmt = $pdo->prepare(
        'INSERT INTO product_loading_order_items
            (order_id, product_id, requested_qty, dispatched_qty, batch_code, is_active)
         VALUES (:order_id, :product_id, 2, 2, :batch, TRUE)
         RETURNING id'
    );
    $itemStmt->execute([':order_id' => $orderId, ':product_id' => $productId, ':batch' => 'BRC11-LOTE-A']);
    $orderItemId = (int)$itemStmt->fetchColumn();

    $audit = new AuditLogger(new PdoAuditLogRepository($pdo));
    $campaignRepository = new PdoBatchRecallCampaignRepository($pdo);
    $targetRepository = new PdoBatchRecallTargetRepository($pdo);
    $gateway = new PdoBatchRecallGateway($pdo);

    $campaignService = new BatchRecallCampaignService(
        $campaignRepository,
        $targetRepository,
        $gateway,
        new PdoVendingProductRepository($pdo),
        new PdoUserRepository($pdo),
        new PdoLocationRepository($pdo),
        new PdoTransactionManager($pdo),
        NotificationOutboxEnqueuerFactory::create($pdo),
        $audit
    );
    $executionService = new BatchRecallExecutionService(
        $campaignRepository,
        $targetRepository,
        $gateway,
        new PdoUserRepository($pdo),
        new PdoSanitarySpoilageRecordRepository($pdo),
        new PdoTransactionManager($pdo),
        $audit
    );
    $spoilageService = new SanitarySpoilageService(null, $pdo);
    $loadingService = new ProductLoadingOrderService(
        new PdoProductLoadingOrderRepository($pdo),
        new PdoRestockerVanStockRepository($pdo),
        new PdoVendingProductRepository($pdo),
        new PdoUserRepository($pdo),
        $audit,
        $pdo
    );
    $visitService = new MachineRestockVisitService(
        new PdoMachineRestockVisitRepository($pdo),
        new PdoMachinePlanogramRepository($pdo),
        new PdoRestockerVanStockRepository($pdo),
        new PdoInSituRestockVisitGateway($pdo),
        new PdoTransactionManager($pdo),
        $audit,
        null,
        null,
        null,
        null,
        null,
        null,
        $campaignRepository
    );

    $coordinatorActor = ['id' => $coordinatorId, 'role' => 'COORDINATOR', 'name' => 'Coordinación T-BRC-11'];
    $technicianActor = ['id' => $technicianId, 'role' => 'TECHNICIAN', 'name' => 'Técnico T-BRC-11'];
    $restockerActor = ['id' => $restockerId, 'role' => 'RESTOCKER', 'name' => 'Reponedor T-BRC-11'];

    echo "--- 1. Activación y aviso sanitizado a la Sede (QA-7, Art. V.4) ---\n";

    $activation = $campaignService->createCampaign([
        'product_id' => $productId,
        'batch_code' => 'BRC11-LOTE-A',
        'alert_reason' => 'Alerta sanitaria del proveedor con lote afectado.',
        'supplier_reference' => 'PROV-SECRETO-11',
    ], $coordinatorId, 'COORDINATOR', 'Coordinación T-BRC-11');
    $campaignAId = (int)($activation['campaign']['id'] ?? 0);
    $assert(
        'La campaña nace ACTIVE con máquina, furgoneta y línea M33',
        $campaignAId > 0
            && ($activation['campaign']['status'] ?? '') === 'ACTIVE'
            && (int)($activation['counts']['machine_targets'] ?? 0) === 1
            && (int)($activation['counts']['van_targets'] ?? 0) === 2,
        'campaign=' . $campaignAId . ' counts=' . json_encode($activation['counts'] ?? [])
    );
    $assert(
        'La máquina afectada queda en cuarentena preventiva',
        (string)$pdo->query('SELECT sanitary_status FROM machines WHERE id = ' . $machineAId)->fetchColumn() === 'QUARANTINE'
    );

    $siteRow = $pdo->query(
        "SELECT channel, priority, recipient, recipient_role, recipient_location_id, payload_json
           FROM notification_outbox
          WHERE template = 'BATCH_RECALL_SITE_QUARANTINE_NOTICE'
          ORDER BY id ASC"
    )->fetch(PDO::FETCH_ASSOC);
    $sitePayload = is_array($siteRow) ? (string)$siteRow['payload_json'] : '';
    $siteLeaks = [];
    foreach (['BRC11-LOTE-A', 'PROV-SECRETO-11', 'Alerta sanitaria', 'unit_cost', 'estimated_loss', '€', 'RET-2026'] as $token) {
        if (str_contains($sitePayload, $token)) {
            $siteLeaks[] = $token;
        }
    }
    $assert(
        'QA-7: el aviso a la Sede es EMAIL CRITICAL_SANITARY a su contacto y solo nombra sede y máquinas',
        is_array($siteRow)
            && (string)$siteRow['channel'] === 'EMAIL'
            && (string)$siteRow['priority'] === 'CRITICAL_SANITARY'
            && (string)$siteRow['recipient'] === 'sede.tbrc11@vendguard.test'
            && (string)$siteRow['recipient_role'] === 'LOCATION'
            && (int)$siteRow['recipient_location_id'] === $locationId
            && str_contains($sitePayload, 'BRC11-MA')
            && str_contains($sitePayload, 'Sede T-BRC-11'),
        'fila=' . json_encode(is_array($siteRow) ? ($siteRow['channel'] ?? null) : null) . ' payload=' . $sitePayload
    );
    $assert(
        'Art. V.4: el aviso a la Sede no filtra lote, proveedor, motivo ni importes',
        $sitePayload !== '' && $siteLeaks === [],
        'filtrado: ' . (implode(', ', $siteLeaks) ?: 'ninguno')
    );
    $assert(
        'La alerta interna sí conserva el lote, sin importes',
        (int)$pdo->query(
            "SELECT COUNT(*) FROM notification_outbox
              WHERE template = 'BATCH_RECALL_INTERNAL_ALERT'
                AND priority = 'CRITICAL_SANITARY'
                AND payload_json::text LIKE '%BRC11-LOTE-A%'"
        )->fetchColumn() >= 1
    );

    $channelCampaign = $campaignRepository->create(new BatchRecallCampaign(
        null,
        'RET-2026-9412',
        $productId,
        'BRC11-PROD',
        'Yogur retirado T-BRC-11',
        'BRC11-LOTE-CH',
        2.50,
        BatchRecallCampaignStatus::ACTIVE,
        'Motivo sanitario de prueba suficientemente largo.',
        null,
        null,
        $coordinatorId,
        null,
        null,
        null,
        null,
        null,
        null
    ));
    $channelCampaignId = (int)$channelCampaign->getId();
    $channelOutbox = new PdoNotificationOutboxRepository($pdo);
    $channelSettings = new PdoNotificationSettingsRepository($pdo, $channelOutbox);
    $channelConfig = $channelSettings->findCurrent();
    $channelConfig->updateConfiguration(
        'Canal QA-7 de certificación',
        'https://emergencias.example.org/hook-qa7',
        true,
        $coordinatorId
    );
    $channelSettings->save($channelConfig);
    $previousTelegramToken = getenv('VENDGUARD_TELEGRAM_BOT_TOKEN');
    putenv('VENDGUARD_TELEGRAM_BOT_TOKEN=123456:QA7-CERT');
    try {
        $queuedChannels = NotificationOutboxEnqueuerFactory::create($pdo)->enqueueBatchRecallActivated(
            $channelCampaign,
            [
                [
                    'id' => $restockerTelegramId,
                    'name' => 'Reponedor Telegram T-BRC-11',
                    'email' => 'reponedor.telegram.tbrc11@vendguard.test',
                    'telegram_chat_id' => '123456789',
                ],
                [
                    'id' => $restockerEmailId,
                    'name' => 'Reponedor Email T-BRC-11',
                    'email' => 'reponedor.email.tbrc11@vendguard.test',
                    'telegram_chat_id' => null,
                ],
                [
                    'id' => $restockerNoChannelId,
                    'name' => 'Reponedor Sin Canal T-BRC-11',
                    'email' => 'sin-canal',
                    'telegram_chat_id' => null,
                ],
            ],
            [],
            [
                'recall_code' => 'RET-2026-9412',
                'product_sku' => 'BRC11-PROD',
                'product_name' => 'Yogur retirado T-BRC-11',
                'batch_code' => 'BRC11-LOTE-CH',
                'alert_reason' => 'Motivo sanitario de prueba suficientemente largo.',
                'affected_machines_count' => 1,
                'affected_van_targets_count' => 0,
                'event_at' => (new DateTimeImmutable('now', new DateTimeZone('Europe/Madrid')))->format('c'),
                'uncovered_machine_codes' => [],
            ]
        );
    } finally {
        $channelConfig = $channelSettings->findCurrent();
        $channelConfig->updateConfiguration(
            'Canal QA-7 de certificación',
            'https://emergencias.example.org/hook-qa7',
            false,
            $coordinatorId
        );
        $channelSettings->save($channelConfig);
        if ($previousTelegramToken === false) {
            putenv('VENDGUARD_TELEGRAM_BOT_TOKEN');
        } else {
            putenv('VENDGUARD_TELEGRAM_BOT_TOKEN=' . $previousTelegramToken);
        }
    }

    $channelRows = $pdo->query(
        "SELECT channel, recipient, recipient_user_id, recipient_role, priority, dedup_key
           FROM notification_outbox
          WHERE template = 'BATCH_RECALL_INTERNAL_ALERT'
            AND dedup_key LIKE 'batch_recall:{$channelCampaignId}:RET-2026-9412:internal%'
          ORDER BY id ASC"
    )->fetchAll(PDO::FETCH_ASSOC);
    $rowsByChannel = static fn (string $channel): array => array_values(array_filter(
        $channelRows,
        static fn (array $row): bool => (string)$row['channel'] === $channel
    ));
    $telegramRows = $rowsByChannel('TELEGRAM');
    $emailRows = $rowsByChannel('EMAIL');
    $webhookRows = $rowsByChannel('WEBHOOK');
    $personalUserIds = array_map(
        static fn (array $row): int => (int)$row['recipient_user_id'],
        array_merge($telegramRows, $emailRows)
    );
    $assert(
        'QA-7: Telegram y email por reponedor; sin canal personal no se inventa fila',
        $queuedChannels === 4
        && count($telegramRows) === 1
        && (string)$telegramRows[0]['recipient'] === '123456789'
        && count($emailRows) === 2
        && !in_array($restockerNoChannelId, $personalUserIds, true),
        'queued=' . $queuedChannels . ' · canales=' . json_encode(array_column($channelRows, 'channel'))
    );
    $assert(
        'QA-7: el Webhook corporativo cubre al reponedor sin canal personal',
        count($webhookRows) === 1
        && (string)$webhookRows[0]['recipient'] === 'https://emergencias.example.org/hook-qa7'
        && (string)$webhookRows[0]['recipient_role'] === 'WEBHOOK',
        json_encode($webhookRows, JSON_UNESCAPED_UNICODE) ?: ''
    );
    $assert(
        'QA-7: todas las alertas internas son CRITICAL_SANITARY y no comparten dedup_key',
        count($channelRows) === 4
        && count(array_unique(array_column($channelRows, 'dedup_key'))) === 4
        && count(array_filter(
            $channelRows,
            static fn (array $row): bool => (string)$row['priority'] === 'CRITICAL_SANITARY'
        )) === 4
    );

    echo "\n--- 2. Canal QR y lista del Reponedor sin datos internos (Art. V.4) ---\n";

    $router = AppRouter::create();
    $qrResponse = $router->dispatch(new Request('GET', '/api/qr/scan/BRC11-MA', [], [], []));
    $qrBody = $qrResponse->getBody();
    $qrLeaks = [];
    foreach (['BRC11-LOTE-A', 'RET-2026', 'unit_cost', 'estimated_loss', 'PROV-SECRETO-11', 'Alerta sanitaria'] as $token) {
        if (str_contains($qrBody, $token)) {
            $qrLeaks[] = $token;
        }
    }
    $assert(
        'El canal QR responde 200 sobre la máquina en cuarentena sin filtrar lote, campaña ni costes',
        $qrResponse->getStatusCode() === 200
            && str_contains($qrBody, 'BRC11-MA')
            && $qrLeaks === [],
        'status=' . $qrResponse->getStatusCode() . ' filtrado=' . (implode(', ', $qrLeaks) ?: 'ninguno')
    );

    $pending = $campaignService->pendingForRestocker($restockerId);
    $assert(
        'La lista del Reponedor publica sus tres objetivos sin superficie económica',
        ($pending['total'] ?? 0) === 3
            && count($pending['machines'] ?? []) === 1
            && count($pending['van_targets'] ?? []) === 2
            && $economicLeaks($pending) === [],
        'total=' . ($pending['total'] ?? 'null') . ' fugas=' . json_encode($economicLeaks($pending))
    );

    $report = $campaignService->buildOfficialReport($campaignAId, $coordinatorId, 'COORDINATOR', 'Coordinación T-BRC-11');
    $assert(
        'El Informe Consolidado A4 no contiene claves ni importes económicos',
        $economicLeaks($report) === [],
        'fugas=' . json_encode($economicLeaks($report))
    );

    echo "\n--- 3. Guardas 409 de M29, M04 y M33 ---\n";

    $liftCode = $conflictCode(static fn () => $spoilageService->liftQuarantineWithSpoilageRecord(
        $machineAId,
        [],
        'https://evidencia.vendguard.test/t-brc11.jpg',
        $technicianActor
    ));
    $assert(
        'M29 bloquea el levantamiento genérico con 409 ACTIVE_BATCH_RECALL_PENDING',
        $liftCode === BatchRecallConflictException::ACTIVE_BATCH_RECALL_PENDING,
        (string)$liftCode
    );

    $admin = new AdminMachineService(
        new PdoMachineRepository($pdo),
        new PdoLocationRepository($pdo),
        $audit,
        null,
        $pdo
    );
    $transferCode = null;
    try {
        $admin->transferMachine(
            $machineAId,
            $locationBId,
            'Planta 1',
            'Traslado improcedente durante la retirada.',
            $coordinatorActor
        );
    } catch (MachineTransferBlockedException $exception) {
        $transferCode = $exception->getErrorCode();
    }
    $assert(
        'M04 bloquea el traslado con 409 ACTIVE_BATCH_RECALL_BLOCKS_TRANSFER',
        $transferCode === 'ACTIVE_BATCH_RECALL_BLOCKS_TRANSFER',
        (string)$transferCode
    );

    $dispatchCode = $conflictCode(static fn () => $loadingService->dispatchOrder(
        $orderId,
        [
            'cold_chamber_exit_temp_celsius' => 3.5,
            'items' => [[
                'product_id' => $productId,
                'dispatched_qty' => 2,
                'batch_code' => 'BRC11-LOTE-A',
                'expiration_date' => (new DateTimeImmutable('+5 days'))->format('Y-m-d'),
            ]],
        ],
        $coordinatorActor
    ));
    $assert(
        'M33 bloquea el despacho del lote retirado con 409 RECALLED_BATCH_FORBIDDEN',
        $dispatchCode === BatchRecallConflictException::RECALLED_BATCH_FORBIDDEN,
        (string)$dispatchCode
    );

    echo "\n--- 4. Retirada por Reponedor y opacidad del Acta A4 (QA-6) ---\n";

    $machineTarget = $activation['machine_targets'][0] ?? [];
    $machineTargetId = (int)($machineTarget['id'] ?? 0);
    $recallPayload = [
        'campaign_allocations' => [['campaign_id' => $campaignAId, 'units' => 5]],
        'empty_machine_confirmed' => false,
        'cabin_temp_at_removal' => 7.5,
        'restored_stabilized_temp_c' => 3.5,
        'disposal_method' => 'ON_SITE_ORGANIC_SEALED',
        'evidence_photo_url' => 'https://evidencia.vendguard.test/retirada-brc11.jpg',
        'sanitary_notes' => 'Retirada ejecutada con guantes y doble bolsa sanitaria.',
    ];
    $execution = $executionService->executeMachineRecall(
        $machineAId,
        $recallPayload,
        $restockerId,
        'RESTOCKER',
        'Reponedor T-BRC-11'
    );
    $recordId = (int)($execution['spoilage_record']['id'] ?? 0);
    $assert(
        'El Reponedor ejecuta la máquina y el objetivo queda RESOLVED sin importes',
        $recordId > 0
            && ($execution['targets'][0]['status'] ?? '') === 'RESOLVED'
            && $economicLeaks($execution) === [],
        'acta=' . $recordId . ' fugas=' . json_encode($economicLeaks($execution))
    );

    $officialAct = $spoilageService->getOfficialAct($recordId, $restockerActor);
    $assert(
        'QA-6: el Reponedor lee su Acta BATCH_RECALL sin costes ni motivo interno',
        (string)($officialAct['quarantine_origin'] ?? '') === 'BATCH_RECALL'
            && !array_key_exists('estimated_merchandise_loss_eur', $officialAct)
            && $economicLeaks($officialAct) === []
            && ($officialAct['record_code'] ?? '') === ($execution['spoilage_record']['record_code'] ?? null),
        'origen=' . ($officialAct['quarantine_origin'] ?? '')
    );
    $assert(
        'La máquina se restituye a OK y su target se resuelve una sola vez',
        (string)$pdo->query('SELECT sanitary_status FROM machines WHERE id = ' . $machineAId)->fetchColumn() === 'OK'
            && (int)$pdo->query(
                'SELECT COUNT(*) FROM batch_recall_machine_targets WHERE id = ' . $machineTargetId
                . " AND status = 'RESOLVED'"
            )->fetchColumn() === 1
    );

    $cancelCode = $conflictCode(static fn () => $campaignService->cancel(
        $campaignAId,
        $coordinatorId,
        'COORDINATOR',
        'Coordinación T-BRC-11',
        'Falsa alarma improcedente tras una retirada resuelta.'
    ));
    $assert(
        'La anulación con objetivos resueltos devuelve 409 RECALL_HAS_RESOLVED_TARGETS',
        $cancelCode === BatchRecallConflictException::RECALL_HAS_RESOLVED_TARGETS,
        (string)$cancelCode
    );

    $closePendingCode = $conflictCode(static fn () => $campaignService->close(
        $campaignAId,
        $coordinatorId,
        'COORDINATOR',
        'Coordinación T-BRC-11'
    ));
    $assert(
        'El cierre con furgoneta y línea pendientes devuelve 409 RECALL_HAS_PENDING_TARGETS',
        $closePendingCode === BatchRecallConflictException::RECALL_HAS_PENDING_TARGETS,
        (string)$closePendingCode
    );

    $vanTargetId = 0;
    $orderTargetId = 0;
    foreach ($activation['van_targets'] as $target) {
        if (($target['target_type'] ?? '') === 'VAN_STOCK') {
            $vanTargetId = (int)$target['id'];
        }
        if (($target['target_type'] ?? '') === 'LOADING_ORDER_ITEM') {
            $orderTargetId = (int)$target['id'];
        }
    }
    $vanExecution = $executionService->executeVanStockRecall($vanTargetId, [
        'withdrawn_units_count' => 3,
        'empty_stock_confirmed' => false,
        'disposal_method' => 'ON_SITE_ORGANIC_SEALED',
        'evidence_photo_url' => 'https://evidencia.vendguard.test/furgoneta-brc11.jpg',
        'sanitary_notes' => 'Furgoneta vaciada y bolsa precintada en cámara.',
    ], $restockerId, 'RESTOCKER', 'Reponedor T-BRC-11');
    $assert(
        'La retirada VAN_STOCK pone el saldo a cero y no expone costes',
        ($vanExecution['target']['status'] ?? '') === 'RESOLVED'
            && (int)$vanExecution['quantity_available'] === 0
            && $economicLeaks($vanExecution) === []
            && (int)$pdo->query(
                'SELECT quantity_available FROM restocker_van_product_stocks WHERE id = ' . $vanStockId
            )->fetchColumn() === 0
    );

    $purge = $executionService->purgeOrderItem($orderTargetId, [
        'purge_reason' => 'Lote retirado por alerta sanitaria del proveedor.',
    ], $coordinatorId, 'COORDINATOR', 'Coordinación T-BRC-11');
    $assert(
        'La depuración de la línea M33 resuelve el objetivo y cancela la orden vacía',
        ($purge['target']['status'] ?? '') === 'RESOLVED'
            && ($purge['order_cancelled'] ?? false) === true,
        json_encode($purge, JSON_UNESCAPED_UNICODE) ?: ''
    );

    $closed = $campaignService->close($campaignAId, $coordinatorId, 'COORDINATOR', 'Coordinación T-BRC-11');
    $assert(
        'La campaña sin pendientes se cierra con estado CLOSED',
        ($closed['campaign']['status'] ?? '') === 'CLOSED'
    );

    echo "\n--- 5. Bloqueo M34/M24 del lote retirado ---\n";

    $visitPayload = [
        'status' => 'COMPLETED',
        'cabin_temp_celsius' => 3.5,
        'items' => [[
            'slot_code' => 'A1',
            'qty_added' => 5,
            'loaded_batch_code' => 'BRC11-LOTE-A',
        ]],
    ];
    $onlineVisitCode = $conflictCode(static fn () => $visitService->registerVisit(
        $machineAId,
        $visitPayload,
        $restockerActor
    ));
    $assert(
        'M34 rechaza la visita online con 409 RECALLED_BATCH_FORBIDDEN',
        $onlineVisitCode === BatchRecallConflictException::RECALLED_BATCH_FORBIDDEN,
        (string)$onlineVisitCode
    );
    $offlineVisitCode = $conflictCode(static fn () => $visitService->registerVisit(
        $machineAId,
        $visitPayload + ['client_mutation_id' => 'brc11-offline-0001'],
        $restockerActor
    ));
    $assert(
        'M24 rechaza la visita offline con 409 OFFLINE_VISIT_CONFLICT',
        $offlineVisitCode === BatchRecallConflictException::OFFLINE_VISIT_CONFLICT,
        (string)$offlineVisitCode
    );

    echo "\n--- 6. QA-1: cuarentena previa ajena al recall ---\n";

    $activationB = $campaignService->createCampaign([
        'product_id' => $productId,
        'batch_code' => 'BRC11-LOTE-B',
        'alert_reason' => 'Alerta sanitaria sobre un lote en cuarentena previa.',
    ], $coordinatorId, 'COORDINATOR', 'Coordinación T-BRC-11');
    $campaignBId = (int)($activationB['campaign']['id'] ?? 0);
    $priorTarget = $activationB['machine_targets'][0] ?? [];
    $assert(
        'QA-1: el objetivo nace con quarantine_applied_by_recall = FALSE',
        ($priorTarget['quarantine_applied_by_recall'] ?? true) === false,
        json_encode($priorTarget, JSON_UNESCAPED_UNICODE) ?: ''
    );
    $priorCode = $conflictCode(static fn () => $executionService->executeMachineRecall(
        $machineBId,
        [
            'campaign_allocations' => [['campaign_id' => $campaignBId, 'units' => 4]],
            'empty_machine_confirmed' => false,
            'cabin_temp_at_removal' => 7.5,
            'restored_stabilized_temp_c' => 3.5,
            'disposal_method' => 'ON_SITE_ORGANIC_SEALED',
            'evidence_photo_url' => 'https://evidencia.vendguard.test/qa1-brc11.jpg',
            'sanitary_notes' => 'Intento de retirada por Reponedor sobre cuarentena previa.',
        ],
        $restockerId,
        'RESTOCKER',
        'Reponedor T-BRC-11'
    ));
    $assert(
        'El Reponedor recibe 409 PRIOR_NON_RECALL_QUARANTINE_REQUIRES_TECHNICIAN',
        $priorCode === BatchRecallConflictException::PRIOR_NON_RECALL_QUARANTINE_REQUIRES_TECHNICIAN,
        (string)$priorCode
    );
    $techExecution = $executionService->executeMachineRecall(
        $machineBId,
        [
            'campaign_allocations' => [['campaign_id' => $campaignBId, 'units' => 4]],
            'empty_machine_confirmed' => false,
            'cabin_temp_at_removal' => 7.5,
            'restored_stabilized_temp_c' => 3.5,
            'disposal_method' => 'ON_SITE_ORGANIC_SEALED',
            'evidence_photo_url' => 'https://evidencia.vendguard.test/qa1-brc11.jpg',
            'sanitary_notes' => 'Respaldo SAT con retirada completa y acta firmada.',
        ],
        $technicianId,
        'TECHNICIAN',
        'Técnico T-BRC-11'
    );
    $assert(
        'El Técnico autorizado ejecuta la retirada sin recibir importes',
        ($techExecution['targets'][0]['status'] ?? '') === 'RESOLVED'
            && $economicLeaks($techExecution) === []
    );

    echo "\n--- 7. QA-9: reactivación cautelar M04 ---\n";

    $admin->reactivateMachine($machineCId, $coordinatorActor);
    $reactivatedStatus = (string)$pdo->query(
        'SELECT sanitary_status FROM machines WHERE id = ' . $machineCId
    )->fetchColumn();
    $reactivatedTargets = (int)$pdo->query(
        'SELECT COUNT(*) FROM batch_recall_machine_targets
          WHERE machine_id = ' . $machineCId . ' AND campaign_id = ' . $campaignBId
    )->fetchColumn();
    $assert(
        'QA-9: reactivar una máquina con lote retirado la sella en QUARANTINE y crea el target PENDING',
        $reactivatedStatus === 'QUARANTINE' && $reactivatedTargets === 1,
        $reactivatedStatus . ' · targets=' . $reactivatedTargets
    );

    echo "\n--- 8. QA-4: acta multi-campaña no ajustable ---\n";

    $campaignD = $campaignRepository->create(new BatchRecallCampaign(
        null,
        'RET-2026-9404',
        $productId,
        'BRC11-PROD',
        'Yogur retirado T-BRC-11',
        'BRC11-LOTE-D',
        2.50,
        BatchRecallCampaignStatus::ACTIVE,
        'Motivo sanitario de la campaña auxiliar QA-4.',
        null,
        null,
        $coordinatorId,
        null,
        null,
        null,
        null,
        null,
        null
    ));
    $campaignDId = (int)$campaignD->getId();

    $pdo->prepare(
        "INSERT INTO sanitary_spoilage_records
            (record_code, machine_id, technician_id, registered_by, quarantine_origin,
             discarded_units_count, empty_machine_confirmed, affected_batch_codes,
             cabin_temp_at_removal, restored_stabilized_temp_c, disposal_method,
             evidence_photo_url, sanitary_notes, estimated_merchandise_loss_eur, certificate_code)
         VALUES
            ('ACTA-MERMA-2026-9401', :machine_id, :technician_id, :registered_by, 'BATCH_RECALL',
             4, FALSE, 'BRC11-LOTE-A, BRC11-LOTE-D', 7.5, 3.5, 'ON_SITE_ORGANIC_SEALED',
             'https://evidencia.vendguard.test/qa4-brc11.jpg', 'Acta multi-campaña para QA-4.', 10.00, 'CERT-BRC11-QA4')"
    )->execute([
        ':machine_id' => $machineBId,
        ':technician_id' => $technicianId,
        ':registered_by' => $technicianId,
    ]);
    $multiActId = (int)$pdo->query(
        "SELECT id FROM sanitary_spoilage_records WHERE record_code = 'ACTA-MERMA-2026-9401'"
    )->fetchColumn();

    $linkTarget = static function (int $campaignId) use ($targetRepository, $machineBId, $locationId, $multiActId, $technicianId, $pdo): void {
        $target = $targetRepository->insertMachineTarget(new BatchRecallMachineTarget(
            null,
            $campaignId,
            $machineBId,
            'BRC11-MB',
            $locationId,
            'Sede T-BRC-11',
            BatchRecallTargetOrigin::DIRECT_LIVE_SLOT,
            ['A1'],
            2,
            'QUARANTINE',
            true,
            BatchRecallMachineTargetStatus::PENDING,
            null,
            null,
            0.0,
            null,
            null
        ));
        $pdo->prepare(
            "UPDATE batch_recall_machine_targets
                SET status = 'RESOLVED', spoilage_record_id = :record_id,
                    discarded_units_count = 2, estimated_loss_eur = 5.00,
                    resolved_by = :resolved_by, resolved_at = '2026-12-09 10:00:00+00'
              WHERE id = :id AND status = 'PENDING'"
        )->execute([
            ':record_id' => $multiActId,
            ':resolved_by' => $technicianId,
            ':id' => (int)$target->getId(),
        ]);
    };
    $linkTarget($campaignAId);
    $linkTarget($campaignDId);

    $adjustCode = $conflictCode(static fn () => $spoilageService->adjustLossEstimate(
        $multiActId,
        [
            'estimated_merchandise_loss_eur' => 8.00,
            'loss_adjustment_reason' => 'Ajuste improcedente sobre un acta con dos campañas.',
        ],
        $coordinatorActor
    ));
    $assert(
        'QA-4: el ajuste de un acta vinculada a dos campañas devuelve 409 MULTI_CAMPAIGN_RECALL_ACT_NOT_ADJUSTABLE',
        $adjustCode === BatchRecallConflictException::MULTI_CAMPAIGN_RECALL_ACT_NOT_ADJUSTABLE,
        (string)$adjustCode
    );

    echo "\n--- 9. Exclusiones M38 (Q5=A) y M40 (QA-8) ---\n";

    $pdo->prepare(
        "INSERT INTO sanitary_spoilage_records
            (record_code, machine_id, technician_id, registered_by, quarantine_origin,
             discarded_units_count, empty_machine_confirmed, affected_batch_codes,
             cabin_temp_at_removal, restored_stabilized_temp_c, disposal_method,
             evidence_photo_url, sanitary_notes, estimated_merchandise_loss_eur, certificate_code)
         VALUES
            ('ACTA-MERMA-2026-9402', :machine_id, :technician_id, :registered_by, 'MANUAL_SANITARY_LOCK',
             2, FALSE, 'BRC11-LOTE-A', 7.5, 3.5, 'ON_SITE_ORGANIC_SEALED',
             'https://evidencia.vendguard.test/m38-brc11.jpg', 'Acta no-recall para la merma térmica.', 5.00, 'CERT-BRC11-M38')"
    )->execute([
        ':machine_id' => $machineAId,
        ':technician_id' => $technicianId,
        ':registered_by' => $technicianId,
    ]);
    $thermal = (new PdoRestockingBiAnalyticsRepository($pdo))
        ->fetchThermalRecords(new RestockingBiFilterDto($today, $today));
    $thermalRow = $thermal[0] ?? [];
    $assert(
        'M38 excluye las actas BATCH_RECALL de la merma térmica',
        (int)($thermalRow['records_count'] ?? 0) === 1
            && (int)($thermalRow['discarded_units_count'] ?? 0) === 2,
        json_encode($thermalRow, JSON_UNESCAPED_UNICODE) ?: ''
    );

    $resolvedAt = (string)$pdo->query(
        'SELECT resolved_at FROM batch_recall_machine_targets WHERE id = ' . $machineTargetId
    )->fetchColumn();
    $resolvedTs = (new DateTimeImmutable($resolvedAt))->getTimestamp();
    $insertVisit = $pdo->prepare(
        "INSERT INTO machine_restock_visits
            (visit_code, machine_id, restocker_id, status, started_at, completed_at, cabin_temp_celsius, client_mutation_id)
         VALUES (:code, :machine, :restocker, 'COMPLETED', :started, :completed, 3.5, :mutation)
         RETURNING id"
    );
    $insertVisit->execute([
        ':code' => 'MRV-2026-9401',
        ':machine' => $machineAId,
        ':restocker' => $restockerId,
        ':mutation' => 'brc11-m40-prev-0001',
        ':started' => gmdate('Y-m-d H:i:sP', $resolvedTs - 7200),
        ':completed' => gmdate('Y-m-d H:i:sP', $resolvedTs - 3600),
    ]);
    $previousVisitId = (int)$insertVisit->fetchColumn();
    $insertVisit->execute([
        ':code' => 'MRV-2026-9402',
        ':machine' => $machineAId,
        ':restocker' => $restockerId,
        ':mutation' => 'brc11-m40-curr-0001',
        ':started' => gmdate('Y-m-d H:i:sP', $resolvedTs + 3600),
        ':completed' => gmdate('Y-m-d H:i:sP', $resolvedTs + 7200),
    ]);
    $currentVisitId = (int)$insertVisit->fetchColumn();
    $slotId = (int)$pdo->query(
        "SELECT id FROM machine_planogram_slots WHERE machine_id = " . $machineAId . " AND slot_code = 'A1'"
    )->fetchColumn();
    $insertItem = $pdo->prepare(
        "INSERT INTO machine_restock_visit_items
            (visit_id, slot_id, slot_code, product_id, qty_before, qty_added, qty_after, loaded_batch_code)
         VALUES (:visit, :slot, 'A1', :product, :before, 0, :after, :batch)"
    );
    $insertItem->execute([
        ':visit' => $previousVisitId,
        ':slot' => $slotId,
        ':product' => $productId,
        ':before' => 10,
        ':after' => 10,
        ':batch' => 'BRC11-LOTE-A',
    ]);
    $insertItem->execute([
        ':visit' => $currentVisitId,
        ':slot' => $slotId,
        ':product' => $productId,
        ':before' => 0,
        ':after' => 0,
        ':batch' => null,
    ]);
    $emptied = (new PdoUsageWearGateway($pdo))
        ->findRecallEmptiedSlotCodesBetweenVisits($previousVisitId, $currentVisitId);
    $assert(
        'QA-8: el respaldo M40 detecta el carril vaciado por la retirada entre visitas',
        $emptied === ['A1'],
        json_encode($emptied) ?: ''
    );
} catch (Throwable $exception) {
    $failures++;
    echo '  [FAIL] Excepción no controlada: ' . $exception->getMessage() . "\n";
    echo $exception->getTraceAsString() . "\n";
} finally {
    try {
        PostgresFixtureBuilder::dropIsolationSchema($pdo, BATCH_RECALL_CONSTITUTIONAL_SCHEMA);
        $residue = (int)$pdo->query(
            "SELECT COUNT(*) FROM pg_namespace WHERE nspname = '" . BATCH_RECALL_CONSTITUTIONAL_SCHEMA . "'"
        )->fetchColumn();
    } catch (Throwable $exception) {
        $residue = 'ERROR: ' . $exception->getMessage();
        fwrite(STDERR, "\n[FAIL] No se pudo limpiar el esquema aislado: " . $exception->getMessage() . "\n");
    }
    ConnectionFactory::reset();
}

$assert(
    'Sin residuo de esquema aislado tras el cierre',
    $residue === 0,
    'residue=' . (is_int($residue) ? (string)$residue : (string)$residue)
);

echo "\n======================================================================\n";
echo sprintf(" RESULTADO: %d aserciones · %d fallos\n", $assertions, $failures);
echo "======================================================================\n";

exit(($failures === 0 && $residue === 0) ? 0 : 1);
