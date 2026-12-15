<?php

declare(strict_types=1);

/**
 * ConstitutionalAuditTest (T-41)
 * 
 * Suite de Auditoría Constitucional Automática para el Cierre del MVP de VendGuard.
 * Valida de forma estricta los Artículos I al VII de `constitution.md`:
 * 
 * - Artículo I: Supremacía de la Especificación y cero mocks en código de producción.
 * - Artículo II: Principio de Precaución y Seguridad Alimentaria (Criticidad Innegociable).
 * - Artículo III: Prohibición absoluta de borrado físico destructivo (cero `DELETE FROM` en producción).
 * - Artículo IV: Minimalismo Tecnológico, Dogma Vanilla, tipado estricto en el 100% de ficheros PHP y cero frameworks pesados.
 * - Artículo V: Integridad de Reglas de Negocio (20 caracteres de resolución, 48h de garantía, 5MB upload).
 * - Artículo VI: Delimitación Sagrada del Alcance (Anti-Feature Creep, cero telemetría IoT / MDB).
 * - Artículo VII: Inmutabilidad constitucional.
 * 
 * Hecho cuando: Se comprueba que no existe ningún `DELETE FROM` en el código, cero frameworks pesados,
 *               tipado estricto en el 100% de ficheros PHP y cumplimiento de los tokens visuales de Docker.
 */

require_once __DIR__ . '/../bootstrap.php';

// Colores de salida en terminal
$colorBold  = "\033[1m";
$colorGreen = "\033[32m";
$colorRed   = "\033[31m";
$colorReset = "\033[0m";

echo "{$colorBold}======================================================================{$colorReset}\n";
echo "{$colorBold} VendGuard: Auditoría Constitucional y Cierre del MVP (T-41){$colorReset}\n";
echo "{$colorBold}======================================================================{$colorReset}\n\n";

$assertions = 0;
$failures = 0;

$assert = function (string $rule, bool $condition, string $detail = '') use (&$assertions, &$failures, $colorGreen, $colorRed, $colorReset): void {
    $assertions++;
    if ($condition) {
        echo "  {$colorGreen}[PASS]{$colorReset} {$rule}\n";
    } else {
        echo "  {$colorRed}[FAIL]{$colorReset} {$rule}\n";
        if ($detail !== '') {
            echo "         Motivo: {$detail}\n";
        }
        $failures++;
    }
};

$baseDir = dirname(__DIR__, 2);

/**
 * Recopila todos los archivos de un directorio de forma recursiva con una extensión dada.
 */
function collectFiles(string $dir, string $ext): array {
    if (!is_dir($dir)) return [];
    $iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir));
    $files = [];
    foreach ($iterator as $file) {
        if ($file->isFile() && $file->getExtension() === $ext) {
            $files[] = $file->getPathname();
        }
    }
    return $files;
}

// ─────────────────────────────────────────────────────────────────────────
// AUDITORÍA 1: ARTÍCULO III — CERO BORRADO FÍSICO (NO "DELETE FROM" EN SRC Y PUBLIC)
// ─────────────────────────────────────────────────────────────────────────
echo "{$colorBold}--- 1. Artículo III: Inviolabilidad de Datos y Cero Borrado Físico ---{$colorReset}\n";

$prodPhpFiles = array_merge(
    collectFiles($baseDir . '/src', 'php'),
    collectFiles($baseDir . '/public', 'php')
);

$deleteFromViolations = [];
foreach ($prodPhpFiles as $filePath) {
    $content = (string)file_get_contents($filePath);
    if (preg_match('/\bDELETE\s+FROM\b/i', $content)) {
        $deleteFromViolations[] = str_replace($baseDir, '', $filePath);
    }
}

$assert(
    "1.1 Cero sentencias 'DELETE FROM' en todo el código de producción (src/ y public/)",
    empty($deleteFromViolations),
    "Se detectaron sentencias DELETE FROM en: " . implode(', ', $deleteFromViolations)
);

// Verificar implementación de borrado lógico (soft delete) en repositorios
$incidentRepoContent = (string)file_get_contents($baseDir . '/src/Infrastructure/Repository/PdoIncidentRepository.php');
$assert(
    "1.2 PdoIncidentRepository aplica soft delete y filtro deleted_at IS NULL",
    str_contains($incidentRepoContent, 'deleted_at IS NULL') && str_contains($incidentRepoContent, 'CANCELLED')
);

