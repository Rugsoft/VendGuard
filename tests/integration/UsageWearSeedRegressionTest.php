<?php

declare(strict_types=1);

/**
 * UsageWearSeedRegressionTest · regresión del catálogo M40 desde las semillas
 *
 * POR QUÉ EXISTE
 *   Las 12 reglas semilla del Módulo 40 se sembraron con `machine_model_key` en
 *   mayúsculas (`'FAS FAST 900'`) mientras el runtime normaliza a minúsculas
 *   (`'fas fast 900'`). La base parecía sembrada —12 reglas, 3 estados base— pero
 *   la consola de Coordinación mostraba «1 máquina monitorizada, 0 componentes»:
 *   `findActiveByModelKey()`, `findActiveForMachine()` y el detector de duplicados
 *   comparan la clave carácter a carácter. El fallo no lo detectaba ninguna suite
 *   porque todas creaban sus reglas con la clave ya normalizada.
 *
 * QUÉ CERTIFICA
 *   1. **Arranque desde las semillas SQL.** Se levanta el esquema entero en un
 *      esquema aislado y se aplica `database/supabase_seeds.sql` tal cual. Las 12
 *      reglas activas declaran una clave igual a `normalizeModelKey(machine_model)`
 *      y las consultas del runtime —con el modelo visible, no con la clave— las
 *      encuentran: 3 por cada uno de los cuatro modelos de referencia.
 *   2. **Componentes visibles.** `VEND-0501` (`Fas Fast 900`) publica sus tres
 *      componentes de desgaste, y la consola real de Coordinación
 *      (`UsageWearConsoleService::overview`) cuenta 1 máquina monitorizada y 3
 *      componentes. Es el síntoma exacto que el fallo producía.
 *   3. **Segunda fuente de siembra.** `SeedRunner::seedUsageWearRules()` no añade
 *      una segunda pareja ni un estado duplicado: las claves del sembrador PHP y
 *      las del SQL son la misma forma, y la resiembra es idempotente.
 *   4. **Migración de filas existentes.** Una regla legada con la clave en
 *      mayúsculas se pliega, conserva su `id` y recibe su baseline; si convive con
 *      una regla canónica en minúsculas de la misma pareja, la canónica sobrevive y
 *      la duplicada se da de baja lógica (Art. III.1), sin violar el índice único.
 *
 * CATEGORÍA: `new_engine`
 *   Exige PostgreSQL. Sin `PG_TEST_DSN` no se omite en silencio: sale con código 2.
 *
 * LIMPIEZA: esquema aislado propio, borrado con `CASCADE` al terminar.
 *
 * Uso:
 *   source deploy/local/postgres/.env.docker-tls && php tests/integration/UsageWearSeedRegressionTest.php
 *
 * Dogma Vanilla: PHP 8.2+ puro, PDO nativo, cero dependencias externas.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

require_once __DIR__ . '/../bootstrap.php';
require_once __DIR__ . '/../Support/PostgresFixtureBuilder.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SqlScriptSplitter.php';
require_once __DIR__ . '/../../src/Infrastructure/Database/SeedRunner.php';
require_once __DIR__ . '/../../src/Infrastructure/Repository/PdoUsageWearRuleRepository.php';
require_once __DIR__ . '/../../src/Infrastructure/Repository/PdoMachineComponentWearRepository.php';
require_once __DIR__ . '/../../src/Infrastructure/Repository/PdoMachineUsageReadingRepository.php';
require_once __DIR__ . '/../../src/Infrastructure/Repository/PdoUsageWearGateway.php';
require_once __DIR__ . '/../../src/Application/Service/UsageWearConsoleService.php';
require_once __DIR__ . '/../../src/Core/Service/WearStageEvaluator.php';
require_once __DIR__ . '/../../src/Core/Service/UsageWearValidator.php';

use VendGuard\Application\Service\UsageWearConsoleService;
use VendGuard\Core\Domain\Model\MachineWearComponentRule;
use VendGuard\Core\Service\UsageWearValidator;
use VendGuard\Core\Service\WearStageEvaluator;
use VendGuard\Infrastructure\Database\SeedRunner;
use VendGuard\Infrastructure\Database\SqlScriptSplitter;
use VendGuard\Infrastructure\Repository\PdoMachineComponentWearRepository;
use VendGuard\Infrastructure\Repository\PdoMachineUsageReadingRepository;
use VendGuard\Infrastructure\Repository\PdoUsageWearGateway;
use VendGuard\Infrastructure\Repository\PdoUsageWearRuleRepository;

/** Marca de categoría: `run_all.php` la lee para no confundir esta suite con la batería hermética. */
const VENDGUARD_TEST_CATEGORY = 'new_engine';

