<?php

declare(strict_types=1);

/**
 * TechnicianMobileEstudioCalidoLayoutBrowserTest · T-M47-09
 *
 * Certifica en un Chromium real la vista móvil del Técnico de Ruta
 * «Estudio Cálido» (Módulo 47) sobre `App` / `TechnicianRouteView`, con
 * los estilos de producción y una API simulada en `window.fetch`:
 *
 *  - State A (login) y State B autenticado con `.vg-profile-bar` oculta
 *    y `navbar-offline-queue-badge` visible a 360 px sin desbordamiento
 *    (`QA-15`).
 *  - Cuatro viewports: 360×800, 768×1024, 1280×720 y 1440×900.
 *  - Cabecera compacta, barra inferior fija `< 768 px` y superior
 *    `>= 768 px`, primera parada visible en el primer viewport de
 *    360×800, «En curso ahora» (`Q6`) y `tech-pending-critical-banner`
 *    por encima (`QA-10`, `K3`).
 *  - Objetivos táctiles `>= 44×44 px` y CTA de `48 px`; hojas `••• Más`,
 *    `Pausar` y `Turno` con unicidad de `btn-pause-no-access` y
 *    `btn-resume-pending-info` (`QA-14`); `Escape` cierra hojas de consulta.
 *  - Hoja de formulario `Resolver Avería` con geometría `92dvh` y
 *    protección de borrador sucio ante backdrop y `Escape` (`Q4`, `QA-9`).
 *  - `Preventivo`, `Furgoneta` montada bajo demanda con badge (`Q5`),
 *    `Más` con `TechnicianMetricsView` y `Mis Horas`.
 *  - Tira offline compacta de 44 px y copias `> 4 h` / `> 12 h` con
 *    cero emojis en `innerText` (`QA-8`).
 *  - Deep link `?tech=1&ticket=INC-2026-0103` sin autenticar, con filtro
 *    activo que se restablece y `scroll-margin-top/bottom` (`QA-13`).
 *  - Cero errores JS y cero desbordamiento horizontal en todas las
 *    superficies.
 *
 * La suite no puede ser hermética: exige un navegador instalado y Node
 * 22+ con `WebSocket` global (protocolo DevTools sin dependencias npm).
 * Por eso declara `new_engine` y sale con código 2, nunca 0, cuando el
 * entorno no puede medir.
 *
 * Dogma Vanilla: PHP 8.2+ puro; el arnés del navegador es Node ESM nativo.
 * Dualismo Lingüístico: código en inglés, documentación y mensajes en castellano.
 */

/** Marca de categoría: la batería hermética no ejecuta esta suite. */
const VENDGUARD_TEST_CATEGORY = 'new_engine';

$projectRoot = dirname(__DIR__, 2);
$runner = $projectRoot . '/tests/Support/TechnicianMobileEstudioCalidoLayoutBrowserRunner.mjs';

echo "======================================================================\n";
echo " VENDGUARD · Certificación visual M47 · Técnico «Estudio Cálido»\n";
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
