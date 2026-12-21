<?php

declare(strict_types=1);

/**
 * RestockerMobileEstudioCalidoLayoutBrowserTest · T-M48-07
 *
 * Certifica en un Chromium real la vista móvil del Reponedor de Ruta
 * «Estudio Cálido» (Módulo 48) sobre `App` / `RestockerRouteView`, con los
 * estilos de producción y una API simulada en `window.fetch`:
 *
 *  - State A (acceso del reponedor) y State B autenticado con
 *    `.vg-profile-bar` oculta, navbar `.vg-navbar--restocker-session` y
 *    rol «Reponedor».
 *  - Cuatro viewports: 360×800, 768×1024, 1280×720 y 1440×900.
 *  - Cabecera compacta (~62 px), barra inferior fija `< 768 px` y superior
 *    estática `>= 768 px`, primera parada visible sin scroll inicial en
 *    360×800, banners Art. II transversales (`restocker-batch-recall-banner`
 *    y `restocker-route-expired-van-alert`) sobre las 4 pestañas (`K3`).
 *  - `Ruta`, `Furgoneta`, `L1 / Máquinas`, `Más`; sheets `••• Más`,
 *    `Turno` y `Offline` (`z-index` 80, `92dvh`, cierre con `Escape`).
 *  - Hoja `Visita` Opción A (`visitSlotFilter` `Q3`, banner térmico humano y
 *    cierre explícito en 1 toque), modal anidado `Escalar SAT` sobre Visita
 *    con pila `Escape` LIFO (`z-index` 97 sobre 90).
 *  - `Mapa` (`0` emojis UI, `©` legal OSM, `92dvh`).
 *  - Cero errores JS, cero desbordamiento horizontal, cero emojis en
 *    `innerText` y objetivos táctiles `>= 44 px` en todas las superficies.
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
$runner = $projectRoot . '/tests/Support/RestockerMobileEstudioCalidoLayoutBrowserRunner.mjs';

echo "======================================================================\n";
echo " VENDGUARD · Certificación visual M48 · Reponedor «Estudio Cálido»\n";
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