// ─────────────────────────────────────────────────────────────────────────
// AUDITORÍA 2: ARTÍCULO IV — DOGMA VANILLA Y CERO FRAMEWORKS PESADOS
// ─────────────────────────────────────────────────────────────────────────
echo "\n{$colorBold}--- 2. Artículo IV: Minimalismo Tecnológico y Cero Bloatware ---{$colorReset}\n";

// Verificar ausencia de dependencias externas / frameworks en raíz
$composerJsonExists = file_exists($baseDir . '/composer.json');
$vendorDirExists = is_dir($baseDir . '/vendor');
$nodeModulesExists = is_dir($baseDir . '/node_modules');

$assert(
    "2.1 Ausencia total de composer.json / paquetes de terceros en tiempo de ejecución",
    !$composerJsonExists
);
$assert(
    "2.2 Ausencia total de directorio vendor/ externo (Arquitectura Vanilla PHP puro)",
    !$vendorDirExists
);
$assert(
    "2.3 Ausencia total de node_modules/ en producción (Frontend Vanilla ESM)",
    !$nodeModulesExists
);

// ─────────────────────────────────────────────────────────────────────────
// AUDITORÍA 3: ARTÍCULO IV — TIPADO ESTRICTO EN EL 100% DE FICHEROS PHP
// ─────────────────────────────────────────────────────────────────────────
echo "\n{$colorBold}--- 3. Artículo IV: Tipado Estricto (declare(strict_types=1)) ---{$colorReset}\n";

$allPhpFiles = array_merge(
    collectFiles($baseDir . '/src', 'php'),
    collectFiles($baseDir . '/public', 'php'),
    collectFiles($baseDir . '/tests', 'php')
);

$missingStrictTypes = [];
foreach ($allPhpFiles as $filePath) {
    $content = (string)file_get_contents($filePath);
    if (!str_contains($content, 'declare(strict_types=1);')) {
        $missingStrictTypes[] = str_replace($baseDir, '', $filePath);
    }
}

$assert(
    "3.1 Tipado estricto (declare(strict_types=1);) en el 100% de ficheros PHP (" . count($allPhpFiles) . " ficheros)",
    empty($missingStrictTypes),
    "Ficheros sin tipado estricto: " . implode(', ', $missingStrictTypes)
);

// ─────────────────────────────────────────────────────────────────────────
// AUDITORÍA 4: RNF-06 & DESIGN TOKENS — SISTEMA DE DISEÑO DOCKER
// ─────────────────────────────────────────────────────────────────────────
echo "\n{$colorBold}--- 4. RNF-01 y Sistema de Diseño Visual «Estudio Cálido» ---{$colorReset}\n";

$cssPath = $baseDir . '/public/assets/css/design-tokens.css';
$assert("4.1 Archivo design-tokens.css existe e integrado", file_exists($cssPath));
$cssContent = (string)file_get_contents($cssPath);

// Paleta «Estudio Cálido» (Módulo 44, RF-01)
$assert(
    "4.2 Paleta Estudio Cálido: Voltaje primario azul pizarra (#3e5673)",
    str_contains($cssContent, '--color-primary: #3e5673')
);
$assert(
    "4.3 Paleta Estudio Cálido: Superficie canvas cálida (#f8f7f5)",
    str_contains($cssContent, '--color-canvas: #f8f7f5')
);
$assert(
    "4.4 Paleta Estudio Cálido: Tinta de texto carbón (#1f242d)",
    str_contains($cssContent, '--color-slate: #1f242d')
);

// Tipografía
$assert(
    "4.5 Tipografía Estudio Cálido: DM Sans para titulares y visualización",
    str_contains($cssContent, "'DM Sans'")
);
$assert(
    "4.6 Tipografía Estudio Cálido: Inter para cuerpo, navegación y botones",
    str_contains($cssContent, "'Inter'")
);

// Radios
$assert(
    "4.7 Radios: 8px para elementos interactivos (--radius-interactive)",
    str_contains($cssContent, '--radius-interactive: 8px')
);
$assert(
    "4.8 Radios: 12px para tarjetas y paneles (--radius-card)",
    str_contains($cssContent, '--radius-card: 12px')
);
$assert(
    "4.9 Radios: 6px para insignias (--radius-badge)",
    str_contains($cssContent, '--radius-badge: 6px')
);
$assert(
    "4.10 Artículo II: alerta sanitaria de alto contraste (#8c2d27 sobre #fceceb, borde #c95b54)",
    str_contains($cssContent, '--color-error-bg: #fceceb')
        && str_contains($cssContent, '--color-error-border: #c95b54')
        && str_contains($cssContent, '--color-error-text: #8c2d27')
);

