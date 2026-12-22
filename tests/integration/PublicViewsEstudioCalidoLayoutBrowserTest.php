<?php

declare(strict_types=1);

/**
 * PublicViewsEstudioCalidoLayoutBrowserTest · T-M49-07
 *
 * Certifica en un Chromium real las vistas públicas ciudadanas «Estudio Cálido»
 * del Módulo 49 (`QrReportView`, `QrRefundRequestBlock`, `QrSanitaryQuarantineModal`,
 * `QrSeasonalPauseNotice`, `QrInactiveMachineNotice` y `PublicRefundTrackingView`)
 * montadas con `App`, los estilos de producción y una API simulada en `fetch`:
 *
 *  - Cuatro viewports: 360×800, 768×1024, 1280×720 y 1440×900.
 *  - Cáscara `.vg-public-shell` (`max-width: 560px`, cabecera sticky de 52 px
 *    con `<VgIcon name="shield-check" />`, `VendGuard` e insignia contextual,
 *    pie con `©`).
 *  - `0` errores JS, `0` desbordamiento horizontal y `0` emojis visibles en DOM
 *    en todas las superficies.
 *  - Objetivos táctiles `>= 44 px`; inputs `>= 16 px` en `360×800`.
 *  - Contraste Art. II en cuarentena (`--color-error-bg/border/text`) con salida
 *    `vg-btn-secondary` (`K3`).
 *  - Estados `SEASONAL_PAUSE`, `INACTIVE`, `ACTIVE_INCIDENT`, `UNDER_WARRANTY`,
 *    `LOAD_ERROR` y `NOT_FOUND`; confirmación con resguardo, PIN y «Copiar PIN».
 *  - Tracking «Acción Primero» (PIN o rectificación antes del resumen), recarga
 *    no destructiva (`Q3`), estado `REJECTED` diferenciado (`A1`) y `0` `✓`
 *    literal; `prefers-reduced-motion: reduce` anula animaciones de skeletons
 *    y spinners.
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
$runner = $projectRoot . '/tests/Support/PublicViewsEstudioCalidoLayoutBrowserRunner.mjs';

echo "======================================================================\n";
echo " VENDGUARD · Certificación visual M49 · Vistas Públicas «Estudio Cálido»\n";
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
