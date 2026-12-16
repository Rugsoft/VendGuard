<?php

declare(strict_types=1);

/**
 * VendGuard - Certificación visual y responsiva M44 «Estudio Cálido» (T-EC-07)
 * y ampliación M45 T-M45-09
 *
 * Monta CoordinatorDashboardView con los estilos de producción en un Chromium
 * headless real y certifica la cáscara de Coordinación y la superficie de
 * Triaje en los cuatro viewports objetivo: 1440 x 900, 1280 x 720, 768 x 1024
 * y 360 x 800.
 *
 * Comprueba ausencia de desbordamiento horizontal, colapso de la barra lateral
 * (240px <-> 68px), cajón móvil con Escape y retorno de foco, filtros KPI 1:1
 * con caída a 0 y btn-clear-kpi-empty, banner sanitario Art. II en carmesí de
 * alto contraste, aviso inline polling-error-notice con reintento, margen
 * derecho de chat de 88px en >= 900px, hojas A4 @media print intactas sin
 * fondo crema y cero errores de consola. T-M45-09 añade el recorrido por las 3
 * pestañas Chart.js (canvas e instancias, cambio rápido sin excepciones), Mapa
 * Territorial, Analítica Repuestos, Auditoría, Preventivo, ficha integral de
 * incidencia, @media print de ExecutiveReportModal y 0 emojis en innerText.
 *
 * La suite no puede ser hermética: exige un navegador instalado y Node 22+ con
 * `WebSocket` global (protocolo DevTools sin dependencias npm). Por eso declara
 * `new_engine` —la batería global la enumera y la deriva— y sale con código 2,
 * nunca 0, cuando el entorno no puede medir. Un verde de esta suite significa
 * que el layout se comprobó en un navegador real en los cuatro viewports.
 *
 * Dogma Vanilla: PHP 8.2+ puro; el arnés del navegador es Node ESM nativo.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

/** Marca de categoría: la batería hermética no ejecuta esta suite (necesita navegador). */
const VENDGUARD_TEST_CATEGORY = 'new_engine';

$projectRoot = dirname(__DIR__, 2);
$runner = $projectRoot . '/tests/Support/CoordinatorEstudioCalidoLayoutBrowserRunner.mjs';

echo "======================================================================\n";
echo " VENDGUARD · Certificación visual y responsiva M44 · Estudio Cálido (T-EC-07 + T-M45-09)\n";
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
    // La propia suite ya explicó el motivo con la marca [NO EJECUTABLE]; el canal
    // la lista aparte y no la cuenta como fallo.
    exit(2);
}

exit(1);