const UWM_SEED_EXPECTED_RULES = 12;

const UWM_SEED_EXPECTED_MODELS = [
    'Necta Korinto' => 3,
    'Saeco Cristallo' => 3,
    'Fas Fast 900' => 3,
    'Jofemar Vision' => 3,
];

const UWM_SEED_EXPECTED_COMPONENTS = ['DELIVERY_SENSOR', 'ELEVATOR_BELT', 'PRODUCT_MOTOR'];

$projectRoot = dirname(__DIR__, 2);
$assertions = 0;
$failures = 0;
$crash = null;

$assert = static function (string $what, bool $ok, string $detail = '') use (&$assertions, &$failures): void {
    $assertions++;
    echo ($ok ? '  [OK]  ' : '  [FAIL]') . " {$what}" . ($detail !== '' ? " · {$detail}" : '') . "\n";
    if (!$ok) {
        $failures++;
    }
};

echo "======================================================================\n";
echo " VENDGUARD · Regresión del catálogo de desgaste desde las semillas (M40)\n";
echo " Categoría: new_engine (canal propio, fuera de la batería hermética)\n";
echo "======================================================================\n";

$pgPdo = PostgresFixtureBuilder::gateOrExit();

/** Aplica un script del repositorio sentencia a sentencia. */
$applyScript = static function (PDO $pdo, string $path): int {
    $count = 0;
    foreach (SqlScriptSplitter::split((string)file_get_contents($path)) as $statement) {
        $result = $pdo->query($statement);
        if ($result instanceof PDOStatement) {
            $result->closeCursor();
        }
        $count++;
    }

    return $count;
};