// ─────────────────────────────────────────────────────────────────────────
// AUDITORÍA 5: ARTÍCULO II — SEGURIDAD ALIMENTARIA (CRITICIDAD INNEGOCIABLE)
// ─────────────────────────────────────────────────────────────────────────
echo "\n{$colorBold}--- 5. Artículo II: Principio de Precaución y Seguridad Alimentaria ---{$colorReset}\n";

$urgencyCalcContent = (string)file_get_contents($baseDir . '/src/Core/Service/UrgencyCalculator.php');
$assert(
    "5.1 UrgencyCalculator fuerza CRITICAL ante rotura de frío en alimentos perecederos",
    str_contains($urgencyCalcContent, "PERISHABLE_FOOD") &&
    str_contains($urgencyCalcContent, "TEMPERATURE_COLD") &&
    str_contains($urgencyCalcContent, "UrgencyLevel::CRITICAL")
);
$assert(
    "5.2 UrgencyCalculator fuerza CRITICAL ante máquina de alimentos apagada (ELECTRICAL_OFF)",
    str_contains($urgencyCalcContent, "ELECTRICAL_OFF")
);

// ─────────────────────────────────────────────────────────────────────────
// AUDITORÍA 6: ARTÍCULO V — INTEGRIDAD INVIOLABLE DE REGLAS DE NEGOCIO
// ─────────────────────────────────────────────────────────────────────────
echo "\n{$colorBold}--- 6. Artículo V: Integridad Inviolable de Reglas de Negocio ---{$colorReset}\n";

$resolutionValContent = (string)file_get_contents($baseDir . '/src/Core/Service/ResolutionValidator.php');
$assert(
    "6.1 Regla RF-08: Exigencia de mínimo 20 caracteres independientes en diagnóstico y solución",
    str_contains($resolutionValContent, "20") &&
    str_contains($resolutionValContent, "mb_strlen")
);

$schemaContent = (string)file_get_contents($baseDir . '/database/supabase_init.sql');
$assert(
    "6.2 Regla RF-02: Índice único condicional para bloqueo atómico de duplicados en BD",
    str_contains($schemaContent, "uq_machine_active_ticket")
);

$uploaderContent = (string)file_get_contents($baseDir . '/src/Infrastructure/Storage/LocalFileUploader.php');
$assert(
    "6.3 Regla RNF-05: Límite estricto de 5 MB y validación de tipos MIME seguros",
    str_contains($uploaderContent, "5 * 1024 * 1024") &&
    str_contains($uploaderContent, "image/jpeg") &&
    str_contains($uploaderContent, "image/png") &&
    str_contains($uploaderContent, "image/webp")
);

// ─────────────────────────────────────────────────────────────────────────
// AUDITORÍA 7: ARTÍCULO VI — DELIMITACIÓN DEL ALCANCE (ANTI-FEATURE CREEP)
// ─────────────────────────────────────────────────────────────────────────
echo "\n{$colorBold}--- 7. Artículo VI: Delimitación Sagrada del Alcance (Anti-Feature Creep) ---{$colorReset}\n";

// `van_inventory` se retira de esta lista el 21/10/2026: el Product Owner cerró la Fase 1 y
// autorizó el Módulo 18 con alcance mínimo —stock por técnico, descuento automático y alerta de
// bajo umbral—. Lo que sigue vedado es el resto de la Fase 2: telemetría MDB/DEX, albarán
// automático, pedidos, picking y valoración monetaria. El Artículo VI no distingue por nombre de
// tabla, así que la guarda sigue mirando los términos que aún no tienen autorización.
$prohibitedTerms = ['telemetry', 'mdb_protocol', 'dex_protocol', 'payment_gateway', 'stripe', 'paypal'];
$creepDetected = [];

foreach ($prodPhpFiles as $filePath) {
    $content = strtolower((string)file_get_contents($filePath));
    foreach ($prohibitedTerms as $term) {
        if (str_contains($content, $term)) {
            $creepDetected[] = str_replace($baseDir, '', $filePath) . " ({$term})";
        }
    }
}

$assert(
    "7.1 Cero código de telemetría IoT MDB/DEX ni pasarelas de pago (Foco estricto en MVP)",
    empty($creepDetected),
    "Términos no autorizados detectados: " . implode(', ', $creepDetected)
);

// ─────────────────────────────────────────────────────────────────────────
// AUDITORÍA 8: MÓDULO QR — ARTÍCULOS I A VII (T-QR-16)
// ─────────────────────────────────────────────────────────────────────────
echo "\n{$colorBold}--- 8. Módulo QR: Auditoría Constitucional y Seguridad Zero Trust (T-QR-16) ---{$colorReset}\n";

