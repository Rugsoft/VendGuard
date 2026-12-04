<?php

declare(strict_types=1);

/**
 * PdoUsageWearRepositoryTest · T-UWM-06
 *
 * Certifica la capa de infraestructura PDO del mantenimiento preventivo por
 * desgaste real (Módulo 40, Tablas 55–58; RF-01.2, RF-02–RF-08, RNF-01, D3,
 * Q3, Q4, QA-1–QA-5, Art. II.2, Art. III.1, Art. III.3, Art. V.1 y V.4).
 *
 * QUÉ SE CERTIFICA, Y POR QUÉ ASÍ
 *
 *   1. **Reglas por modelo (Tabla 55).** Alta, lectura por modelo/clave,
 *      actualización, baja y reactivación lógica; el duplicado activo de la
 *      pareja `(machine_model_key, component_code)` se rechaza con
 *      `409 WEAR_RULE_ALREADY_EXISTS` y nunca con un borrado físico.
 *   2. **Libro mayor de lecturas (Tabla 56).** Idempotencia por
 *      `(recorded_by, client_mutation_id)`, `dex_audit_id` y
 *      `restock_visit_id`; la única escritura admitida es `ACTIVE` → `VOIDED`
 *      sobre `MANUAL_*`; la cadena de deltas ignora anuladas y lecturas
 *      fuera de orden; y `source_dex_voided` se detecta leyendo el estado del
 *      volcado M39 enlazado.
 *   3. **Estados de desgaste (Tabla 57).** Inicialización base idempotente por
 *      regla activa del modelo, actualización atómica de contadores y exclusión
 *      de estados obsoletos por regla inactiva o cambio de modelo (QA-4), sin
 *      borrar la fila histórica.
 *   4. **Gateway transaccional.** `SELECT ... FOR UPDATE OF m` sobre `machines`
 *      (RNF-01), perímetro del Reponedor/Técnico, avería térmica abierta,
 *      stock M18, estado del `.dex`, orden `USAGE_WEAR` abierta (incluida
 *      `EXPIRED`), anexión idempotente de ítems y cierre con `result = NULL`.
 *   5. **Aislamiento sanitario M05 (QA-1, QA-5).** `hasActiveOrPendingOrder()`,
 *      los contadores `expired`/`due_soon` del dashboard y el listado de
 *      Coordinación excluyen `order_type = 'USAGE_WEAR'`: lo mecánico no
 *      contamina el circuito sanitario ni el albarán externo.
 *
 * AISLAMIENTO: la suite usa la máquina 4 (`VEND-0301`, modelo *Sanden Vendo
 * G-Drink*), la 1 y la 3; crea sus propias reglas `fixture uwm06%`, lecturas
 * `USR-2026-99NN`, volcados `DEX-2026-96NN`, visitas `MRV-2026-96NN` y órdenes
 * `UWM06-%`, y las purga en el `finally` con la ventana de purga del arnés.
 * No modifica ninguna fila maestra ni las reglas sembradas del Módulo 40.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/ConnectionFactory.php';

use VendGuard\Core\Domain\Enum\UsageReadingDeltaSource;
use VendGuard\Core\Domain\Enum\UsageReadingSource;
use VendGuard\Core\Domain\Enum\UsageReadingStatus;
use VendGuard\Core\Domain\Enum\UsageWearItemOutcome;
use VendGuard\Core\Domain\Enum\WearAlertStage;
use VendGuard\Core\Domain\Enum\WearResetSource;
use VendGuard\Core\Domain\Exception\UsageWearConflictException;
use VendGuard\Core\Domain\Model\MachineComponentWearState;
use VendGuard\Core\Domain\Model\MachineUsageReading;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Domain\Model\PreventiveOrderWearItem;
use VendGuard\Infrastructure\Database\ConnectionFactory;
use VendGuard\Infrastructure\Repository\PdoMachineComponentWearRepository;
use VendGuard\Infrastructure\Repository\PdoMachineUsageReadingRepository;
use VendGuard\Infrastructure\Repository\PdoPreventiveOrderRepository;
use VendGuard\Infrastructure\Repository\PdoUsageWearGateway;
use VendGuard\Infrastructure\Repository\PdoUsageWearRuleRepository;

echo "======================================================================\n";
echo " VendGuard · Integración · PdoUsageWearRepositoryTest (T-UWM-06)\n";
echo "======================================================================\n\n";

$pdo = ConnectionFactory::getConnection();
$rules = new PdoUsageWearRuleRepository($pdo);
$readings = new PdoMachineUsageReadingRepository($pdo);
$wear = new PdoMachineComponentWearRepository($pdo);
$gateway = new PdoUsageWearGateway($pdo);
$orders = new PdoPreventiveOrderRepository($pdo);

$failures = 0;
$assertions = 0;

$assert = function (string $caseTitle, bool $condition, string $message = '') use (&$failures, &$assertions): void {
    $assertions++;
    if ($condition) {
        echo "  [PASS] {$caseTitle}\n";
    } else {
        echo "  [FAIL] {$caseTitle}\n";
        if ($message !== '') {
            echo "         Motivo: {$message}\n";
        }
        $failures++;
    }
};

$assertThrows = function (
    string $caseTitle,
    callable $operation,
    string $expectedClass,
    ?string $expectedCode = null
) use (&$failures, &$assertions): void {
    $assertions++;
    try {
        $operation();
        echo "  [FAIL] {$caseTitle}\n";
        echo "         Motivo: no se lanzó ninguna excepción.\n";
        $failures++;
    } catch (Throwable $exception) {
        $matchesClass = $exception instanceof $expectedClass;
        $matchesCode = $expectedCode === null
            || (method_exists($exception, 'getErrorCode') && $exception->getErrorCode() === $expectedCode);
        if ($matchesClass && $matchesCode) {
            echo "  [PASS] {$caseTitle}\n";
            return;
        }
        echo "  [FAIL] {$caseTitle}\n";
        echo "         Motivo: " . get_class($exception) . ' · ' . $exception->getMessage() . "\n";
        $failures++;
    }
};

$assertSqlState = function (string $caseTitle, callable $operation, string $expectedState) use (&$failures, &$assertions): void {
    $assertions++;
    try {
        $operation();
        echo "  [FAIL] {$caseTitle}\n";
        echo "         Motivo: el motor aceptó una fila que debía colisionar.\n";
        $failures++;
    } catch (PDOException $exception) {
        if ((string)$exception->getCode() === $expectedState) {
            echo "  [PASS] {$caseTitle}\n";
            return;
        }
        echo "  [FAIL] {$caseTitle}\n";
        echo "         Motivo: SQLSTATE " . $exception->getCode() . ' en lugar de ' . $expectedState . ".\n";
        $failures++;
    }
};

$cleanup = static function (PDO $pdo): void {
    TestDataCleaner::withPurgeWindow($pdo, static function () use ($pdo): void {
        $orderIds = "SELECT id FROM preventive_orders WHERE order_code LIKE 'UWM06-%'";
        $pdo->exec("DELETE FROM preventive_order_wear_items WHERE preventive_order_id IN ({$orderIds})");
        $pdo->exec("
            DELETE FROM machine_component_wear_states
            WHERE machine_id = 4
               OR rule_id IN (
                   SELECT id FROM machine_wear_component_rules
                    WHERE machine_model_key LIKE 'fixture uwm06%'
                       OR component_code LIKE 'UWM06_%'
               )
        ");
        // Los restos de ejecuciones anteriores en el bloque histórico 96NN se purgan
        // por código exacto: `USR-2026-9608` puede ser una lectura real del banco
        // compartido y no debe borrarse.
        $pdo->exec(
            "DELETE FROM machine_usage_readings
              WHERE reading_code IN (
                  'USR-2026-9601', 'USR-2026-9602', 'USR-2026-9603', 'USR-2026-9604',
                  'USR-2026-9605', 'USR-2026-9606', 'USR-2026-9607'
              )"
        );
        $pdo->exec("DELETE FROM machine_usage_readings WHERE reading_code LIKE 'USR-2026-99%'");
        $pdo->exec("DELETE FROM preventive_orders WHERE order_code LIKE 'UWM06-%'");
        $pdo->exec("DELETE FROM machine_wear_component_rules WHERE component_code LIKE 'UWM06_%'");
        $pdo->exec("DELETE FROM machine_dex_audits WHERE audit_code LIKE 'DEX-2026-96%'");
        $pdo->exec("DELETE FROM machine_restock_visit_items WHERE visit_id IN (SELECT id FROM machine_restock_visits WHERE visit_code LIKE 'MRV-2026-96%')");
        $pdo->exec("DELETE FROM machine_restock_visits WHERE visit_code LIKE 'MRV-2026-96%'");
    });
};

$cleanup($pdo);

try {
    // =================================================================
    // 0. Contexto canónico
    // =================================================================
    $machine = $pdo->query(
        "SELECT id, code, model, location_id, machine_type FROM machines WHERE code = 'VEND-0301'"
    )->fetch(PDO::FETCH_ASSOC);
    if (!is_array($machine)) {
        throw new RuntimeException('La máquina VEND-0301 no existe en el banco de pruebas.');
    }
    $machineId = (int)$machine['id'];
    $machineCode = (string)$machine['code'];
    $machineType = (string)$machine['machine_type'];
    $modelKey = MachineWearComponentRule::normalizeModelKey((string)$machine['model']);

    $coordinatorId = (int)$pdo->query(
        "SELECT id FROM users WHERE email_key = 'coordinacion@vendguard.internal'"
    )->fetchColumn();
    $restockerId = (int)$pdo->query(
        "SELECT id FROM users WHERE email_key = 'lucia.repostaje@vendguard.internal'"
    )->fetchColumn();
    $technicianId = (int)$pdo->query(
        "SELECT id FROM users WHERE email_key = 'jordi.ruta@vendguard.internal'"
    )->fetchColumn();

    $machineOneId = (int)$pdo->query("SELECT id FROM machines WHERE code = 'VEND-0101'")->fetchColumn();
    $machineThreeId = (int)$pdo->query("SELECT id FROM machines WHERE code = 'VEND-0201'")->fetchColumn();

    echo "· Máquina base: {$machineCode} (#{$machineId}) · modelo «" . $machine['model'] . "»\n";
    echo "· Clave de modelo: «{$modelKey}»\n\n";

    // =================================================================
    // 1. Reglas por modelo (Tabla 55)
    // =================================================================
    echo "1. Reglas por modelo (Tabla 55)\n";

    $ruleA = $rules->create(new MachineWearComponentRule(
        null,
        (string)$machine['model'],
        'uwm06_brewer',
        'Grupo de café',
        1000,
        90,
        365,
        null,
        'Regla de prueba UWM06 del grupo de café.',
        true,
        $coordinatorId,
        $coordinatorId
    ));
    $assert('1.1 El alta devuelve identificador de fila', $ruleA->getId() !== null && $ruleA->getId() > 0);
    $assert('1.2 La clave de modelo se normaliza como M28', $ruleA->getMachineModelKey() === $modelKey, $ruleA->getMachineModelKey());
    $assert('1.3 El código de componente se normaliza a mayúsculas', $ruleA->getComponentCode() === 'UWM06_BREWER', $ruleA->getComponentCode());

    $loadedRule = $rules->findById((int)$ruleA->getId());
    $assert(
        '1.4 findById devuelve la regla completa',
        $loadedRule !== null
            && $loadedRule->getComponentName() === 'Grupo de café'
            && $loadedRule->getCycleLimit() === 1000
            && $loadedRule->getWarningThresholdPct() === 90
            && $loadedRule->getMaxIntervalDays() === 365
            && $loadedRule->isActive()
    );

    $ruleB = $rules->create(new MachineWearComponentRule(
        null,
        (string)$machine['model'],
        'UWM06_GRINDER',
        'Molino',
        2000,
        85,
        90,
        null,
        'Regla de prueba UWM06 del molino.',
        true,
        $coordinatorId,
        $coordinatorId
    ));
    $ruleC = $rules->create(new MachineWearComponentRule(
        null,
        'Fixture UWM06 Other Model',
        'UWM06_OBSOLETE',
        'Componente de otro modelo',
        500,
        90,
        null,
        null,
        'Regla de prueba para aislar estados obsoletos.',
        true,
        $coordinatorId,
        $coordinatorId
    ));

    $modelRules = $rules->findActiveByModelKey($modelKey);
    $assert('1.5 findActiveByModelKey devuelve solo las reglas activas del modelo', count($modelRules) === 2);
    $assert(
        '1.6 findActiveByModelKey excluye reglas de otro modelo',
        array_filter($modelRules, static fn (MachineWearComponentRule $rule): bool => $rule->getComponentCode() === 'UWM06_OBSOLETE') === []
    );

    $assertThrows(
        '1.7 El duplicado activo del mismo modelo y componente devuelve 409 WEAR_RULE_ALREADY_EXISTS',
        static fn () => $rules->create(new MachineWearComponentRule(
            null,
            (string)$machine['model'],
            'UWM06_BREWER',
            'Grupo de café duplicado',
            1500,
            90
        )),
        UsageWearConflictException::class,
        UsageWearConflictException::WEAR_RULE_ALREADY_EXISTS
    );

    $assert(
        '1.8 existsActiveDuplicate distingue la propia regla del duplicado real',
        $rules->existsActiveDuplicate($modelKey, 'UWM06_BREWER', (int)$ruleA->getId()) === false
            && $rules->existsActiveDuplicate($modelKey, 'UWM06_BREWER') === true
    );

    $updatedRule = $rules->update(new MachineWearComponentRule(
        (int)$ruleA->getId(),
        (string)$machine['model'],
        'UWM06_BREWER',
        'Grupo de café actualizado',
        1200,
        92,
        400,
        null,
        'Regla de prueba UWM06 actualizada.',
        true,
        $coordinatorId,
        $coordinatorId
    ));
    $assert(
        '1.9 La actualización persiste límite, umbral y nombre',
        $updatedRule->getCycleLimit() === 1200
            && $updatedRule->getWarningThresholdPct() === 92
            && $updatedRule->getComponentName() === 'Grupo de café actualizado'
    );

    $assert(
        '1.10 findActiveByModelAndComponent resuelve con código en minúsculas',
        $rules->findActiveByModelAndComponent($modelKey, 'uwm06_brewer')?->getId() === $ruleA->getId()
    );

    $assert(
        '1.11 La baja lógica de la regla B la retira de las activas',
        $rules->deactivate((int)$ruleB->getId(), $coordinatorId, '2026-11-30 00:00:00+00') === true
            && count($rules->findActiveByModelKey($modelKey)) === 1
    );
    $inactiveRules = $rules->findAll(['model_key' => $modelKey, 'is_active' => false]);
    $assert(
        '1.12 findAll puede listar las reglas dadas de baja',
        count($inactiveRules) === 1 && $inactiveRules[0]->getId() === $ruleB->getId()
    );
    $assert(
        '1.13 La reactivación limpia la baja lógica',
        $rules->activate((int)$ruleB->getId(), $coordinatorId) === true
            && $rules->findById((int)$ruleB->getId())?->isActive() === true
            && $rules->findById((int)$ruleB->getId())?->getDeletedAt() === null
    );

    // =================================================================
    // 2. Libro mayor de lecturas (Tabla 56)
    // =================================================================
    echo "\n2. Libro mayor de lecturas (Tabla 56)\n";

    $manualBaseline = $readings->create(new MachineUsageReading(
        null,
        'USR-2026-9901',
        $machineId,
        $machineCode,
        UsageReadingSource::MANUAL_RESTOCKER,
        1000,
        0,
        UsageReadingDeltaSource::INITIAL_BASELINE,
        '2026-11-30 08:00:00+00',
        UsageReadingStatus::ACTIVE,
        null,
        false,
        null,
        false,
        false,
        null,
        null,
        null,
        null,
        null,
        $restockerId,
        'RESTOCKER',
        'Lucía Reponedora BCN',
        'Línea base de prueba UWM06.',
        'uwm06-mutation-0001'
    ));
    $assert('2.1 El alta manual devuelve identificador y estado ACTIVE', $manualBaseline->getId() !== null && $manualBaseline->isActive());
    $assert(
        '2.2 findByReadingCode recupera la lectura normalizada',
        $readings->findByReadingCode('usr-2026-9901')?->getId() === $manualBaseline->getId()
    );
    $assert(
        '2.3 La idempotencia por (recorded_by, client_mutation_id) devuelve la misma fila',
        $readings->findByClientMutationId($restockerId, 'uwm06-mutation-0001')?->getId() === $manualBaseline->getId()
    );
    $assertSqlState(
        '2.4 Un segundo alta con la misma mutación de cliente choca con 23505',
        static fn () => $readings->create(new MachineUsageReading(
            null,
            'USR-2026-9902',
            $machineId,
            $machineCode,
            UsageReadingSource::MANUAL_RESTOCKER,
            1000,
            0,
            UsageReadingDeltaSource::INITIAL_BASELINE,
            '2026-11-30 08:30:00+00',
            UsageReadingStatus::ACTIVE,
            null,
            false,
            null,
            false,
            false,
            null,
            null,
            null,
            null,
            null,
            $restockerId,
            'RESTOCKER',
            'Lucía Reponedora BCN',
            null,
            'uwm06-mutation-0001'
        )),
        '23505'
    );

    $manualSecond = $readings->create(new MachineUsageReading(
        null,
        'USR-2026-9902',
        $machineId,
        $machineCode,
        UsageReadingSource::MANUAL_TECHNICIAN,
        1300,
        300,
        UsageReadingDeltaSource::PREVIOUS_READING,
        '2026-11-30 10:00:00+00',
        UsageReadingStatus::ACTIVE,
        (int)$manualBaseline->getId(),
        false,
        null,
        false,
        false,
        null,
        null,
        null,
        null,
        null,
        $technicianId,
        'TECHNICIAN',
        'Jordi Técnico Ruta BCN',
        null,
        'uwm06-mutation-0002'
    ));
    $assert(
        '2.5 La lectura más reciente de la cadena es la segunda captura',
        $readings->findLatestActiveByMachine($machineId)?->getId() === $manualSecond->getId()
    );

    $voidedSecond = $manualSecond->withVoid(
        'Captura manual duplicada por error de tecleo UWM06',
        $coordinatorId,
        'Sara Coordinadora',
        EngineClock::now()->add(new DateInterval('PT10S'))->format('Y-m-d H:i:sP')
    );
    $assert('2.6 La anulación ACTIVE → VOIDED se persiste', $readings->void($voidedSecond) === true);
    $assert(
        '2.7 La lectura anulada conserva motivo, autor y fecha',
        ($voidedRow = $readings->findById((int)$manualSecond->getId())) !== null
            && $voidedRow->isVoided()
            && $voidedRow->getVoidReason() === 'Captura manual duplicada por error de tecleo UWM06'
            && $voidedRow->getVoidedBy() === $coordinatorId
    );
    $assert(
        '2.8 La cadena de deltas salta la lectura anulada',
        $readings->findLatestActiveByMachine($machineId)?->getId() === $manualBaseline->getId()
    );
    $assert(
        '2.9 Una segunda anulación de la misma lectura no se aplica',
        $readings->void($voidedSecond) === false
    );

    $manualThird = $readings->create(new MachineUsageReading(
        null,
        'USR-2026-9903',
        $machineId,
        $machineCode,
        UsageReadingSource::MANUAL_COORDINATOR,
        1500,
        200,
        UsageReadingDeltaSource::PREVIOUS_READING,
        '2026-11-30 12:00:00+00',
        UsageReadingStatus::ACTIVE,
        (int)$manualBaseline->getId(),
        false,
        null,
        false,
        false,
        null,
        null,
        null,
        null,
        null,
        $coordinatorId,
        'COORDINATOR',
        'Sara Coordinadora',
        null,
        'uwm06-mutation-0003'
    ));
    $assert(
        '2.10 findLatestActiveExactByMachine devuelve la última lectura exacta',
        $readings->findLatestActiveExactByMachine($machineId)?->getId() === $manualThird->getId()
    );

    $dexAuditId = (int)$pdo->query(
        "INSERT INTO machine_dex_audits (
            audit_code, machine_id, machine_code_snapshot, machine_type_snapshot,
            imported_by, importer_role_snapshot, importer_name_snapshot, import_source,
            original_filename, file_size_bytes, sha256_hash, raw_payload,
            va1_total_sales_eur, va1_total_vend_units, va1_reset_vend_units, delta_source, captured_at
         ) VALUES (
            'DEX-2026-9601', {$machineId}, '{$machineCode}', '{$machineType}',
            {$coordinatorId}, 'COORDINATOR', 'Sara Coordinadora', 'COORDINATOR_CONSOLE',
            'uwm06.dex', 1024, '" . str_repeat('a', 64) . "', '{}',
            0, 5000, 7, 'INITIAL_BASELINE', '2026-11-29 09:00:00+00'
         ) RETURNING id"
    )->fetchColumn();

    $dexReading = $readings->create(new MachineUsageReading(
        null,
        'USR-2026-9904',
        $machineId,
        $machineCode,
        UsageReadingSource::DEX_AUDIT,
        5000,
        0,
        UsageReadingDeltaSource::INITIAL_BASELINE,
        '2026-11-29 09:00:00+00',
        UsageReadingStatus::ACTIVE,
        null,
        false,
        null,
        false,
        false,
        $dexAuditId,
        null,
        null,
        null,
        null,
        $coordinatorId,
        'COORDINATOR',
        'Sara Coordinadora',
        null,
        null
    ));
    $assert(
        '2.11 La idempotencia por dex_audit_id recupera la lectura del volcado',
        $readings->findByDexAuditId($dexAuditId)?->getId() === $dexReading->getId()
    );
    $assertSqlState(
        '2.12 Un segundo alta del mismo volcado choca con 23505',
        static fn () => $readings->create(new MachineUsageReading(
            null,
            'USR-2026-9905',
            $machineId,
            $machineCode,
            UsageReadingSource::DEX_AUDIT,
            5000,
            0,
            UsageReadingDeltaSource::INITIAL_BASELINE,
            '2026-11-29 09:00:00+00',
            UsageReadingStatus::ACTIVE,
            null,
            false,
            null,
            false,
            false,
            $dexAuditId,
            null,
            null,
            null,
            null,
            $coordinatorId,
            'COORDINATOR',
            'Sara Coordinadora',
            null,
            null
        )),
        '23505'
    );

    $voidedStamp = EngineClock::now()->add(new DateInterval('PT10S'))->format('Y-m-d H:i:sP');
    $voidedDexId = (int)$pdo->query(
        "INSERT INTO machine_dex_audits (
            audit_code, machine_id, machine_code_snapshot, machine_type_snapshot,
            imported_by, importer_role_snapshot, importer_name_snapshot, import_source,
            status, void_reason, voided_by, voided_by_name_snapshot, voided_at,
            original_filename, file_size_bytes, sha256_hash, raw_payload,
            va1_total_sales_eur, va1_total_vend_units, delta_source, captured_at
         ) VALUES (
            'DEX-2026-9602', {$machineId}, '{$machineCode}', '{$machineType}',
            {$coordinatorId}, 'COORDINATOR', 'Sara Coordinadora', 'COORDINATOR_CONSOLE',
            'VOIDED', 'Volcado anulado por identidad de máquina incorrecta UWM06',
            {$coordinatorId}, 'Sara Coordinadora', '{$voidedStamp}',
            'uwm06-voided.dex', 1024, '" . str_repeat('b', 64) . "', '{}',
            0, 4800, 'INITIAL_BASELINE', '2026-11-29 08:00:00+00'
         ) RETURNING id"
    )->fetchColumn();

    $voidedDexReading = $readings->create(new MachineUsageReading(
        null,
        'USR-2026-9906',
        $machineId,
        $machineCode,
        UsageReadingSource::DEX_AUDIT,
        4800,
        0,
        UsageReadingDeltaSource::INITIAL_BASELINE,
        '2026-11-29 08:00:00+00',
        UsageReadingStatus::ACTIVE,
        null,
        false,
        null,
        false,
        false,
        $voidedDexId,
        null,
        null,
        null,
        null,
        $coordinatorId,
        'COORDINATOR',
        'Sara Coordinadora',
        null,
        null
    ));
    $assert(
        '2.13 source_dex_voided se detecta solo cuando el volcado enlazado está VOIDED',
        $readings->isSourceDexVoided((int)$voidedDexReading->getId()) === true
            && $readings->isSourceDexVoided((int)$dexReading->getId()) === false
            && $readings->isSourceDexVoided((int)$manualThird->getId()) === false
    );

    $restockVisitId = (int)$pdo->query(
        "INSERT INTO machine_restock_visits (
            visit_code, machine_id, restocker_id, status, started_at, completed_at,
            cabin_temp_celsius, hygiene_checklist_json, precautionary_seal_applied, client_mutation_id
         ) VALUES (
            'MRV-2026-9601', {$machineId}, {$restockerId}, 'COMPLETED',
            '2026-11-30 07:00:00+00', '2026-11-30 07:30:00+00', 4.0, '{}', FALSE,
            'uwm06-visit-0001'
         ) RETURNING id"
    )->fetchColumn();

    $estimatedReading = $readings->create(new MachineUsageReading(
        null,
        'USR-2026-9907',
        $machineId,
        $machineCode,
        UsageReadingSource::RESTOCK_ESTIMATED,
        null,
        25,
        UsageReadingDeltaSource::ESTIMATED_UNITS,
        '2026-11-30 13:00:00+00',
        UsageReadingStatus::ACTIVE,
        (int)$manualThird->getId(),
        false,
        null,
        false,
        true,
        null,
        $restockVisitId,
        null,
        null,
        null,
        $restockerId,
        'RESTOCKER',
        'Lucía Reponedora BCN',
        null,
        'uwm06-mutation-0004'
    ));
    $assert(
        '2.14 La idempotencia por restock_visit_id recupera la estimación M34',
        $readings->findByRestockVisitId($restockVisitId)?->getId() === $estimatedReading->getId()
    );
    $assertSqlState(
        '2.15 Una segunda estimación de la misma visita choca con 23505',
        static fn () => $readings->create(new MachineUsageReading(
            null,
            'USR-2026-9908',
            $machineId,
            $machineCode,
            UsageReadingSource::RESTOCK_ESTIMATED,
            null,
            25,
            UsageReadingDeltaSource::ESTIMATED_UNITS,
            '2026-11-30 13:30:00+00',
            UsageReadingStatus::ACTIVE,
            (int)$manualThird->getId(),
            false,
            null,
            false,
            true,
            null,
            $restockVisitId,
            null,
            null,
            null,
            $restockerId,
            'RESTOCKER',
            'Lucía Reponedora BCN',
            null,
            'uwm06-mutation-0005'
        )),
        '23505'
    );

    $assert(
        '2.16 El historial pagina en orden descendente por captura',
        count($readings->findHistoryByMachine($machineId, ['limit' => 2])) === 2
            && $readings->findHistoryByMachine($machineId, ['limit' => 2])[0]->getId() === $estimatedReading->getId()
    );
    $assert(
        '2.17 El historial se filtra por estado y por fuente',
        $readings->countHistoryByMachine($machineId, ['status' => 'VOIDED']) === 1
            && $readings->countHistoryByMachine($machineId, ['source' => 'DEX_AUDIT']) === 2
            && $readings->countHistoryByMachine($machineId) === 6
    );
    $assert(
        '2.18 nextReadingCode devuelve el siguiente código anual libre',
        $readings->nextReadingCode(2026) === sprintf(
            'USR-2026-%04d',
            (int)$pdo->query(
                "SELECT COALESCE(MAX(CAST(SUBSTRING(reading_code FROM 10) AS BIGINT)), 0)
                   FROM machine_usage_readings
                  WHERE reading_code LIKE 'USR-2026-%'"
            )->fetchColumn() + 1
        ),
        $readings->nextReadingCode(2026)
    );

    // =================================================================
    // 3. Estados de desgaste (Tabla 57)
    // =================================================================
    echo "\n3. Estados de desgaste (Tabla 57)\n";

    $baselineStates = $wear->ensureBaselineForMachine($machineId);
    $assert('3.1 La inicialización base crea un estado por regla activa del modelo', count($baselineStates) === 2);
    $assert(
        '3.2 La inicialización base es idempotente',
        count($wear->ensureBaselineForMachine($machineId)) === 2
    );
    $assert(
        '3.3 El estado nace INITIAL_BASELINE y sin ciclos',
        array_reduce(
            $baselineStates,
            static fn (bool $carry, MachineComponentWearState $state): bool => $carry
                && $state->getLastResetSource() === WearResetSource::INITIAL_BASELINE
                && $state->getExactCyclesSinceReset() === 0
                && $state->getProvisionalEstimatedCycles() === 0,
            true
        )
    );

    $stateA = $wear->findByMachineAndRule($machineId, (int)$ruleA->getId());
    $assert('3.4 findByMachineAndRule recupera el estado del par máquina/regla', $stateA !== null);

    $advancedState = new MachineComponentWearState(
        (int)$stateA->getId(),
        $machineId,
        (int)$ruleA->getId(),
        $stateA->getLastResetAt(),
        950,
        25,
        true,
        (int)$manualThird->getId(),
        '2026-11-30 12:00:00+00',
        (int)$estimatedReading->getId(),
        '2026-11-30 13:00:00+00',
        WearResetSource::INITIAL_BASELINE
    );
    $assert('3.5 La actualización atómica de contadores se persiste', $wear->update($advancedState) === true);
    $reloadedState = $wear->findByMachineAndRule($machineId, (int)$ruleA->getId());
    $assert(
        '3.6 El estado conserva exactos, provisionales y anclas de lectura',
        $reloadedState !== null
            && $reloadedState->getExactCyclesSinceReset() === 950
            && $reloadedState->getProvisionalEstimatedCycles() === 25
            && $reloadedState->getEffectiveCycles() === 975
            && $reloadedState->getLastExactReadingId() === $manualThird->getId()
            && $reloadedState->getLastReadingId() === $estimatedReading->getId()
    );

    $obsoleteState = $wear->create(new MachineComponentWearState(
        null,
        $machineId,
        (int)$ruleC->getId(),
        '2026-11-01 00:00:00+00'
    ));
    $assert(
        '3.7 El estado de una regla de otro modelo queda fuera de los activos',
        count($wear->findActiveForMachine($machineId)) === 2
            && count($wear->findObsoleteForMachine($machineId)) === 1
            && $wear->findObsoleteForMachine($machineId)[0]->getId() === $obsoleteState->getId()
    );

    $rules->deactivate((int)$ruleB->getId(), $coordinatorId, '2026-11-30 00:00:00+00');
    $assert(
        '3.8 La baja de la regla excluye su estado del cálculo sin borrarlo',
        count($wear->findActiveForMachine($machineId)) === 1
            && count($wear->findObsoleteForMachine($machineId)) === 2
            && $wear->findByMachine($machineId) !== []
    );
    $rules->activate((int)$ruleB->getId(), $coordinatorId);

    // =================================================================
    // 4. Gateway transaccional y órdenes USAGE_WEAR
    // =================================================================
    echo "\n4. Gateway transaccional y órdenes USAGE_WEAR\n";

    $machineContext = $gateway->lockMachine($machineId);
    $assert(
        '4.1 lockMachine devuelve contexto con clave de modelo y estado sanitario',
        $machineContext !== null
            && $machineContext['machine_model_key'] === $modelKey
            && $machineContext['sanitary_status'] === 'OK'
            && $machineContext['machine_code'] === $machineCode
    );

    $lockObserved = false;
    $pdo->beginTransaction();
    try {
        $gateway->lockMachine($machineId);
        $secondConnection = ConnectionFactory::getConnection([], true);
        $secondConnection->beginTransaction();
        try {
            $secondConnection->query("SELECT id FROM machines WHERE id = {$machineId} FOR UPDATE NOWAIT");
        } catch (PDOException $exception) {
            $lockObserved = (string)$exception->getCode() === '55P03';
        } finally {
            $secondConnection->rollBack();
        }
    } finally {
        $pdo->rollBack();
    }
    $assert('4.2 FOR UPDATE de machines serializa dos transacciones concurrentes', $lockObserved);

    // La asignación se garantiza dentro de una transacción que se revierte: las
    // suites previas de M17/M36 pueden haber rotado la zona vigente sin tocar el seed.
    $perimeterMachineId = $machineId;
    $zoneForPerimeter = (int)$pdo->query(
        "SELECT l.zone_id FROM machines m JOIN locations l ON l.id = m.location_id WHERE m.id = {$machineId}"
    )->fetchColumn();
    $pdo->beginTransaction();
    if ($zoneForPerimeter <= 0) {
        // Una suite previa puede haber dejado la sede sin zona vigente: se toma
        // una zona activa y se le asigna dentro de la transacción revertida.
        // El catálogo puede quedar vacío a mitad de la batería: se crea una zona
        // propia dentro de la transacción que se revierte al terminar la aserción.
        $zoneForPerimeter = (int)$pdo->query(
            "INSERT INTO operational_zones (code, name, is_active)
             VALUES ('UWM06-PERIM', 'Perímetro UWM06', TRUE)
             RETURNING id"
        )->fetchColumn();
        $pdo->prepare(
            'UPDATE locations SET zone_id = :zone WHERE id = (SELECT location_id FROM machines WHERE id = :machine)'
        )->execute([':zone' => $zoneForPerimeter, ':machine' => $perimeterMachineId]);
    }
    $pdo->prepare('UPDATE operational_zones SET is_active = TRUE WHERE id = :zone')
        ->execute([':zone' => $zoneForPerimeter]);
    // `uq_restocker_primary_zone` admite una sola titularidad viva por reponedor y
    // la semilla ya nombra a Lucía PRIMARY de su zona. Se retira dentro de esta
    // transacción —que se revierte al terminar la aserción— para poder probar su
    // perímetro en la zona de la máquina sin tocar el catálogo fuera de ella.
    $pdo->prepare(
        'UPDATE restocker_zone_assignments
            SET removed_at = CURRENT_TIMESTAMP
          WHERE restocker_id = :restocker
            AND is_primary = TRUE
            AND removed_at IS NULL'
    )->execute([':restocker' => $restockerId]);
    $pdo->prepare(
        "INSERT INTO restocker_zone_assignments (restocker_id, zone_id, role_in_zone, is_primary)
         SELECT :restocker, :zone, 'PRIMARY', TRUE
          WHERE NOT EXISTS (
                SELECT 1 FROM restocker_zone_assignments
                 WHERE restocker_id = :restocker2 AND zone_id = :zone2 AND removed_at IS NULL
          )"
    )->execute([
        ':restocker' => $restockerId,
        ':zone' => $zoneForPerimeter,
        ':restocker2' => $restockerId,
        ':zone2' => $zoneForPerimeter,
    ]);
    $restockerPerimeter = $gateway->findActorPerimeter($restockerId, $perimeterMachineId);
    $assert(
        '4.3 El perímetro del Reponedor reconoce su zona vigente',
        $restockerPerimeter !== null
            && $restockerPerimeter['actor_role'] === 'RESTOCKER'
            && $restockerPerimeter['is_covered_restocker'] === true
            && $restockerPerimeter['is_covered_technician'] === false
    );
    $pdo->rollBack();
    $restockerOutside = $gateway->findActorPerimeter($restockerId, $machineId);
    $assert(
        '4.4 El perímetro del Reponedor rechaza una máquina fuera de sus zonas',
        $restockerOutside !== null && $restockerOutside['is_covered_restocker'] === false
    );
    $coordinatorPerimeter = $gateway->findActorPerimeter($coordinatorId, $machineId);
    $assert(
        '4.5 Coordinación no hereda cobertura operativa y no hay avería térmica abierta',
        $coordinatorPerimeter !== null
            && $coordinatorPerimeter['actor_role'] === 'COORDINATOR'
            && $coordinatorPerimeter['is_covered_restocker'] === false
            && $coordinatorPerimeter['is_covered_technician'] === false
            && $coordinatorPerimeter['has_open_thermal_breakdown'] === false
    );
    $assert(
        '4.6 Un actor inexistente no tiene perímetro',
        $gateway->findActorPerimeter(999999999, $machineId) === null
    );

    $dexState = $gateway->findDexAuditState($dexAuditId);
    $assert(
        '4.7 El estado del .dex expone ACTIVE, sus unidades y los campos de enlace',
        $dexState !== null
            && $dexState['status'] === 'ACTIVE'
            && $dexState['is_voided'] === false
            && $dexState['total_vend_units'] === 5000
            && $dexState['va1_reset_vend_units'] === 7
            && array_key_exists('restock_visit_id', $dexState)
            && array_key_exists('cash_collection_id', $dexState)
            && array_key_exists('incident_id', $dexState)
    );
    $voidedDexState = $gateway->findDexAuditState($voidedDexId);
    $assert(
        '4.8 El estado del .dex anulado se detecta sin borrar la lectura',
        $voidedDexState !== null && $voidedDexState['is_voided'] === true
    );
    $visitState = $gateway->findRestockVisitState($restockVisitId);
    $assert(
        '4.9 La visita M34 se expone con estado y máquina',
        $visitState !== null
            && $visitState['status'] === 'COMPLETED'
            && $visitState['machine_id'] === $machineId
    );

    // Los destinos M35/M16 se crean dentro de una transacción que se revierte:
    // la puerta solo debe devolver los que pertenecen a la máquina solicitada.
    $pdo->beginTransaction();
    try {
        $collectionSuffix = (string)random_int(1000, 9999);
        $cashCollectionId = (int)$pdo->query(
            "INSERT INTO machine_cash_collections (
                collection_code, machine_id, machine_code_snapshot, restocker_id,
                restocker_name_snapshot, restocker_code_snapshot, bag_seal_code,
                sales_counter_reading, previous_sales_counter_reading, expected_cashbox_eur,
                status, collected_at, client_mutation_id
             ) VALUES (
                'MCC-2026-{$collectionSuffix}', {$machineId}, '{$machineCode}', {$restockerId},
                'Reposición UWM06', 'UWM06-R', 'UWM06-BAG-{$collectionSuffix}',
                0.00, 0.00, 0.00, 'SEALED_IN_ROUTE', CURRENT_TIMESTAMP,
                'uwm06-cash-link-{$collectionSuffix}'
             ) RETURNING id"
        )->fetchColumn();
        $incidentId = (int)$pdo->query(
            "INSERT INTO incidents (
                ticket_code, machine_id, location_id, assigned_technician_id,
                category, description, urgency, status
             ) VALUES (
                'TCK-UWM06-LINK-{$collectionSuffix}', {$machineId}, " . (int)$machine['location_id'] . ",
                {$technicianId}, 'PRODUCT_JAM', 'Incidencia para certificar vínculos UWM06.', 'LOW', 'REGISTERED'
             ) RETURNING id"
        )->fetchColumn();

        $linkTargets = $gateway->lockReadingLinkTargets(
            $machineId,
            $restockVisitId,
            $cashCollectionId,
            $incidentId
        );
        $assert(
            '4.9f lockReadingLinkTargets devuelve los tres destinos de la máquina',
            $linkTargets['restock_visit'] !== null
                && $linkTargets['restock_visit']['restocker_id'] === $restockerId
                && $linkTargets['cash_collection'] !== null
                && $linkTargets['cash_collection']['restocker_id'] === $restockerId
                && $linkTargets['incident'] !== null
                && $linkTargets['incident']['machine_id'] === $machineId
        );
        $foreignTargets = $gateway->lockReadingLinkTargets(
            $machineId + 1,
            $restockVisitId,
            $cashCollectionId,
            $incidentId
        );
        $assert(
            '4.9g lockReadingLinkTargets oculta los destinos de otra máquina',
            $foreignTargets['restock_visit'] === null
                && $foreignTargets['cash_collection'] === null
                && $foreignTargets['incident'] === null
        );
    } finally {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
    }

    // La prueba crea producto/carril/visita previa dentro de una transacción y
    // revierte todo: son fixtures efímeras para leer los ítems UNIT del respaldo
    // M34 sin dejar residuo permanente en el motor (Art. III.1).
    $pdo->beginTransaction();
    try {
        $visitProductId = (int)$pdo->query(
            "INSERT INTO vending_products (sku, name, category, unit_type, unit_cost_eur, sale_price_eur)
             VALUES ('UWM06_PROD_01', 'Producto UWM06', 'SNACK', 'UNIT', 1.00, 2.00)
             RETURNING id"
        )->fetchColumn();
        $visitSlotId = (int)$pdo->query(
            "INSERT INTO machine_planogram_slots (
                machine_id, slot_code, product_id, max_capacity, current_estimated_qty, min_threshold
             ) VALUES ({$machineId}, 'UWM06_A1', {$visitProductId}, 10, 8, 2)
             RETURNING id"
        )->fetchColumn();
        $previousVisitId = (int)$pdo->query(
            "INSERT INTO machine_restock_visits (
                visit_code, machine_id, restocker_id, status, started_at, completed_at,
                cabin_temp_celsius, hygiene_checklist_json, precautionary_seal_applied, client_mutation_id
             ) VALUES (
                'MRV-2026-9600', {$machineId}, {$restockerId}, 'COMPLETED',
                '2026-11-29 06:00:00+00', '2026-11-29 06:30:00+00', 4.0, '{}', FALSE,
                'uwm06-visit-0000'
             ) RETURNING id"
        )->fetchColumn();
        $pdo->exec(
            "INSERT INTO machine_restock_visit_items (
                visit_id, slot_id, slot_code, product_id, qty_before,
                qty_withdrawn_expired, qty_withdrawn_damaged, qty_added, qty_after,
                unit_cost_snapshot_eur, commercial_spoilage_loss_eur
             ) VALUES (
                {$previousVisitId}, {$visitSlotId}, 'UWM06_A1', {$visitProductId},
                10, 4, 0, 0, 6, 0.00, 0.00
             )"
        );
        $previousItems = $gateway->findPreviousCompletedRestockVisitItems($restockVisitId);
        $assert(
            '4.9b La visita previa devuelve sus ítems UNIT para el respaldo M34',
            $previousItems !== null
                && $previousItems['visit_id'] === $previousVisitId
                && $previousItems['items'] === [[
                    'product_id' => $visitProductId,
                    'slot_code' => 'UWM06_A1',
                    'qty_after' => 6,
                    'unit_type' => 'UNIT',
                ]]
        );
        $assert(
            '4.9c Una visita sin lectura manual vinculada no se omite',
            $gateway->hasManualUsageReadingForRestockVisit($restockVisitId) === false
        );
        $assert(
            '4.9d Una visita sin lectura exacta en su ventana no bloquea la estimación',
            $gateway->hasExactUsageReadingForRestockVisit($restockVisitId) === false
        );
        $exactWindowReading = $readings->create(new MachineUsageReading(
            null,
            'USR-2026-9697',
            $machineId,
            $machineCode,
            UsageReadingSource::MANUAL_COORDINATOR,
            5100,
            10,
            UsageReadingDeltaSource::PREVIOUS_READING,
            '2026-11-30 07:15:00+00',
            UsageReadingStatus::ACTIVE,
            (int)$manualThird->getId(),
            false,
            null,
            false,
            false,
            null,
            null,
            null,
            null,
            null,
            $coordinatorId,
            'COORDINATOR',
            'Sara Coordinadora',
            null,
            'uwm06-window-0001'
        ));
        $assert(
            '4.9e Una lectura exacta ACTIVE dentro de la ventana M34 bloquea la estimación',
            $gateway->hasExactUsageReadingForRestockVisit($restockVisitId) === true
        );
    } finally {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
    }
    // Fila propia: el stock de furgoneta y el catálogo pueden haber sido
    // consumidos por suites anteriores de M18/M23; todo se crea y revierte aquí.
    $pdo->beginTransaction();
    try {
        $sparePartId = (int)$pdo->query(
            "SELECT sp.id FROM spare_parts sp
              WHERE NOT EXISTS (
                    SELECT 1 FROM technician_van_stocks tvs
                     WHERE tvs.technician_id = {$technicianId} AND tvs.spare_part_id = sp.id
              )
              ORDER BY sp.id ASC LIMIT 1"
        )->fetchColumn();
        if ($sparePartId <= 0) {
            $sparePartId = (int)$pdo->query(
                "INSERT INTO spare_parts (part_code, name, category, manufacturer)
                 VALUES ('UWM06-STOCK', 'Repuesto UWM06', 'OTHER', 'VendGuard')
                 RETURNING id"
            )->fetchColumn();
        }
        $pdo->prepare(
            "INSERT INTO technician_van_stocks (technician_id, spare_part_id, quantity_available)
             VALUES (:technician_id, :spare_part_id, 7)"
        )->execute([':technician_id' => $technicianId, ':spare_part_id' => $sparePartId]);
        $vanStockRow = ['spare_part_id' => $sparePartId, 'quantity_available' => 7];
        $assert(
            '4.10 El stock M18 se lee por técnico y repuesto, con NULL si no hay fila',
            is_array($vanStockRow)
                && $gateway->findVanStockQuantity($technicianId, (int)$vanStockRow['spare_part_id'])
                    === (int)$vanStockRow['quantity_available']
                && $gateway->findVanStockQuantity($technicianId, 49999) === null
        );
    } finally {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
    }

    $orderOne = TestDataCleaner::withPurgeWindow($pdo, static fn (): array => PostgresFixtureBuilder::insertUsageWearOrder(
        $pdo,
        $machineId,
        'UWM06-ORDER-01',
        'PENDING_ASSIGNMENT',
        ['due_date' => '2026-12-07']
    ));
    $orderTwo = TestDataCleaner::withPurgeWindow($pdo, static fn (): array => PostgresFixtureBuilder::insertUsageWearOrder(
        $pdo,
        $machineOneId,
        'UWM06-ORDER-02',
        'IN_INSPECTION',
        ['due_date' => '2026-12-07', 'assigned_technician_id' => $technicianId, 'started_at' => '2026-11-30 09:00:00+00']
    ));
    $orderThree = TestDataCleaner::withPurgeWindow($pdo, static fn (): array => PostgresFixtureBuilder::insertUsageWearOrder(
        $pdo,
        $machineThreeId,
        'UWM06-ORDER-03',
        'PENDING_ASSIGNMENT',
        ['due_date' => '2026-12-07']
    ));

    $assert(
        '4.11 findActiveUsageWearOrder encuentra la orden PENDING de la máquina',
        $gateway->findActiveUsageWearOrder($machineId)?->getId() === (int)$orderOne['id']
    );
    $assert(
        '4.12 findActiveUsageWearOrder ignora IN_INSPECTION (no admite anexión)',
        $gateway->findActiveUsageWearOrder($machineOneId) === null
    );

    $wearItemA = new PreventiveOrderWearItem(
        null,
        (int)$orderOne['id'],
        (int)$stateA->getId(),
        (int)$ruleA->getId(),
        'UWM06_BREWER',
        'Grupo de café',
        1200,
        92,
        1100,
        30,
        WearAlertStage::WARNING_90,
        UsageWearItemOutcome::PENDING,
        null,
        null,
        null,
        400
    );
    $stateB = $wear->findByMachineAndRule($machineId, (int)$ruleB->getId());
    $wearItemB = new PreventiveOrderWearItem(
        null,
        (int)$orderOne['id'],
        (int)$stateB->getId(),
        (int)$ruleB->getId(),
        'UWM06_GRINDER',
        'Molino',
        2000,
        85,
        1400,
        60,
        WearAlertStage::CALENDAR_DUE,
        UsageWearItemOutcome::PENDING,
        null,
        null,
        null,
        90
    );

    $assert(
        '4.13 La anexión de ítems inserta las dos filas PENDING',
        $gateway->appendWearItems((int)$orderOne['id'], [$wearItemA, $wearItemB]) === 2
    );
    $assert(
        '4.14 La anexión es idempotente por (orden, regla)',
        $gateway->appendWearItems((int)$orderOne['id'], [$wearItemA, $wearItemB]) === 0
            && (int)$pdo->query(
                'SELECT COUNT(*) FROM preventive_order_wear_items WHERE preventive_order_id = ' . (int)$orderOne['id']
            )->fetchColumn() === 2
    );

    // Reclamo/planificación previa: el cierre exige una orden iniciada o programada.
    $pdo->exec(
        "UPDATE preventive_orders
            SET status = 'SCHEDULED',
                assigned_technician_id = {$technicianId},
                scheduled_date = CURRENT_DATE,
                updated_at = CURRENT_TIMESTAMP
          WHERE id = " . (int)$orderOne['id']
    );

    $assert(
        '4.15 El cierre USAGE_WEAR deja result NULL y sella completed_at',
        $gateway->completeUsageWearOrder((int)$orderOne['id'], null, 'Cierre técnico de prueba UWM06') === true
            && ($closedOrder = $orders->findById((int)$orderOne['id'])) !== null
            && $closedOrder->getStatus() === 'COMPLETED'
            && $closedOrder->getResult() === null
            && $closedOrder->getCompletedAt() !== null
    );
    $assert(
        '4.16 Una orden USAGE_WEAR cerrada ya no se encuentra abierta ni se recierra',
        $gateway->findActiveUsageWearOrder($machineId) === null
            && $gateway->completeUsageWearOrder((int)$orderOne['id']) === false
    );

    $routineOrder = TestDataCleaner::withPurgeWindow($pdo, static fn (): array => PostgresFixtureBuilder::insertUsageWearOrder(
        $pdo,
        $machineThreeId,
        'UWM06-ORDER-04',
        'PENDING_ASSIGNMENT',
        ['order_type' => 'ROUTINE', 'due_date' => '2026-12-07']
    ));
    $assert(
        '4.17 El cierre y la cancelación USAGE_WEAR no tocan una orden ROUTINE',
        $gateway->completeUsageWearOrder((int)$routineOrder['id']) === false
            && $gateway->cancelUsageWearOrder((int)$routineOrder['id'], 'Motivo de cancelación que no debe aplicarse') === false
    );

    $machineThreeModel = (string)$pdo->query(
        'SELECT model FROM machines WHERE id = ' . (int)$machineThreeId
    )->fetchColumn();
    $transferRule = PostgresFixtureBuilder::insertWearRule(
        $pdo,
        MachineWearComponentRule::normalizeModelKey($machineThreeModel),
        'UWM06_TRANSFER'
    );
    $transferState = PostgresFixtureBuilder::insertWearState(
        $pdo,
        $machineThreeId,
        (int)$transferRule['id'],
        ['provisional_estimated_cycles' => 950]
    );
    PostgresFixtureBuilder::insertWearItem(
        $pdo,
        (int)$orderThree['id'],
        (int)$transferState['id'],
        (int)$transferRule['id']
    );

    $transferReason = 'Cancelación lógica por traslado físico de máquina a nueva sede (Q4).';
    $assert(
        '4.18a La cancelación por traslado sella la orden CANCELLED',
        $gateway->cancelUsageWearOrderForTransfer((int)$orderThree['id'], $transferReason) === true
            && ($cancelledOrder = $orders->findById((int)$orderThree['id'])) !== null
            && $cancelledOrder->getStatus() === 'CANCELLED'
            && $cancelledOrder->getCancellationReason() === $transferReason
            && $cancelledOrder->getDeletedAt() !== null
    );
    $transferItems = $gateway->findWearItemsByOrder((int)$orderThree['id']);
    $assert(
        '4.18b El ítem de la orden trasladada queda DEFERRED con el motivo del traslado',
        count($transferItems) === 1
            && $transferItems[0]->getOutcome() === UsageWearItemOutcome::DEFERRED
            && $transferItems[0]->getTechnicianNotes() === $transferReason
            && $transferItems[0]->getCompletedAt() !== null
    );
    $transferStateAfter = $wear->findByMachineAndRule($machineThreeId, (int)$transferRule['id']);
    $assert(
        '4.18c El traslado no marca DEFERRED_MANUAL_ONLY ni toca los ciclos acumulados',
        $transferStateAfter !== null
            && $transferStateAfter->getDeferredAtStage() === null
            && $transferStateAfter->getProvisionalEstimatedCycles() === 950
    );
    $assert(
        '4.19 La cancelación por traslado no se repite sobre la orden ya cerrada',
        $gateway->cancelUsageWearOrderForTransfer((int)$orderThree['id'], 'Segundo intento de cancelación UWM06') === false
    );

    // =================================================================
    // 5. Aislamiento sanitario en PdoPreventiveOrderRepository (QA-1, QA-5)
    // =================================================================
    echo "\n5. Aislamiento sanitario en PdoPreventiveOrderRepository\n";

    $baselineSummary = $orders->getDashboardSummary();
    $baselineExpired = (int)$baselineSummary['urgent_actions']['expired_orders_count'];
    $baselineDueSoon = (int)$baselineSummary['urgent_actions']['due_soon_orders_count'];

    // La ventana «próxima» es CURRENT_DATE..CURRENT_DATE+5: las fechas del fixture
    // se calculan con el reloj del motor para que la prueba no caduque con el calendario.
    $wearToday = (string)$pdo->query('SELECT CURRENT_DATE')->fetchColumn();
    $wearPastDate = (new DateTimeImmutable($wearToday))->modify('-1 day')->format('Y-m-d');
    $wearSoonDate = (new DateTimeImmutable($wearToday))->modify('+1 day')->format('Y-m-d');

    $expiredUsageWear = TestDataCleaner::withPurgeWindow($pdo, static fn (): array => PostgresFixtureBuilder::insertUsageWearOrder(
        $pdo,
        $machineId,
        'UWM06-ORDER-05',
        'PENDING_ASSIGNMENT',
        ['due_date' => $wearPastDate]
    ));
    $dueSoonUsageWear = TestDataCleaner::withPurgeWindow($pdo, static fn (): array => PostgresFixtureBuilder::insertUsageWearOrder(
        $pdo,
        $machineThreeId,
        'UWM06-ORDER-06',
        'PENDING_ASSIGNMENT',
        ['due_date' => $wearSoonDate]
    ));

    $assert(
        '5.1 Una orden USAGE_WEAR no bloquea la creación preventiva sanitaria',
        $orders->hasActiveOrPendingOrder($machineId) === false
    );

    $afterUsageWearSummary = $orders->getDashboardSummary();
    $assert(
        '5.2 Los contadores sanitarios ignoran las órdenes USAGE_WEAR vencidas o próximas',
        (int)$afterUsageWearSummary['urgent_actions']['expired_orders_count'] === $baselineExpired
            && (int)$afterUsageWearSummary['urgent_actions']['due_soon_orders_count'] === $baselineDueSoon
    );

    $routineOverdue = TestDataCleaner::withPurgeWindow($pdo, static fn (): array => PostgresFixtureBuilder::insertUsageWearOrder(
        $pdo,
        $machineId,
        'UWM06-ORDER-07',
        'PENDING_ASSIGNMENT',
        ['order_type' => 'ROUTINE', 'due_date' => $wearPastDate]
    ));
    $routineDueSoon = TestDataCleaner::withPurgeWindow($pdo, static fn (): array => PostgresFixtureBuilder::insertUsageWearOrder(
        $pdo,
        $machineOneId,
        'UWM06-ORDER-08',
        'PENDING_ASSIGNMENT',
        ['order_type' => 'ROUTINE', 'due_date' => $wearSoonDate]
    ));

    $afterRoutineSummary = $orders->getDashboardSummary();
    $assert(
        '5.3 Los contadores sanitarios sí cuentan las órdenes ROUTINE',
        (int)$afterRoutineSummary['urgent_actions']['expired_orders_count'] === $baselineExpired + 1
            && (int)$afterRoutineSummary['urgent_actions']['due_soon_orders_count'] === $baselineDueSoon + 1
    );
    $assert(
        '5.4 Una orden ROUTINE sí bloquea el duplicado preventivo de la máquina',
        $orders->hasActiveOrPendingOrder($machineId) === true
    );

    $coordinatorList = $orders->findForCoordinatorList(['machine_id' => $machineId]);
    $coordinatorCodes = array_map(
        static fn ($order): string => $order->getOrderCode(),
        $coordinatorList
    );
    $assert(
        '5.5 El listado de Coordinación excluye USAGE_WEAR y conserva ROUTINE',
        in_array('UWM06-ORDER-07', $coordinatorCodes, true)
            && !in_array('UWM06-ORDER-05', $coordinatorCodes, true)
            && !in_array('UWM06-ORDER-04', $coordinatorCodes, true)
            && !in_array('UWM06-ORDER-01', $coordinatorCodes, true)
    );
    $assert(
        '5.6 El conteo del listado aplica el mismo filtro que la página',
        $orders->countForCoordinatorList(['machine_id' => $machineId]) === count($coordinatorList)
    );
} finally {
    $cleanup($pdo);
}

// =====================================================================
// 6. Residuo cero
// =====================================================================
echo "\n6. Residuo cero\n";
$residue = $pdo->query("
    SELECT
        (SELECT COUNT(*) FROM machine_wear_component_rules WHERE component_code LIKE 'UWM06_%')
        + (SELECT COUNT(*) FROM machine_usage_readings WHERE reading_code LIKE 'USR-2026-99%')
        + (SELECT COUNT(*) FROM machine_component_wear_states WHERE machine_id = 4)
        + (SELECT COUNT(*) FROM preventive_orders WHERE order_code LIKE 'UWM06-%')
        + (SELECT COUNT(*) FROM machine_dex_audits WHERE audit_code LIKE 'DEX-2026-96%')
        + (SELECT COUNT(*) FROM machine_restock_visits WHERE visit_code LIKE 'MRV-2026-96%')
")->fetchColumn();
$assert('6.1 La purga no deja residuo de las fixtures UWM06', (int)$residue === 0, (string)$residue . ' filas');

echo "\n----------------------------------------------------------------------\n";
echo " Aserciones: {$assertions} · Fallos: {$failures}\n";
echo $failures === 0 ? " RESULTADO: OK\n" : " RESULTADO: FALLIDO\n";
echo "----------------------------------------------------------------------\n";

exit($failures === 0 ? 0 : 1);
