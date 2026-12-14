<?php

declare(strict_types=1);

/**
 * SiteServiceHistoryLayoutBrowserTest · T-SHV-07
 *
 * Certifica en un Chromium real la pestaña «🏛️ Histórico y Albaranes» del
 * Portal de Sede (Módulo 43) montada con `LocationPortalView`, los estilos de
 * producción y una API simulada:
 *
 *  - Documento `360 x 800` sin desbordamiento horizontal y controles táctiles
 *    de al menos 44 px.
 *  - Pestaña 1 con «📄 Albarán anterior» en una reapertura (`QA-1`).
 *  - Pestaña 4 con 5 KPI, alerta sanitaria, filtros, `month=all`, paginación y
 *    una única selección de mes.
 *  - Albarán de sede con técnico y DNI enmascarados y selector de visitas.
 *  - Informe A4 con avisos de perfiles mixtos y truncado a 200.
 *  - `emulateMedia('print')` real: papel visible con caja y sin página en
 *    blanco, tanto para el informe como para el albarán.
 *  - Escritorio `1440 x 900` sin desbordamiento y consola limpia.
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
$runner = $projectRoot . '/tests/Support/SiteServiceHistoryLayoutBrowserRunner.mjs';

echo "======================================================================\n";
echo " VENDGUARD · Layout real del histórico de sede (T-SHV-07)\n";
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