// 8.1 Dogma Vanilla en Generación QR
$matrixGenFile = $baseDir . '/src/Core/Domain/Service/QrMatrixGenerator.php';
$svgRenderFile = $baseDir . '/src/Core/Domain/Service/NativeSvgQrRenderer.php';
$assert(
    "8.1 Algoritmo QR nativo puro sin paquetes externos (Reed-Solomon Vanilla en PHP)",
    file_exists($matrixGenFile) && file_exists($svgRenderFile)
);

// 8.2 Blindaje de Privacidad y Zero Trust en Scan Público (Art. V.4)
$scanCtrlContent = (string)file_get_contents($baseDir . '/src/Presentation/Controller/QrScanController.php');
$scanServiceContent = (string)file_get_contents($baseDir . '/src/Application/Service/QrScanService.php');
$assert(
    "8.2 QrScanController y QrScanService NO exponen assigned_technician ni notas internas en escaneo público",
    !str_contains($scanCtrlContent, "'assigned_technician'") &&
    !str_contains($scanServiceContent, "'internal_notes'") &&
    !str_contains($scanServiceContent, "'resolution_notes'")
);

// 8.3 Control de Acceso RBAC en etiquetas de coordinador
$routerContent = (string)file_get_contents($baseDir . '/src/Presentation/Routing/AppRouter.php');
$assert(
    "8.3 Endpoints /qr-label y /qr-batch protegidos por InternalAuthMiddleware('COORDINATOR')",
    str_contains($routerContent, "/api/coordinator/machines/{id}/qr-label") &&
    str_contains($routerContent, "/api/coordinator/locations/{id}/qr-batch") &&
    str_contains($routerContent, "COORDINATOR")
);

// 8.4 Dualismo Lingüístico en componentes Frontend QR
$qrViewContent = (string)file_get_contents($baseDir . '/public/assets/js/views/QrReportView.js');
$assert(
    "8.4 Dualismo Lingüístico: QrReportView utiliza inglés en código y español en interfaz",
    str_contains($qrViewContent, "export const QrReportView") &&
    str_contains($qrViewContent, "resolveMachine") &&
    str_contains($qrViewContent, "submitReport") &&
    str_contains($qrViewContent, "Asistencia Técnica") &&
    str_contains($qrViewContent, "Aviso Registrado con Éxito")
);

// ─────────────────────────────────────────────────────────────────────────
// AUDITORÍA 9: MÓDULO DE MÉTRICAS Y AUDITORÍA — ARTÍCULOS I A VII (T-MET-16)
// ─────────────────────────────────────────────────────────────────────────
echo "\n{$colorBold}--- 9. Módulo Métricas y Auditoría: Auditoría Constitucional (T-MET-16) ---{$colorReset}\n";

// 9.1 Dogma Vanilla en Analítica y Exportación (Art. I y IV)
$mttrMetricFile = $baseDir . '/src/Core/Domain/Model/MttrMetric.php';
$calcServiceFile = $baseDir . '/src/Application/Service/MetricsCalculationService.php';
$exportServiceFile = $baseDir . '/src/Application/Service/MetricsExportService.php';
$exportServiceContent = file_exists($exportServiceFile) ? (string)file_get_contents($exportServiceFile) : '';

$assert(
    "9.1 Dogma Vanilla: Cálculo analítico y exportación CSV nativos sin dependencias externas",
    file_exists($mttrMetricFile) &&
    file_exists($calcServiceFile) &&
    file_exists($exportServiceFile) &&
    str_contains($exportServiceContent, "\\xEF\\xBB\\xBF") &&
    str_contains($exportServiceContent, "10000")
);

// 9.2 Seguridad Alimentaria y SLAs Críticos (Art. II)
$kpiSummaryFile = $baseDir . '/src/Core/Domain/Model/KpiSummary.php';
$pdoMetricsRepoFile = $baseDir . '/src/Infrastructure/Repository/PdoMetricsRepository.php';
$kpiSummaryContent = file_exists($kpiSummaryFile) ? (string)file_get_contents($kpiSummaryFile) : '';
$pdoMetricsRepoContent = file_exists($pdoMetricsRepoFile) ? (string)file_get_contents($pdoMetricsRepoFile) : '';

$assert(
    "9.2 Artículo II: SLA innegociable de 4.0h para máquinas de alimentos perecederos y 24.0h general",
    str_contains($kpiSummaryContent, "SLA_PERISHABLE_HOURS = 4.0") &&
    str_contains($kpiSummaryContent, "SLA_GENERAL_HOURS") &&
    str_contains($pdoMetricsRepoContent, "PERISHABLE_FOOD") &&
    str_contains($pdoMetricsRepoContent, "240")
);