try {
    PostgresFixtureBuilder::createIsolationSchema($pgPdo);
    PostgresFixtureBuilder::applyRepositorySchema($pgPdo, $projectRoot);

    echo "\n--- 1. Arranque desde database/supabase_seeds.sql ---\n";

    $seedStatements = $applyScript($pgPdo, $projectRoot . '/database/supabase_seeds.sql');

    $assert(
        'El catálogo maestro se aplica entero sobre el esquema aislado',
        $seedStatements >= 40,
        "{$seedStatements} sentencias"
    );

    $rules = new PdoUsageWearRuleRepository($pgPdo);
    $wear = new PdoMachineComponentWearRepository($pgPdo);

    $seedRows = $pgPdo->query(
        'SELECT id, machine_model, machine_model_key, component_code
           FROM machine_wear_component_rules
          WHERE is_active = TRUE AND deleted_at IS NULL
          ORDER BY machine_model_key ASC, component_code ASC'
    )->fetchAll(PDO::FETCH_ASSOC);

    $assert(
        'Las semillas dejan exactamente 12 reglas de desgaste activas',
        count($seedRows) === UWM_SEED_EXPECTED_RULES,
        'contadas ' . count($seedRows)
    );

    $fixtureRules = $pgPdo->query(
        "SELECT component_code FROM machine_wear_component_rules WHERE component_code LIKE 'E2E%'"
    )->fetchAll(PDO::FETCH_COLUMN);
    $assert(
        'Las semillas no publican reglas de prueba E2E en el catálogo',
        $fixtureRules === [],
        implode(', ', $fixtureRules)
    );

    $mismatched = [];
    $uppercase = [];
    foreach ($seedRows as $row) {
        $expectedKey = MachineWearComponentRule::normalizeModelKey((string)$row['machine_model']);
        if ((string)$row['machine_model_key'] !== $expectedKey) {
            $mismatched[] = $row['machine_model'] . ' => ' . $row['machine_model_key'] . ' (esperada ' . $expectedKey . ')';
        }
        if ((string)$row['machine_model_key'] !== strtolower((string)$row['machine_model_key'])) {
            $uppercase[] = (string)$row['machine_model_key'];
        }
    }

    $assert(
        'Cada clave sembrada coincide con la normalización del runtime',
        $mismatched === [],
        implode(' · ', $mismatched)
    );
    $assert(
        'Ninguna clave sembrada conserva mayúsculas',
        $uppercase === [],
        implode(' · ', $uppercase)
    );

    foreach (UWM_SEED_EXPECTED_MODELS as $modelLabel => $expectedCount) {
        $found = $rules->findActiveByModelKey($modelLabel);
        $assert(
            "findActiveByModelKey('{$modelLabel}') devuelve {$expectedCount} reglas",
            count($found) === $expectedCount,
            'contadas ' . count($found)
        );
    }

    $assert(
        'El detector de duplicados ve la pareja sembrada Fas Fast 900 / DELIVERY_SENSOR',
        $rules->existsActiveDuplicate('Fas Fast 900', 'DELIVERY_SENSOR') === true
            && $rules->findActiveByModelAndComponent('Fas Fast 900', 'DELIVERY_SENSOR') !== null
    );

    echo "\n--- 2. Componentes visibles en la máquina y en la consola ---\n";

    $machineId = (int)$pgPdo->query("SELECT id FROM machines WHERE code = 'VEND-0501'")->fetchColumn();
    $assert('La máquina VEND-0501 existe en el catálogo sembrado', $machineId > 0, 'id ' . $machineId);

    $activeStates = $wear->findActiveForMachine($machineId);
    $ruleIds = array_map(static fn ($state): int => (int)$state->getRuleId(), $activeStates);
    $rulesById = $rules->findByIds($ruleIds);
    $componentCodes = array_map(
        static fn (MachineWearComponentRule $rule): string => $rule->getComponentCode(),
        array_values($rulesById)
    );
    sort($componentCodes);

    $assert(
        'findActiveForMachine(VEND-0501) devuelve sus 3 estados de desgaste',
        count($activeStates) === 3,
        'contados ' . count($activeStates)
    );
    $assert(
        'Los componentes visibles son los tres sembrados para Fas Fast 900',
        $componentCodes === UWM_SEED_EXPECTED_COMPONENTS,
        implode(', ', $componentCodes)
    );

    $console = new UsageWearConsoleService(
        new PdoUsageWearGateway($pgPdo),
        $wear,
        $rules,
        new PdoMachineUsageReadingRepository($pgPdo),
        new WearStageEvaluator(),
        new UsageWearValidator()
    );
    $overview = $console->overview([], 'COORDINATOR');

    $consoleMachine = null;
    foreach ($overview['items'] as $item) {
        if ((string)$item['machine_code'] === 'VEND-0501') {
            $consoleMachine = $item;
            break;
        }
    }

    $assert(
        'La consola de Coordinación cuenta 1 máquina monitorizada con las semillas',
        (int)$overview['kpis']['monitored_machines'] === 1,
        'contadas ' . (int)$overview['kpis']['monitored_machines']
    );
    $assert(
        'La ficha de VEND-0501 publica sus 3 componentes en la consola',
        $consoleMachine !== null && count($consoleMachine['components']) === 3,
        $consoleMachine === null ? 'máquina ausente' : 'componentes ' . count($consoleMachine['components'])
    );

    echo "\n--- 3. Segunda siembra: SeedRunner no duplica ni reintroduce mayúsculas ---\n";

    $seeded = (new SeedRunner($pgPdo))->seedUsageWearRules();

    $assert(
        'SeedRunner::seedUsageWearRules() informa de 12 reglas y 3 estados',
        (int)$seeded['rules'] === UWM_SEED_EXPECTED_RULES && (int)$seeded['states'] === 3,
        json_encode($seeded)
    );

    $afterRunner = (int)$pgPdo->query(
        'SELECT COUNT(*) FROM machine_wear_component_rules WHERE is_active = TRUE AND deleted_at IS NULL'
    )->fetchColumn();
    $assert(
        'La resiembra PHP no añade reglas: siguen siendo 12',
        $afterRunner === UWM_SEED_EXPECTED_RULES,
        'contadas ' . $afterRunner
    );
    $assert(
        'La resiembra PHP no duplica estados: siguen siendo 3',
        count($wear->findActiveForMachine($machineId)) === 3,
        'contados ' . count($wear->findActiveForMachine($machineId))
    );

    echo "\n--- 4. Migración de filas legadas con la clave en mayúsculas ---\n";

    $legacyOnly = PostgresFixtureBuilder::insertWearRule($pgPdo, 'FAS FAST 900', 'LEGACY_SENSOR', [
        'machine_model' => 'Fas Fast 900',
        'component_name' => 'Sensor legado de la migración',
    ]);
    $legacyOnlyId = (int)$legacyOnly['id'];

    $applyScript($pgPdo, $projectRoot . '/database/supabase_migrations/037_normalize_wear_rule_model_keys.sql');

    $migrated = $rules->findActiveByModelAndComponent('Fas Fast 900', 'LEGACY_SENSOR');
    $assert(
        'La migración pliega la clave de una regla legada y la deja visible',
        $migrated !== null
            && (int)$migrated->getId() === $legacyOnlyId
            && $migrated->getMachineModelKey() === 'fas fast 900',
        $migrated === null ? 'regla no encontrada' : $migrated->getMachineModelKey()
    );
    $assert(
        'La migración conserva el id de la regla legada y crea su estado base',
        $wear->findByMachineAndRule($machineId, $legacyOnlyId) !== null
    );

    $canonical = PostgresFixtureBuilder::insertWearRule($pgPdo, 'legacy uwm', 'LEGACY_BELT', [
        'machine_model' => 'Legacy Uwm',
        'component_name' => 'Correa canónica',
    ]);
    $duplicate = PostgresFixtureBuilder::insertWearRule($pgPdo, 'LEGACY UWM', 'LEGACY_BELT', [
        'machine_model' => 'Legacy Uwm',
        'component_name' => 'Correa duplicada',
    ]);

    $applyScript($pgPdo, $projectRoot . '/database/supabase_migrations/037_normalize_wear_rule_model_keys.sql');

    $pairRows = $pgPdo->query(
        "SELECT id, machine_model_key, is_active, deleted_at
           FROM machine_wear_component_rules
          WHERE component_code = 'LEGACY_BELT'
          ORDER BY id ASC"
    )->fetchAll(PDO::FETCH_ASSOC);
    $survivors = array_values(array_filter($pairRows, static fn (array $row): bool => (bool)$row['is_active']));
    $retired = array_values(array_filter($pairRows, static fn (array $row): bool => !(bool)$row['is_active']));

    $assert(
        'Ante una colisión, sobrevive la regla canónica en minúsculas',
        count($survivors) === 1
            && (int)$survivors[0]['id'] === (int)$canonical['id']
            && (string)$survivors[0]['machine_model_key'] === 'legacy uwm',
        json_encode($survivors)
    );
    $assert(
        'La regla duplicada se da de baja lógica, nunca se borra (Art. III.1)',
        count($retired) === 1
            && (int)$retired[0]['id'] === (int)$duplicate['id']
            && $retired[0]['deleted_at'] !== null,
        json_encode($retired)
    );

    echo "\n--- 5. Colisiones con espacios internos y ciclos vivos ---\n";

    $secondMachineId = (int)$pgPdo->query(
        "SELECT id FROM machines WHERE code = 'VEND-0502' AND deleted_at IS NULL LIMIT 1"
    )->fetchColumn();
    $assert('La máquina VEND-0502 existe para la segunda colisión', $secondMachineId > 0, 'id ' . $secondMachineId);

    $firstSurvivor = PostgresFixtureBuilder::insertWearRule($pgPdo, 'fas fast 900', 'PR26_08_A', [
        'machine_model' => 'Fas Fast 900',
        'component_name' => 'Componente A de la migración 037',
    ]);
    $firstDuplicate = PostgresFixtureBuilder::insertWearRule($pgPdo, 'FAS  FAST 900', 'PR26_08_A', [
        'machine_model' => 'Fas Fast 900',
        'component_name' => 'Componente A duplicado de la migración 037',
    ]);
    $firstState = PostgresFixtureBuilder::insertWearState($pgPdo, $machineId, (int)$firstSurvivor['id'], [
        'exact_cycles_since_reset' => 480,
        'last_reset_at' => '2026-11-20 00:00:00+00',
    ]);
    $firstDuplicateState = PostgresFixtureBuilder::insertWearState($pgPdo, $machineId, (int)$firstDuplicate['id'], [
        'exact_cycles_since_reset' => 620,
        'last_reset_at' => '2026-11-01 00:00:00+00',
    ]);
    $firstOrder = PostgresFixtureBuilder::insertUsageWearOrder($pgPdo, $machineId, 'PREV-2026-9001');
    $firstItem = PostgresFixtureBuilder::insertWearItem(
        $pgPdo,
        (int)$firstOrder['id'],
        (int)$firstDuplicateState['id'],
        (int)$firstDuplicate['id']
    );

    $secondSurvivor = PostgresFixtureBuilder::insertWearRule($pgPdo, 'fas perla', 'PR26_08_B', [
        'machine_model' => 'Fas Perla',
        'component_name' => 'Componente B de la migración 037',
    ]);
    $secondDuplicate = PostgresFixtureBuilder::insertWearRule($pgPdo, 'FAS  PERLA', 'PR26_08_B', [
        'machine_model' => 'Fas Perla',
        'component_name' => 'Componente B duplicado de la migración 037',
    ]);
    $secondDuplicateState = PostgresFixtureBuilder::insertWearState($pgPdo, $secondMachineId, (int)$secondDuplicate['id'], [
        'exact_cycles_since_reset' => 350,
    ]);
    $secondOrder = PostgresFixtureBuilder::insertUsageWearOrder($pgPdo, $secondMachineId, 'PREV-2026-9002');
    $secondItem = PostgresFixtureBuilder::insertWearItem(
        $pgPdo,
        (int)$secondOrder['id'],
        (int)$secondDuplicateState['id'],
        (int)$secondDuplicate['id']
    );

    $applyScript($pgPdo, $projectRoot . '/database/supabase_migrations/037_normalize_wear_rule_model_keys.sql');

    $firstRules = $pgPdo->query(
        "SELECT id, machine_model_key, is_active, deleted_at
           FROM machine_wear_component_rules
          WHERE component_code = 'PR26_08_A'
          ORDER BY id ASC"
    )->fetchAll(PDO::FETCH_ASSOC);
    $firstActive = array_values(array_filter($firstRules, static fn (array $row): bool => (bool)$row['is_active']));
    $firstRetired = array_values(array_filter($firstRules, static fn (array $row): bool => !(bool)$row['is_active']));

    $assert(
        'La colisión por espacios internos se resuelve y sobrevive la clave canónica',
        count($firstActive) === 1
            && (int)$firstActive[0]['id'] === (int)$firstSurvivor['id']
            && (string)$firstActive[0]['machine_model_key'] === 'fas fast 900'
            && count($firstRetired) === 1
            && (int)$firstRetired[0]['id'] === (int)$firstDuplicate['id']
            && (string)$firstRetired[0]['machine_model_key'] === 'fas fast 900',
        json_encode($firstRules)
    );
    $assert(
        'El duplicado no revive ciclos anteriores al reseteo más reciente del superviviente',
        (int)$pgPdo->query(
            'SELECT exact_cycles_since_reset FROM machine_component_wear_states '
            . 'WHERE id = ' . (int)$firstState['id']
        )->fetchColumn() === 480
            && (int)$pgPdo->query(
                'SELECT exact_cycles_since_reset FROM machine_component_wear_states '
                . 'WHERE rule_id = ' . (int)$firstDuplicate['id']
            )->fetchColumn() === 620,
        'survivor=' . $firstState['id'] . ' duplicate=' . $firstDuplicateState['id']
    );

    $secondSurvivorState = $pgPdo->query(
        'SELECT id, exact_cycles_since_reset FROM machine_component_wear_states '
        . 'WHERE machine_id = ' . $secondMachineId . ' AND rule_id = ' . (int)$secondSurvivor['id']
    )->fetch(PDO::FETCH_ASSOC);
    $assert(
        'Un duplicado sin estado en el superviviente le transfiere sus ciclos',
        is_array($secondSurvivorState)
            && (int)$secondSurvivorState['exact_cycles_since_reset'] === 350,
        json_encode($secondSurvivorState)
    );

    $firstItemAfter = $pgPdo->query(
        'SELECT rule_id, machine_wear_state_id FROM preventive_order_wear_items WHERE id = ' . (int)$firstItem['id']
    )->fetch(PDO::FETCH_ASSOC);
    $secondItemAfter = $pgPdo->query(
        'SELECT rule_id, machine_wear_state_id FROM preventive_order_wear_items WHERE id = ' . (int)$secondItem['id']
    )->fetch(PDO::FETCH_ASSOC);
    $assert(
        'Los ítems PENDING siguen la regla y el estado supervivientes',
        is_array($firstItemAfter)
            && (int)$firstItemAfter['rule_id'] === (int)$firstSurvivor['id']
            && (int)$firstItemAfter['machine_wear_state_id'] === (int)$firstState['id']
            && is_array($secondItemAfter)
            && (int)$secondItemAfter['rule_id'] === (int)$secondSurvivor['id']
            && (int)$secondItemAfter['machine_wear_state_id'] === (int)$secondSurvivorState['id'],
        json_encode(['first' => $firstItemAfter, 'second' => $secondItemAfter])
    );

    $thirdSurvivor = PostgresFixtureBuilder::insertWearRule($pgPdo, 'fas fast 900', 'PR26_08_C', [
        'machine_model' => 'Fas Fast 900',
        'component_name' => 'Componente C de la migración 037',
    ]);
    $thirdDuplicate = PostgresFixtureBuilder::insertWearRule($pgPdo, 'FAS  FAST 900', 'PR26_08_C', [
        'machine_model' => 'Fas Fast 900',
        'component_name' => 'Componente C duplicado de la migración 037',
    ]);
    PostgresFixtureBuilder::insertWearState($pgPdo, $machineId, (int)$thirdSurvivor['id'], [
        'exact_cycles_since_reset' => 480,
        'last_reset_at' => '2026-11-01 00:00:00+00',
    ]);
    PostgresFixtureBuilder::insertWearState($pgPdo, $machineId, (int)$thirdDuplicate['id'], [
        'exact_cycles_since_reset' => 620,
        'last_reset_at' => '2026-11-20 00:00:00+00',
    ]);

    // El tercer escenario vive antes de la segunda pasada para certificar que
    // la migración también actualiza un estado existente con un reseteo más
    // reciente, no solo inserta estados que faltan.
    $applyScript($pgPdo, $projectRoot . '/database/supabase_migrations/037_normalize_wear_rule_model_keys.sql');
    $assert(
        'Un duplicado con reseteo más reciente actualiza el estado del superviviente',
        (int)$pgPdo->query(
            'SELECT exact_cycles_since_reset FROM machine_component_wear_states '
            . 'WHERE machine_id = ' . $machineId . ' AND rule_id = ' . (int)$thirdSurvivor['id']
        )->fetchColumn() === 620,
        'survivor=' . $thirdSurvivor['id'] . ' duplicate=' . $thirdDuplicate['id']
    );

    $applyScript($pgPdo, $projectRoot . '/database/supabase_migrations/037_normalize_wear_rule_model_keys.sql');
    $afterSecondRun = $pgPdo->query(
        "SELECT COUNT(*) FROM machine_wear_component_rules
          WHERE component_code IN ('PR26_08_A', 'PR26_08_B', 'PR26_08_C') AND is_active = TRUE AND deleted_at IS NULL"
    )->fetchColumn();
    $assert(
        'La migración es idempotente y no duplica reglas ni estados',
        (int)$afterSecondRun === 3
            && (int)$pgPdo->query(
                'SELECT exact_cycles_since_reset FROM machine_component_wear_states '
                . 'WHERE id = ' . (int)$firstState['id']
            )->fetchColumn() === 480
            && (int)$pgPdo->query(
                'SELECT exact_cycles_since_reset FROM machine_component_wear_states '
                . 'WHERE id = ' . (int)$secondSurvivorState['id']
            )->fetchColumn() === 350,
        'active rules=' . $afterSecondRun
    );
} catch (Throwable $exception) {
    $crash = $exception;
} finally {
    PostgresFixtureBuilder::dropIsolationSchema($pgPdo);
}

echo "\n======================================================================\n";
if ($crash !== null) {
    echo " [ERROR] " . get_class($crash) . ': ' . $crash->getMessage() . "\n";
    $failures++;
} elseif ($failures === 0) {
    echo " RESULTADO: {$assertions} aserciones · 0 fallos\n";
} else {
    echo " RESULTADO: {$assertions} aserciones · {$failures} fallos\n";
}
echo " Total Aserciones: {$assertions}\n";
echo "======================================================================\n";

exit($failures === 0 ? 0 : 1);
