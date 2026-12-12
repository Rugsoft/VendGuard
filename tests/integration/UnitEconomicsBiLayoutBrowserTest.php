<?php

declare(strict_types=1);

/**
 * UnitEconomicsBiLayoutBrowserTest · T-UEB-07
 *
 * Certifica en un Chromium real la sub-pestaña «💹 Rentabilidad y
 * Explotación» (Módulo 42) montada desde `CoordinatorMetricsView` con los
 * estilos y Chart.js de producción:
 *
 *  - Documento `360 x 800` sin desbordamiento horizontal, con la barra global
 *    de SAT oculta y un único botón de exportación CSV.
 *  - Filtros propios y cascada zona/sede que limpia `location_id` fuera de la
 *    demarcación.
 *  - Tres avisos territoriales (`QA-1`, `Q2`, `Q3`), diez tarjetas KPI y cuatro
 *    fugas informativas; el banner sanitario sube de 2 a 3 al añadir una
 *    cuarentena silenciosa, sin fila nueva en `by_machine`.
 *  - Dos `<canvas>` Chart.js reales: P&L con eje negativo (`Q1`/`QA-6`) y
 *    Top 10 horizontal solo con máquinas auditadas (`QA-4`), incluido el
 *    estado vacío al filtrar un periodo sin arqueos.
 *  - Cuatro tablas (Máquina, Modelo, Sede, Zona) con insignias *Baja*,
 *    *Cuarentena*, *Merma APPCC*, *Recall* y aviso de reinicio `.dex`.
 *  - Descarga CSV por `fetch` autenticado con `Bearer`.
 *  - Consola sin errores y rejilla de escritorio `1440 x 900` sin
 *    desbordamiento.
 *
 * La suite no puede ser hermética: exige un navegador instalado y Node 22+ con
 * `WebSocket` global (protocolo DevTools sin dependencias npm). Por eso declara
 * `new_engine` y sale con código 2, nunca 0, cuando el entorno no puede medir.
 *
 * Dogma Vanilla: PHP 8.2+ puro; el arnés del navegador es Node ESM nativo.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

/** Marca de categoría: la batería hermética no ejecuta esta suite. */
const VENDGUARD_TEST_CATEGORY = 'new_engine';

$projectRoot = dirname(__DIR__, 2);
$runner = $projectRoot . '/tests/Support/UnitEconomicsBiLayoutBrowserRunner.mjs';

echo "======================================================================\n";
echo " VENDGUARD · Layout real de la sub-pestaña M42 (T-UEB-07)\n";
echo " Categoría: new_engine (canal propio, fuera de la batería hermética)\n";
echo "======================================================================\n\n";

if (!is_file($runner)) {
    fwrite(STDERR, "  [NO EJECUTABLE] Falta el arnés {$runner}.\n");
    exit(2);
}

$nodeBinary = trim((string)shell_exec('node --version 2>&1'));
if ($nodeBinary === '' || !str_starts_with($nodeBinary, 'v')) {
    fwrite(STDERR, "  [NO EJECUTABLE] No hay Node.js disponible para hablar con DevTools.\n");
    exit(2);
}

echo "  · Node: {$nodeBinary}\n\n";

$command = 'node ' . escapeshellarg($runner);
passthru($command, $exitCode);

if ($exitCode === 0) {
    exit(0);
}

if ($exitCode === 2) {
    // La propia suite ya explicó el motivo con la marca [NO EJECUTABLE].
    exit(2);
}

exit(1);