// 9.3 Inmutabilidad Radical y Trazabilidad de Auditoría (Art. III y V.1)
$auditRepoInterface = (string)file_get_contents($baseDir . '/src/Core/Domain/Repository/AuditLogRepositoryInterface.php');
$auditRepoPdo = (string)file_get_contents($baseDir . '/src/Infrastructure/Repository/PdoAuditLogRepository.php');

$auditModificationsDetected = [];
foreach ($prodPhpFiles as $filePath) {
    $content = strtoupper((string)file_get_contents($filePath));
    if (str_contains($content, 'UPDATE AUDIT_LOG') || str_contains($content, 'DELETE FROM AUDIT_LOG')) {
        $auditModificationsDetected[] = str_replace($baseDir, '', $filePath);
    }
}

$assert(
    "9.3 Artículo III: Tabla audit_log estrictamente append-only (cero UPDATE/DELETE en todo el código)",
    empty($auditModificationsDetected) &&
    !str_contains(strtolower($auditRepoInterface), 'function delete') &&
    !str_contains(strtolower($auditRepoInterface), 'function update') &&
    !str_contains(strtolower($auditRepoPdo), 'function delete') &&
    !str_contains(strtolower($auditRepoPdo), 'function update'),
    "Mutaciones de audit_log detectadas en: " . implode(', ', $auditModificationsDetected)
);

// 9.4 Zero Trust y RBAC Estricto en Métricas (Art. V.4)
$techMetricsCtrlContent = (string)file_get_contents($baseDir . '/src/Presentation/Controller/TechnicianMetricsController.php');

$assert(
    "9.4 Control de Acceso RBAC y neutralización de suplantación en rutas de métricas",
    str_contains($routerContent, "/api/coordinator/metrics/summary") &&
    str_contains($routerContent, "/api/coordinator/metrics/breakdown") &&
    str_contains($routerContent, "/api/coordinator/metrics/export") &&
    str_contains($routerContent, "/api/coordinator/audit-log") &&
    str_contains($routerContent, "/api/technician/my-metrics") &&
    str_contains($techMetricsCtrlContent, "getAttribute('user_id')") &&
    !str_contains($techMetricsCtrlContent, "\$_GET['technician_id']")
);

// 9.5 Cero Bloatware en Informes Ejecutivos (Art. IV)
$printCssFile = $baseDir . '/public/assets/css/metrics-print.css';
$printCssContent = file_exists($printCssFile) ? (string)file_get_contents($printCssFile) : '';

$assert(
    "9.5 Informe Ejecutivo PDF nativo vía CSS @media print sin librerías externas pesadas",
    file_exists($printCssFile) &&
    str_contains($printCssContent, "@media print") &&
    str_contains($printCssContent, "page-break-inside: avoid")
);

// 9.6 Dualismo Lingüístico en Frontend de Métricas y Auditoría
$coordMetricsView = (string)file_get_contents($baseDir . '/public/assets/js/views/CoordinatorMetricsView.js');
$techMetricsView = (string)file_get_contents($baseDir . '/public/assets/js/views/TechnicianMetricsView.js');
$modalView = (string)file_get_contents($baseDir . '/public/assets/js/components/ExecutiveReportModal.js');

$assert(
    "9.6 Dualismo Lingüístico: Vistas de métricas con código en inglés e interfaz en español",
    str_contains($coordMetricsView, "export const CoordinatorMetricsView") &&
    str_contains($coordMetricsView, "loadMetrics") &&
    str_contains($coordMetricsView, "Cuadro de Mandos (KPIs)") &&
    str_contains($techMetricsView, "export const TechnicianMetricsView") &&
    str_contains($techMetricsView, "loadMyMetrics") &&
    str_contains($modalView, "export const ExecutiveReportModal") &&
    str_contains($modalView, "Informe Ejecutivo de Rendimiento")
);

// 9.7 La exportación de auditoría NO recorta en silencio (Art. III, Art. V.1)
// El tope de 100 filas vivía en `PdoAuditLogRepository::findEvents()`, un valor
// pensado para el listado paginado, y se colaba en la exportación: el endpoint
// anunciaba 10.000 registros y entregaba 99 sin decir nada. El recorte sigue
// existiendo, pero donde corresponde (el listado, en el controlador) y la
// exportación DECLARA en su cabecera lo que ha dejado fuera.
$coordMetricsCtrl = (string)file_get_contents($baseDir . '/src/Presentation/Controller/CoordinatorMetricsController.php');

