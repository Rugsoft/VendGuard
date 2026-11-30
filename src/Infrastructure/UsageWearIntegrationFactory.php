<?php

declare(strict_types=1);

namespace VendGuard\Infrastructure;

use PDO;
use VendGuard\Application\Service\AuditLogger;
use VendGuard\Application\Service\MachineUsageReadingService;
use VendGuard\Application\Service\UsageWearConsoleService;
use VendGuard\Application\Service\UsageWearEvaluationService;
use VendGuard\Application\Service\UsageWearOrderService;
use VendGuard\Application\Service\UsageWearReadingIntegrator;
use VendGuard\Application\Service\WearComponentRuleService;
use VendGuard\Core\Service\UsageCycleDeltaCalculator;
use VendGuard\Core\Service\UsageWearValidator;
use VendGuard\Core\Service\WearStageEvaluator;
use VendGuard\Infrastructure\Database\PdoTransactionManager;
use VendGuard\Infrastructure\Repository\PdoAuditLogRepository;
use VendGuard\Infrastructure\Repository\PdoMachineComponentWearRepository;
use VendGuard\Infrastructure\Repository\PdoMachineUsageReadingRepository;
use VendGuard\Infrastructure\Repository\PdoNotificationOutboxRepository;
use VendGuard\Infrastructure\Repository\PdoPreventiveOrderRepository;
use VendGuard\Infrastructure\Repository\PdoUsageWearGateway;
use VendGuard\Infrastructure\Repository\PdoUsageWearRuleRepository;

/**
 * UsageWearIntegrationFactory
 *
 * Compone las dependencias reales de las integraciones del Módulo 40 que ya
 * existen en otros flujos (M39/M34/M05), sin obligar a los controladores a
 * duplicar el cableado de repositorios PDO.
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, sin dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación en castellano.
 */
final class UsageWearIntegrationFactory
{
    public static function evaluator(PDO $pdo, ?PdoUsageWearGateway $gateway = null): UsageWearEvaluationService
    {
        return new UsageWearEvaluationService(
            new PdoUsageWearRuleRepository($pdo),
            new PdoMachineComponentWearRepository($pdo),
            $gateway ?? new PdoUsageWearGateway($pdo),
            new PdoPreventiveOrderRepository($pdo),
            new PdoNotificationOutboxRepository($pdo),
            new WearStageEvaluator(),
            new UsageWearValidator(),
            new AuditLogger(new PdoAuditLogRepository($pdo)),
            new PdoTransactionManager($pdo)
        );
    }

    public static function readingIntegrator(PDO $pdo): UsageWearReadingIntegrator
    {
        $gateway = new PdoUsageWearGateway($pdo);

        return new UsageWearReadingIntegrator(self::readingService($pdo, $gateway), $gateway);
    }

    public static function readingService(PDO $pdo, ?PdoUsageWearGateway $gateway = null): MachineUsageReadingService
    {
        $gateway ??= new PdoUsageWearGateway($pdo);

        return new MachineUsageReadingService(
            new PdoMachineUsageReadingRepository($pdo),
            new PdoMachineComponentWearRepository($pdo),
            $gateway,
            new UsageWearValidator(),
            new UsageCycleDeltaCalculator(),
            new AuditLogger(new PdoAuditLogRepository($pdo)),
            new PdoTransactionManager($pdo),
            self::evaluator($pdo, $gateway)
        );
    }

    public static function ruleService(PDO $pdo, ?PdoUsageWearGateway $gateway = null): WearComponentRuleService
    {
        $gateway ??= new PdoUsageWearGateway($pdo);
        $evaluator = self::evaluator($pdo, $gateway);

        return new WearComponentRuleService(
            new PdoUsageWearRuleRepository($pdo),
            new PdoMachineComponentWearRepository($pdo),
            $gateway,
            new UsageWearValidator(),
            new AuditLogger(new PdoAuditLogRepository($pdo)),
            new PdoTransactionManager($pdo),
            static function (int $machineId) use ($evaluator): void {
                $evaluator->evaluateMachine($machineId);
            }
        );
    }

    public static function orderService(PDO $pdo, ?PdoUsageWearGateway $gateway = null): UsageWearOrderService
    {
        return new UsageWearOrderService(
            new PdoPreventiveOrderRepository($pdo),
            new PdoMachineComponentWearRepository($pdo),
            $gateway ?? new PdoUsageWearGateway($pdo),
            new UsageWearValidator(),
            new AuditLogger(new PdoAuditLogRepository($pdo)),
            new PdoTransactionManager($pdo)
        );
    }

    public static function consoleService(PDO $pdo, ?PdoUsageWearGateway $gateway = null): UsageWearConsoleService
    {
        return new UsageWearConsoleService(
            $gateway ?? new PdoUsageWearGateway($pdo),
            new PdoMachineComponentWearRepository($pdo),
            new PdoUsageWearRuleRepository($pdo),
            new PdoMachineUsageReadingRepository($pdo),
            new WearStageEvaluator(),
            new UsageWearValidator(),
            new AuditLogger(new PdoAuditLogRepository($pdo))
        );
    }
}
