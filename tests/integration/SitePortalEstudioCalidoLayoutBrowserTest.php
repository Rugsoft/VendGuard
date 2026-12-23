<?php

declare(strict_types=1);

/**
 * SitePortalEstudioCalidoLayoutBrowserTest · T-M46-08
 *
 * Certifica en un Chromium real el Portal de Sede B2B «Estudio Cálido»
 * (Módulo 46) montado con `App` / `LocationPortalView`, los estilos de
 * producción y una API simulada en `fetch`:
 *
 *  - Login State A y State B autenticado con barra superior consolidada.
 *  - Cuatro viewports: 1440×900, 1280×720, 768×1024 y 360×800.
 *  - Cabecera editorial única, 4 pestañas en fila única desplazable a 360 px
 *    y botones compactos de la barra con objetivo táctil >= 44 px.
 *  - Las 4 pestañas, tabla higiénica de 7 columnas en `.vg-table-wrap`,
 *    certificados con cierre `Escape`, guarda `E2` y `@media print` de
 *    `.vg-cert-printable-container`, modal `refund-pin-modal` a 360×800,
 *    error no destructivo `Q4 + Q8` (`E1`), deep link `?site=&ticket=` (`E3`)
 *    y aviso de archivo inválido `> 5 MB` / formato Art. V.5 (`E4`).
 *  - Cero errores JS, cero desbordamiento horizontal y cero emojis en
 *    `innerText` en todos los viewports.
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
$runner = $projectRoot . '/tests/Support/SitePortalEstudioCalidoLayoutBrowserRunner.mjs';

echo "======================================================================\n";
echo " VENDGUARD · Certificación visual M46 · Portal de Sede «Estudio Cálido»\n";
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