$assert(
    "9.7 Artículo III: la exportación de auditoría declara su recorte en lugar de callárselo",
    str_contains($coordMetricsCtrl, 'AUDIT_PAGE_MAX = 100')
    && str_contains($coordMetricsCtrl, 'EXPORTACION PARCIAL')
    && str_contains($coordMetricsCtrl, 'countEvents($filters)')
    && !str_contains($auditRepoPdo, 'min(100, $limit)'),
    "El tope de paginación debe vivir en el controlador y el repositorio no debe recortar por su cuenta"
);

// 9.8 Un 500 no devuelve el detalle interno de la excepción (Art. V.4)
// Un `PDOException` incluye la consulta SQL que falló, y el `details` del Router
// añadía clase, fichero y línea sin condición alguna: eso es un mapa de la base
// de datos y de la instalación servido por HTTP a un cliente sin autenticar. El
// rastro se queda en `error_log`, que es donde se investiga.
//
// El detector no intenta emparejar el `catch`: se ancla en el propio literal
// `'INTERNAL_SERVER_ERROR'` y lee lo que la respuesta arrastra a partir de ahí.
// Un `catch` de dominio puede devolver su mensaje sin problema (es un 4xx que
// explica un rechazo); lo que no puede es hacerlo DESPUÉS de un 500.
$internalErrorLeaks = [];
foreach ($prodPhpFiles as $filePath) {
    $content = (string)file_get_contents($filePath);
    $offset = 0;
    while (($pos = strpos($content, "'INTERNAL_SERVER_ERROR'", $offset)) !== false) {
        $carried = substr($content, $pos, 250);
        if (
            str_contains($carried, 'getMessage()')
            || str_contains($carried, 'get_class(')
            || str_contains($carried, 'getFile()')
            || str_contains($carried, 'getTraceAsString()')
        ) {
            $internalErrorLeaks[] = str_replace($baseDir, '', $filePath) . ' @' . $pos;
        }
        $offset = $pos + 1;
    }
}

$assert(
    "9.8 Artículo V.4: ningún handler 500 filtra el mensaje, la clase o el origen de la excepción",
    empty($internalErrorLeaks),
    'Fugas en: ' . implode(', ', array_slice(array_unique($internalErrorLeaks), 0, 5))
);

// ─────────────────────────────────────────────────────────────────────────
// 10. MÓDULO ADMINISTRACIÓN INTEGRAL (CRUD): AUDITORÍA CONSTITUCIONAL (T-ADM-18)
// ─────────────────────────────────────────────────────────────────────────
echo "\n{$colorBold}--- 10. Módulo Administración Integral (CRUD): Auditoría Constitucional (T-ADM-18) ---{$colorReset}\n";

// 10.1 Soft Delete en repositorios maestros
$locRepo = (string)file_get_contents($baseDir . '/src/Infrastructure/Repository/PdoLocationRepository.php');
$macRepo = (string)file_get_contents($baseDir . '/src/Infrastructure/Repository/PdoMachineRepository.php');
$usrRepo = (string)file_get_contents($baseDir . '/src/Infrastructure/Repository/PdoUserRepository.php');

$assert(
    "10.1 Soft Delete y Cero Borrado Físico en Sedes, Máquinas y Personal (deleted_at e is_active)",
    (str_contains($locRepo, "is_active` = 0") || str_contains($locRepo, "is_active = 0")) &&
    str_contains($locRepo, "deleted_at") &&
    (str_contains($macRepo, "is_active` = 0") || str_contains($macRepo, "is_active = 0")) &&
    str_contains($macRepo, "deleted_at") &&
    (str_contains($usrRepo, "is_active` = 0") || str_contains($usrRepo, "is_active = 0")) &&
    str_contains($usrRepo, "deleted_at")
);

// 10.2 Inmutabilidad de identificadores y roles
$assert(
    "10.2 Inmutabilidad de códigos y roles (site_code, machine code, user role protegidos)",
    !str_contains($locRepo, "site_code = :site_code WHERE id = :id") &&
    !str_contains($usrRepo, "role = :role WHERE id = :id")
);

// 10.3 Registro de auditoría sincrónico
$locServ = (string)file_get_contents($baseDir . '/src/Application/Service/AdminLocationService.php');
$macServ = (string)file_get_contents($baseDir . '/src/Application/Service/AdminMachineService.php');
$usrServ = (string)file_get_contents($baseDir . '/src/Application/Service/AdminUserService.php');

