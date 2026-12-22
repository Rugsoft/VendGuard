<?php

declare(strict_types=1);

/**
 * DesignTokensTest
 *
 * Suite de pruebas unitarias para validar las variables CSS del Sistema de Diseño
 * «Estudio Cálido» (Módulo 44, RF-01, RNF-01, design.md, contrato técnico v1.2).
 *
 * Valida la condición "Hecho cuando":
 * - El archivo design-tokens.css existe físicamente en public/assets/css/.
 * - Define los tokens canónicos «Estudio Cálido» (primary #3e5673, canvas #f8f7f5,
 *   slate #1f242d, sidebar #f5f1ec, sidebar-active #ede4dd, hairline #e8e4de,
 *   ink-muted #5e6776, primary-hover #31455e y primary-dark #28384d).
 * - Define las parejas pastel WCAG AA (salvia, azul niebla, lavanda, arena y rosa
 *   arcilla/carmesí Art. II) y el botón peligro (#9e2f29 / #7d221d).
 * - Define los 7 tokens de gráficas --color-chart-* (M45, RF-01.1, WCAG 1.4.11).
 * - Define las primitivas públicas .vg-public-* y .sr-only del M49 (RF-01, QA-2,
 *   QA-12, QA-16): shell, header, main, footer, card, skeleton, spinner, radios,
 *   método, PIN, timeline con pending/skipped en --color-ink-muted, inputs 16px en
 *   <= 767px y prefers-reduced-motion, preservando .qr-card/.qr-card-center/.qr-spinner.
 * - Define bordes de 8px en elementos interactivos (--radius-interactive: 8px),
 *   12px en tarjetas (--radius-card: 12px) y 6px en insignias (--radius-badge: 6px).
 * - Importa las fuentes web Inter y DM Sans.
 *
 * Dogma Vanilla: Ejecutable nativamente sin librerías externas.
 */

echo "======================================================================\n";
echo " VendGuard: Suite de Pruebas Unitarias - DesignTokensTest (T-31 / M44)\n";
echo "======================================================================\n\n";

$assertions = 0;
$failures = 0;

