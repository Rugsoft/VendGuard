<?php

declare(strict_types=1);

/**
 * EstudioCalidoFinalAuditBrowserTest · T-M50-07
 *
 * Certifica en un Chromium real la auditoría transversal final «Estudio Cálido»
 * (Módulo 50, Oleada 6) sobre las 7 superficies del producto en 1440×900 y
 * 360×800 (`Login`, `SitePortal-Auth`, `Coordinator`, `Technician-Auth`,
 * `Restocker-Auth`, `Public-QR` y `Public-Tracking`):
 *
 *  - `overflowPx === 0`, `0` errores JS y `0` emojis visibles (salvo © legal).
 *  - `0` textos con contraste < 4,5:1 y `0` bordes de control activos < 3,0:1.
 *  - `mainCount === 1`, `<h1>` visible sin saltos de encabezado y `0` controles
 *    sin nombre accesible.
 *  - Foco visible por `Tab` en los controles iniciales (escritorio).
 *  - `prefers-reduced-motion: reduce` sin animaciones continuas.
 *  - En 360×800: `#site-code-input`, `#access-code-input` y
 *    `select[data-testid="profile-view-select"]` con `font-size >= 16px` y
 *    `height >= 44px`.
 *  - `@media print` con `body` blanco (`rgb(255, 255, 255)`).
 *  - Portabilidad CI (`QA-12`): arneses con `/assets/js/app.js` en minúscula.
 *  - Cierre documental: canal `new_engine` (111) y matriz de trazabilidad M50.
 *  - Puntuación de auditoría objetivo 19–20/20 (`CA-08`).
 *
 * La suite no puede ser hermética: exige un navegador instalado y Node 22+
 * con `WebSocket` global (protocolo DevTools sin dependencias npm). Por eso
 * declara `new_engine` y sale con código 2, nunca 0, cuando el entorno no
 * puede medir.
 *
 * Dogma Vanilla: PHP 8.2+ puro; el arnés del navegador es Node ESM nativo.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

/** Marca de categoría: la batería hermética no ejecuta esta suite. */
const VENDGUARD_TEST_CATEGORY = 'new_engine';

$projectRoot = dirname(__DIR__, 2);
$runner = $projectRoot . '/tests/Support/EstudioCalidoFinalAuditBrowserRunner.mjs';

echo "======================================================================\n";
echo " VENDGUARD · Auditoría transversal final M50 · «Estudio Cálido» (T-M50-07)\n";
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