$assert(
    "10.3 Eventos sincrónicos append-only en audit_log para LOCATION, MACHINE y USER",
    str_contains($locServ, "LOCATION_CREATED") && str_contains($locServ, "LOCATION_DEACTIVATED") &&
    str_contains($macServ, "MACHINE_CREATED") && str_contains($macServ, "MACHINE_TRANSFERRED") &&
    str_contains($usrServ, "USER_CREATED") && str_contains($usrServ, "USER_PASSWORD_RESET")
);

// 10.4 Rutas protegidas por RBAC
$routerCode = (string)file_get_contents($baseDir . '/src/Presentation/Routing/AppRouter.php');
$assert(
    "10.4 Protección RBAC estricta (COORDINATOR) en todas las rutas /api/coordinator/{locations,machines,users}",
    str_contains($routerCode, "/api/coordinator/locations") &&
    str_contains($routerCode, "/api/coordinator/machines") &&
    str_contains($routerCode, "/api/coordinator/users") &&
    str_contains($routerCode, "UserRole::COORDINATOR") &&
    str_contains($routerCode, "CoordinatorAdminController")
);

// 10.5 Dualismo Lingüístico en Frontend de Administración y Aviso QR
$adminLocTab = (string)file_get_contents($baseDir . '/public/assets/js/components/AdminLocationsTab.js');
$adminMacTab = (string)file_get_contents($baseDir . '/public/assets/js/components/AdminMachinesTab.js');
$adminUsrTab = (string)file_get_contents($baseDir . '/public/assets/js/components/AdminUsersTab.js');
$qrNotice    = (string)file_get_contents($baseDir . '/public/assets/js/components/QrInactiveMachineNotice.js');

$assert(
    "10.5 Dualismo Lingüístico: Componentes administrativos con código en inglés e interfaz en español",
    str_contains($adminLocTab, "export const AdminLocationsTab") &&
    str_contains($adminLocTab, "Catálogo de Sedes") &&
    str_contains($adminMacTab, "export const AdminMachinesTab") &&
    str_contains($adminMacTab, "Parque de Máquinas") &&
    str_contains($adminUsrTab, "export const AdminUsersTab") &&
    str_contains($adminUsrTab, "Personal Interno") &&
    str_contains($qrNotice, "export const QrInactiveMachineNotice") &&
    str_contains($qrNotice, "Máquina Fuera de Servicio")
);

// ─────────────────────────────────────────────────────────────────────────
// 11. MÓDULO MANTENIMIENTO PREVENTIVO Y SEGURIDAD ALIMENTARIA (T-PREV-25)
// ─────────────────────────────────────────────────────────────────────────
echo "\n{$colorBold}--- 11. Módulo Mantenimiento Preventivo: Auditoría Constitucional (T-PREV-25) ---{$colorReset}\n";

// 11.1 Artículo II: Blindaje de periodicidad en alimentos perecederos (Tope 15 días)
$prevSettingsService = (string)file_get_contents($baseDir . '/src/Application/Service/PreventiveSettingsService.php');
$assert(
    "11.1 Artículo II: PreventiveSettingsService impone límite innegociable de 15 días en perecederos",
    str_contains($prevSettingsService, "15") &&
    str_contains($prevSettingsService, "PerishableFrequencyLimitException") &&
    str_contains($prevSettingsService, "PERISHABLE_FOOD")
);

// 11.2 Artículo II: Evaluación estricta de temperatura y activación de cuarentena ante rotura de frío (> 4.0 °C)
$prevEvalService = (string)file_get_contents($baseDir . '/src/Application/Service/PreventiveChecklistEvaluationService.php');
$assert(
    "11.2 Artículo II: PreventiveChecklistEvaluationService dictamina NO_CONFORME y CUARENTENA ante temperatura > 4.0 °C",
    str_contains($prevEvalService, "4.0") &&
    str_contains($prevEvalService, "QUARANTINE") &&
    str_contains($prevEvalService, "NO_CONFORME")
);

// 11.3 Artículo III: Inviolabilidad de datos y soft-delete en órdenes preventivas
$prevOrderRepo = (string)file_get_contents($baseDir . '/src/Infrastructure/Repository/PdoPreventiveOrderRepository.php');
$assert(
    "11.3 Artículo III: PdoPreventiveOrderRepository aplica cancelación lógica ('CANCELLED') sin sentencias DELETE FROM",
    str_contains($prevOrderRepo, "CANCELLED") &&
    !preg_match('/\bDELETE\s+FROM\s+preventive_orders\b/i', $prevOrderRepo)
);