$assert = function (string $caseTitle, bool $condition, string $message = '') use (&$assertions, &$failures): void {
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

$cssFilePath = dirname(__DIR__, 2) . '/public/assets/css/design-tokens.css';

// =====================================================================
// GRUPO 1: Existencia e Integridad del Fichero CSS
// =====================================================================
echo "--- Grupo 1: Existencia e Integridad del Archivo CSS ---\n";

$fileExists = file_exists($cssFilePath);
$assert("1.1 El archivo public/assets/css/design-tokens.css existe", $fileExists, "Ruta no encontrada: {$cssFilePath}");

if (!$fileExists) {
    echo "\n[ERROR CRITICO] Archivo CSS no encontrado. Abortando pruebas.\n";
    exit(1);
}

$cssContent = (string) file_get_contents($cssFilePath);
$assert("1.2 El archivo CSS no está vacío", strlen(trim($cssContent)) > 0);

$cssHas = static function (string $pattern) use ($cssContent): bool {
    return (bool) preg_match($pattern, $cssContent);
};

// =====================================================================
// GRUPO 2: Importación de Fuentes Web (Inter & DM Sans)
// =====================================================================
echo "\n--- Grupo 2: Tipografías Oficiales (Inter y DM Sans) ---\n";

$hasGoogleFontsImport = (bool) preg_match('/@import\s+url\([\'"][^\'"]*fonts\.googleapis\.com[^\'"]*[\'"]\);/i', $cssContent);
$assert("2.1 Importa fuentes web mediante @import de Google Fonts", $hasGoogleFontsImport);

$hasInterFont = stripos($cssContent, 'Inter') !== false;
$assert("2.2 Contiene la fuente Inter para cuerpo de texto y etiquetas", $hasInterFont);

$hasDmSansFont = stripos($cssContent, 'DM Sans') !== false;
$assert("2.3 Contiene la fuente DM Sans para titulares y display", $hasDmSansFont);

// =====================================================================
// GRUPO 3: Paleta «Estudio Cálido» (superficies, tintas y acciones)
// =====================================================================
echo "\n--- Grupo 3: Tokens de Color «Estudio Cálido» ---\n";

$assert(
    "3.1 Define --color-primary: #3e5673 (Azul pizarra profundo / Voltaje)",
    $cssHas('/--color-primary:\s*#3e5673\b/i')
);
$assert(
    "3.2 Define --color-canvas: #f8f7f5 (Lienzo blanco cálido)",
    $cssHas('/--color-canvas:\s*#f8f7f5\b/i')
);
$assert(
    "3.3 Define --color-slate: #1f242d (Tinta carbón principal)",
    $cssHas('/--color-slate:\s*#1f242d\b/i')
);
$assert(
    "3.4 Define --color-sidebar: #f5f1ec (Barra lateral lino)",
    $cssHas('/--color-sidebar:\s*#f5f1ec\b/i')
);
$assert(
    "3.5 Define --color-sidebar-active: #ede4dd (Ítem activo)",
    $cssHas('/--color-sidebar-active:\s*#ede4dd\b/i')
);
$assert(
    "3.6 Define --color-hairline: #e8e4de (Borde hairline principal)",
    $cssHas('/--color-hairline:\s*#e8e4de\b/i')
);
$assert(
    "3.7 Define --color-ink: #1f242d (Tinta de titulares y cifras)",
    $cssHas('/--color-ink:\s*#1f242d\b/i')
);
$assert(
    "3.8 Define --color-ink-muted: #5e6776 (Metadatos y grupos)",
    $cssHas('/--color-ink-muted:\s*#5e6776\b/i')
);
$assert(
    "3.9 Define --color-primary-hover: #31455e y --color-primary-dark: #28384d",
    $cssHas('/--color-primary-hover:\s*#31455e\b/i') && $cssHas('/--color-primary-dark:\s*#28384d\b/i')
);
$assert(
    "3.10 Define la pareja pastel Salvia (--color-success-bg: #eaf1ea / text #35523d)",
    $cssHas('/--color-success-bg:\s*#eaf1ea\b/i') && $cssHas('/--color-success-text:\s*#35523d\b/i')
);
$assert(
    "3.11 Define la pareja pastel Azul Niebla (--color-info-bg: #ebf0f6 / text #364f6b)",
    $cssHas('/--color-info-bg:\s*#ebf0f6\b/i') && $cssHas('/--color-info-text:\s*#364f6b\b/i')
);
$assert(
    "3.12 Define la pareja pastel Lavanda (--color-pastel-lavender-bg: #f0edf5 / text #4e4366)",
    $cssHas('/--color-pastel-lavender-bg:\s*#f0edf5\b/i') && $cssHas('/--color-pastel-lavender-text:\s*#4e4366\b/i')
);
$assert(
    "3.13 Define la pareja pastel Arena (--color-warning-bg: #f7efe2 / text #785525)",
    $cssHas('/--color-warning-bg:\s*#f7efe2\b/i') && $cssHas('/--color-warning-text:\s*#785525\b/i')
);
$assert(
    "3.14 Define el carmesí Art. II (--color-error-bg: #fceceb / border #c95b54 / text #8c2d27)",
    $cssHas('/--color-error-bg:\s*#fceceb\b/i')
        && $cssHas('/--color-error-border:\s*#c95b54\b/i')
        && $cssHas('/--color-error-text:\s*#8c2d27\b/i')
);
$assert(
    "3.15 Define el botón peligro (--color-danger: #9e2f29 / --color-danger-border: #7d221d)",
    $cssHas('/--color-danger:\s*#9e2f29\b/i') && $cssHas('/--color-danger-border:\s*#7d221d\b/i')
);

// =====================================================================
// GRUPO 4: Radios de Borde (8px interactivos / 12px tarjetas / 6px badges)
// =====================================================================
echo "\n--- Grupo 4: Radios de Borde (--radius-interactive / --radius-card / --radius-badge) ---\n";

$assert(
    "4.1 Define --radius-interactive: 8px para elementos interactivos",
    $cssHas('/--radius-interactive:\s*8px\b/i')
);
$assert(
    "4.2 Define --radius-card: 12px para tarjetas y paneles",
    $cssHas('/--radius-card:\s*12px\b/i')
);
$assert(
    "4.3 Define --radius-badge: 6px para insignias y píldoras de estado",
    $cssHas('/--radius-badge:\s*6px\b/i')
);

// =====================================================================
// GRUPO 5: Componentes Base y Clases de Utilidad
// =====================================================================
echo "\n--- Grupo 5: Clases Base de Componentes UI ---\n";

$hasCardClass = (bool) preg_match('/\.vg-card\s*\{[^}]*--radius-card/s', $cssContent);
$assert("5.1 La clase .vg-card aplica el radio de tarjeta (--radius-card)", $hasCardClass);

$hasBtnClass = (bool) preg_match('/\.vg-btn\s*\{[^}]*--radius-interactive/s', $cssContent);
$assert("5.2 La clase .vg-btn aplica el radio interactivo (--radius-interactive)", $hasBtnClass);

$hasInputClass = (bool) preg_match('/\.(vg-input|vg-select|vg-textarea)[^\{]*\{[^}]*--radius-interactive/s', $cssContent);
$assert("5.3 Los controles de formulario aplican el radio interactivo (--radius-interactive)", $hasInputClass);

$hasBadgeClass = (bool) preg_match('/\.vg-badge\s*\{[^}]*--radius-badge/s', $cssContent);
$assert("5.4 Las insignias de estado aplican el radio de insignia (--radius-badge)", $hasBadgeClass);

// =====================================================================
// GRUPO 6: Tokens de Gráficas --color-chart-* (M45 · RF-01.1)
// =====================================================================
echo "\n--- Grupo 6: Tokens de Gráficas --color-chart-* (M45 · RF-01.1) ---\n";

$chartTokens = [
    '--color-chart-slate' => '#4d6889',
    '--color-chart-sage' => '#557a61',
    '--color-chart-ochre' => '#a67432',
    '--color-chart-lavender' => '#6f628c',
    '--color-chart-crimson' => '#a83c35',
    '--color-chart-neutral' => '#858d99',
    '--color-chart-line' => '#2f3947',
];

$chartIndex = 0;
foreach ($chartTokens as $tokenName => $tokenHex) {
    $chartIndex++;
    $assert(
        sprintf('6.%d Define %s: %s (paleta de gráficas WCAG 1.4.11)', $chartIndex, $tokenName, $tokenHex),
        $cssHas('/' . preg_quote($tokenName, '/') . ':\s*' . preg_quote($tokenHex, '/') . '\b/i')
    );
}

// =====================================================================
// GRUPO 7: Primitivas públicas .vg-public-* y refactor §13 (M49 · RF-01)
// =====================================================================
echo "\n--- Grupo 7: Primitivas públicas .vg-public-* y refactor §13 (M49) ---\n";

$publicClasses = [
    '.vg-public-shell',
    '.vg-public-header',
    '.vg-public-header__inner',
    '.vg-public-main',
    '.vg-public-footer',
    '.vg-public-card',
    '.vg-public-icon-badge',
    '.vg-public-skeleton',
    '.vg-public-skeleton-line',
    '.vg-public-spinner',
    '.vg-public-radio-group',
    '.vg-public-radio-option',
    '.vg-public-method-group',
    '.vg-public-method-option',
    '.vg-public-pin-display',
    '.vg-public-timeline',
    '.vg-public-details',
    '.vg-public-refund-block',
    '.sr-only',
];
$missingPublicClasses = array_values(array_filter(
    $publicClasses,
    static fn (string $selector): bool => !(bool) preg_match('/' . preg_quote($selector, '/') . '(?![A-Za-z0-9_-])/', $cssContent)
));
$assert(
    '7.1 Declara las 19 primitivas .vg-public-* y .sr-only de la cáscara pública',
    $missingPublicClasses === [],
    'faltan: ' . implode(', ', $missingPublicClasses)
);

$timelineStates = ['complete', 'current', 'pending', 'skipped', 'rejected'];
$missingTimelineStates = array_values(array_filter(
    $timelineStates,
    static fn (string $state): bool => !(bool) preg_match('/\.vg-public-timeline__node--' . $state . '(?![A-Za-z0-9_-])/', $cssContent)
));
$assert(
    '7.2 Declara los 5 estados del nodo de .vg-public-timeline (complete|current|pending|skipped|rejected)',
    $missingTimelineStates === [],
    'faltan estados: ' . implode(', ', $missingTimelineStates)
);

$assert(
    '7.3 Los nodos pending y skipped del timeline usan borde --color-ink-muted (>= 3:1, QA-16)',
    (bool) preg_match('/\.vg-public-timeline__node--pending\s*\{[^}]*border\s*:\s*1px\s+solid\s+var\(--color-ink-muted\)/s', $cssContent)
        && (bool) preg_match('/\.vg-public-timeline__node--skipped\s*\{[^}]*border\s*:\s*1px\s+dashed\s+var\(--color-ink-muted\)/s', $cssContent)
);

$assert(
    '7.4 Preserva .qr-card, .qr-card-center y .qr-spinner (radio de explosión, QA-12)',
    (bool) preg_match('/\.qr-card\s*\{/', $cssContent)
        && (bool) preg_match('/\.qr-card-center\s*\{/', $cssContent)
        && (bool) preg_match('/\.qr-spinner\s*\{/', $cssContent)
);

$assert(
    '7.5 Refactor §13 a tokens: .qr-* sin literales hex y @keyframes qr-pulse sin naranja rgba literal',
    !(bool) preg_match('/\.qr-(?:header|card|machine-chip-card|footer)\s*\{[^}]*#[0-9a-fA-F]{3,8}/s', $cssContent)
        && !(bool) preg_match('/rgba\(\s*249\s*,\s*115\s*,\s*22/', $cssContent)
);

$assert(
    '7.6 Inputs dentro de .vg-public-shell a 16px en <= 767px y altura táctil de 44px',
    (bool) preg_match('/@media\s*\(max-width:\s*767px\)\s*\{[^}]*\.vg-public-shell\s+\.vg-input[^}]*font-size:\s*16px/s', $cssContent)
        && (bool) preg_match('/\.vg-public-shell\s+\.vg-input[^{]*\{[^}]*min-height:\s*44px/s', $cssContent)
);

$assert(
    '7.7 Respeta prefers-reduced-motion en .qr-indicator-pulse, .vg-public-skeleton-line y .vg-public-spinner',
    (bool) preg_match('/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*\.qr-indicator-pulse[^}]*\.vg-public-skeleton-line[^}]*\.vg-public-spinner[^}]*animation:\s*none/s', $cssContent)
);

$assert(
    '7.8 Sin selectores retirados .btn* ni .qr-btn* en design-tokens.css (QA-2)',
    !(bool) preg_match('/\.(?:qr-)?btn(?:-[A-Za-z0-9_-]+)?(?![A-Za-z0-9_-])/', (string) preg_replace('/\/\*[\s\S]*?\*\//', ' ', $cssContent))
);

// =====================================================================
// RESUMEN DE EJECUCIÓN
// =====================================================================
echo "\n======================================================================\n";
echo " Total Aserciones: {$assertions} | Exitosas: " . ($assertions - $failures) . " | Fallidas: {$failures}\n";

if ($failures === 0) {
    echo " RESULTADO: 100% EN VERDE. CONDICIÓN T-31 CUMPLIDA CON ÉXITO.\n";
    echo "======================================================================\n";
    exit(0);
} else {
    echo " RESULTADO: FALLO EN {$failures} ASERCIONES.\n";
    echo "======================================================================\n";
    exit(1);
}