// 11.4 Artículo V.2: Regla de ticket único y coexistencia sin duplicados
$coexistenceService = (string)file_get_contents($baseDir . '/src/Application/Service/PreventiveCoexistenceBridgeService.php');
$assert(
    "11.4 Artículo V.2: PreventiveCoexistenceBridgeService añade nota a bitácora y eleva urgencia a CRITICAL sin duplicar ticket",
    str_contains($coexistenceService, "APPENDED_TO_EXISTING_INCIDENT") &&
    str_contains($coexistenceService, "findActiveByMachineId") &&
    str_contains($coexistenceService, "addComment")
);

// 11.5 Artículo V.4: Privacidad innegociable del técnico en certificados oficiales (operator_code)
$sanCertService = (string)file_get_contents($baseDir . '/src/Application/Service/SanitaryCertificateService.php');
$siteSanCtrl = (string)file_get_contents($baseDir . '/src/Presentation/Controller/SiteSanitaryController.php');
$sanCertModal = (string)file_get_contents($baseDir . '/public/assets/js/components/SanitaryCertificateModal.js');
$assert(
    "11.5 Artículo V.4: Certificados oficiales identifican al inspector mediante operator_code sin exhibir DNI o teléfono",
    str_contains($sanCertService, "operator_code") &&
    str_contains($sanCertModal, "inspectorOperatorCode") &&
    str_contains($sanCertModal, "operator_code") &&
    str_contains($siteSanCtrl, "operator_code")
);

// 11.6 RNF-06: Rango físico estricto de temperatura [-5.0 °C, +25.0 °C] con 1 decimal
$assert(
    "11.6 RNF-06: Validación térmica rigurosa [-5.0 °C, 25.0 °C] en backend",
    str_contains($prevEvalService, "-5.0") &&
    str_contains($prevEvalService, "25.0")
);

// 11.7 Dualismo Lingüístico en componentes preventivos
$coordPrevDash = (string)file_get_contents($baseDir . '/public/assets/js/components/CoordinatorPreventiveDashboard.js');
$techChecklistModal = (string)file_get_contents($baseDir . '/public/assets/js/components/TechnicianChecklistModal.js');
$siteSanTab = (string)file_get_contents($baseDir . '/public/assets/js/components/SiteSanitaryStatusTab.js');
$qrQuarantineModal = (string)file_get_contents($baseDir . '/public/assets/js/components/QrSanitaryQuarantineModal.js');

$assert(
    "11.7 Dualismo Lingüístico: Componentes preventivos con código en inglés e interfaz/avisos en español",
    str_contains($coordPrevDash, "export const CoordinatorPreventiveDashboard") &&
    str_contains($coordPrevDash, "Mantenimiento Preventivo") &&
    str_contains($techChecklistModal, "export const TechnicianChecklistModal") &&
    str_contains($techChecklistModal, "Checklist Sanitario") &&
    str_contains($siteSanTab, "export const SiteSanitaryStatusTab") &&
    str_contains($siteSanTab, "Control Higiénico-Sanitario") &&
    str_contains($qrQuarantineModal, "export const QrSanitaryQuarantineModal") &&
    str_contains($qrQuarantineModal, "ALERTA SANITARIA · ARTÍCULO II")
);

// ─────────────────────────────────────────────────────────────────────────
// RESUMEN FINAL DE LA AUDITORÍA CONSTITUCIONAL
// ─────────────────────────────────────────────────────────────────────────
echo "\n{$colorBold}======================================================================{$colorReset}\n";
echo " Total Controles Constitucionales Evaluados : {$assertions}\n";
echo " Controles Cumplidos Satisfactoriamente     : " . ($assertions - $failures) . "\n";
echo " Infracciones Constitucionales Detectadas  : {$failures}\n";
echo "{$colorBold}======================================================================{$colorReset}\n";

if ($failures === 0) {
    echo "{$colorBold}{$colorGreen} RESULTADO: AUDITORÍA CONSTITUCIONAL APROBADA AL 100%.{$colorReset}\n";
    echo "{$colorBold}{$colorGreen} CONDICIONES T-ADM-18 Y T-PREV-25 CUMPLIDAS CON ÉXITO. EL SISTEMA VENDGUARD QUEDA CERTIFICADO.{$colorReset}\n";
    echo "{$colorBold}======================================================================{$colorReset}\n";
    exit(0);
} else {
    echo "{$colorBold}{$colorRed} RESULTADO: INFRACCIONES DETECTADAS EN LA AUDITORÍA.{$colorReset}\n";
    echo "{$colorBold}======================================================================{$colorReset}\n";
    exit(1);
}

