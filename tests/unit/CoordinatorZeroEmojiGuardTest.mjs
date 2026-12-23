/**
 * VendGuard - Guarda de cero emojis del canal Coordinación (CoordinatorZeroEmojiGuardTest.mjs)
 *
 * Módulo 45 · T-M45-08 (`RF-02.2`, `RF-04.2`, `RF-06.1`, `RF-06.2`, `Q4`, `Q5`, `QA-8`).
 *
 * Regla congelada: los 49 archivos de componentes/vistas del canal Coordinación
 * (42 exclusivos + 7 compartidos) y `utils/SuggestionFormat.js` no pueden contener
 * emojis ni glifos pictográficos en plantillas ni cadenas ejecutables:
 *   - Prohibido: `\p{Extended_Pictographic}`, `★` (U+2605), `✕` (U+2715),
 *     `✓` (U+2713), `✗` (U+2717) y `✘` (U+2718).
 *   - Permitido: signos tipográficos estándar (`×` en `.vg-btn-close`, `—`, `·`,
 *     `•`, `€`).
 *   - Los comentarios JS (`//`, `/* ... *\/`) se eliminan antes de escanear para no
 *     flagrar flechas documentales como `↔`.
 *   - Los importadores de `PreventiveLabels.js` en Coordinación no pueden consumir
 *     `.icon`: deben usar `.vgIcon` (puente Q5 para Sede/Técnico).
 *
 * La guarda se prueba a sí misma con muestras sintéticas para no certificar un
 * escáner roto.
 *
 * Dogma Vanilla: Node.js native ESM, zero external dependencies, zero network.
 */

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const COORDINATOR_EXCLUSIVE_FILES = [
  'public/assets/js/components/AdminLocationsTab.js',
  'public/assets/js/components/AdminMachinesTab.js',
  'public/assets/js/components/AdminUsersTab.js',
  'public/assets/js/components/AssignSuggestionPanel.js',
  'public/assets/js/components/AuditLogViewer.js',
  'public/assets/js/components/BatchRecallReportModal.js',
  'public/assets/js/components/CoordinatorAbsencesTab.js',
  'public/assets/js/components/CoordinatorBatchRecallSubTab.js',
  'public/assets/js/components/CoordinatorDexAuditsSubTab.js',
  'public/assets/js/components/CoordinatorFleetTab.js',
  'public/assets/js/components/CoordinatorIncidentDetailModal.js',
  'public/assets/js/components/CoordinatorNotificationCenterModal.js',
  'public/assets/js/components/CoordinatorPlanogramTab.js',
  'public/assets/js/components/CoordinatorPreventiveDashboard.js',
  'public/assets/js/components/CoordinatorPreventiveOrderDetailModal.js',
  'public/assets/js/components/CoordinatorPreventiveOrdersTab.js',
  'public/assets/js/components/CoordinatorPreventiveSettingsModal.js',
  'public/assets/js/components/CoordinatorProductLoadingTab.js',
  'public/assets/js/components/CoordinatorRefundsTab.js',
  'public/assets/js/components/CoordinatorRestockRoutePlannerSubTab.js',
  'public/assets/js/components/CoordinatorRestockingBiTab.js',
  'public/assets/js/components/CoordinatorRootCauseCatalogModal.js',
  'public/assets/js/components/CoordinatorRootCauseParetoTab.js',
  'public/assets/js/components/CoordinatorSanitarySpoilageTab.js',
  'public/assets/js/components/CoordinatorSanitarySweepPanel.js',
  'public/assets/js/components/CoordinatorSparePartsAnalyticsTab.js',
  'public/assets/js/components/CoordinatorSparePartsTab.js',
  'public/assets/js/components/CoordinatorTerritorialMapTab.js',
  'public/assets/js/components/CoordinatorTroubleshootingGuidesTab.js',
  'public/assets/js/components/CoordinatorUnitEconomicsBiTab.js',
  'public/assets/js/components/CoordinatorUsageWearSubTab.js',
  'public/assets/js/components/CoordinatorVanStockTab.js',
  'public/assets/js/components/CoordinatorWorkHoursTab.js',
  'public/assets/js/components/CoordinatorWorkshopTrayTab.js',
  'public/assets/js/components/ExecutiveReportModal.js',
  'public/assets/js/components/MetricBreakdownTable.js',
  'public/assets/js/components/MetricCards.js',
  'public/assets/js/components/OperationalZoneManagementTab.js',
  'public/assets/js/components/QrLabelModal.js',
  'public/assets/js/components/VgIcon.js',
  'public/assets/js/views/CoordinatorDashboardView.js',
  'public/assets/js/views/CoordinatorMetricsView.js'
];

const SHARED_COMPONENT_FILES = [
  'public/assets/js/components/IncidentCommentThreadModal.js',
  'public/assets/js/components/ModalDialog.js',
  'public/assets/js/views/QrBatchPrintView.js',
  'public/assets/js/components/SanitarySpoilageLiftModal.js',
  'public/assets/js/components/SanitarySpoilageOfficialActModal.js',
  'public/assets/js/components/ServiceSheetModal.js',
  'public/assets/js/components/TroubleshootingGuideAccordion.js'
];

const SCOPE_FILES = Object.freeze([
  ...COORDINATOR_EXCLUSIVE_FILES,
  ...SHARED_COMPONENT_FILES,
  'public/assets/js/utils/SuggestionFormat.js'
]);

const PREVENTIVE_LABELS_PATH = 'public/assets/js/utils/PreventiveLabels.js';
const FORBIDDEN_PATTERN = /[\p{Extended_Pictographic}★✕✓✗✘]/gu;

let assertions = 0;
let failures = 0;

function assert(description, condition, details = '') {
  assertions++;
  if (condition) {
    console.log(`  [PASS] ${description}`);
  } else {
    console.error(`  [FAIL] ${description}`);
    if (details) {
      console.error(`         Motivo: ${details}`);
    }
    failures++;
  }
}

/**
 * Elimina comentarios JS (`//` y `/* ... *\/`) preservando cadenas, plantillas y
 * el número de línea. Un `//` dentro de `'...'`, `"..."` o `` `...` `` no es comentario.
 *
 * @param {string} source
 * @returns {string}
 */
function stripJsComments(source) {
  let output = '';
  let state = 'code';
  let index = 0;

  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];

    if (state === 'code') {
      if (char === '/' && next === '/') {
        state = 'line';
        output += '  ';
        index += 2;
        continue;
      }
      if (char === '/' && next === '*') {
        state = 'block';
        output += '  ';
        index += 2;
        continue;
      }
      if (char === "'") state = 'single';
      else if (char === '"') state = 'double';
      else if (char === '`') state = 'template';
      output += char;
      index++;
      continue;
    }

    if (state === 'single' || state === 'double') {
      output += char;
      if (char === '\\') {
        output += source[index + 1] ?? '';
        index += 2;
        continue;
      }
      if ((state === 'single' && char === "'") || (state === 'double' && char === '"')) {
        state = 'code';
      }
      index++;
      continue;
    }

    if (state === 'template') {
      output += char;
      if (char === '\\') {
        output += source[index + 1] ?? '';
        index += 2;
        continue;
      }
      if (char === '`') state = 'code';
      index++;
      continue;
    }

    if (state === 'line') {
      if (char === '\n') {
        state = 'code';
        output += '\n';
      } else {
        output += ' ';
      }
      index++;
      continue;
    }

    if (state === 'block') {
      if (char === '*' && next === '/') {
        state = 'code';
        output += '  ';
        index += 2;
        continue;
      }
      output += char === '\n' ? '\n' : ' ';
      index++;
    }
  }

  return output;
}

/**
 * @param {string} source
 * @returns {Array<{line:number, glyphs:string}>}
 */
function findForbiddenGlyphs(source) {
  const scanSource = stripJsComments(source);
  const findings = [];
  scanSource.split(/\r?\n/).forEach((line, index) => {
    const matches = line.match(FORBIDDEN_PATTERN);
    if (matches && matches.length > 0) {
      findings.push({ line: index + 1, glyphs: [...new Set(matches)].join('') });
    }
  });
  return findings;
}

/**
 * @param {Array<{file:string, source:string}>} entries
 * @returns {Array<{file:string, lines:number[]}>}
 */
function findLegacyIconConsumers(entries) {
  const offenders = [];
  const importPattern = /from\s+['"][^'"]*PreventiveLabels\.js['"]/;
  for (const entry of entries) {
    if (!importPattern.test(entry.source)) continue;
    const scanSource = stripJsComments(entry.source);
    const lines = [];
    scanSource.split(/\r?\n/).forEach((line, index) => {
      if (/\.icon\b/.test(line)) lines.push(index + 1);
    });
    if (lines.length > 0) {
      offenders.push({ file: entry.file, lines });
    }
  }
  return offenders;
}

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - Zero emojis en canal Coordinación (T-M45-08)');
console.log('======================================================================\n');

// ─── 1. Cobertura y contrato real ────────────────────────────────────────────
console.log('--- 1. Cobertura del canal Coordinación y contrato cero emojis ---\n');

assert(
  '1.1 El alcance declara los 49 archivos del canal (42 exclusivos + 7 compartidos) y SuggestionFormat.js',
  COORDINATOR_EXCLUSIVE_FILES.length === 42
    && SHARED_COMPONENT_FILES.length === 7
    && SCOPE_FILES.length === 50
    && new Set(SCOPE_FILES).size === 50,
  `exclusivos=${COORDINATOR_EXCLUSIVE_FILES.length}, compartidos=${SHARED_COMPONENT_FILES.length}, total=${SCOPE_FILES.length}`
);

const missingFiles = SCOPE_FILES.filter((relative) => !existsSync(join(PROJECT_ROOT, relative)));
assert(
  '1.2 Todos los archivos del alcance existen en disco',
  missingFiles.length === 0,
  missingFiles.join(' · ') || 'todos presentes'
);

const entries = SCOPE_FILES.map((file) => ({
  file,
  source: readFileSync(join(PROJECT_ROOT, file), 'utf8')
}));

const forbiddenByFile = entries
  .map((entry) => ({ file: entry.file, findings: findForbiddenGlyphs(entry.source) }))
  .filter((entry) => entry.findings.length > 0);

assert(
  '1.3 Ningún archivo del alcance contiene emojis o glifos prohibidos fuera de comentarios JS',
  forbiddenByFile.length === 0,
  forbiddenByFile
    .slice(0, 8)
    .map((entry) => `${entry.file}: ${entry.findings.slice(0, 3).map((f) => `${f.line}[${f.glyphs}]`).join(', ')}`)
    .join(' · ')
);

const legacyConsumers = findLegacyIconConsumers(entries);
assert(
  '1.4 Los importadores de PreventiveLabels.js en Coordinación no consumen `.icon` (solo `.vgIcon`)',
  legacyConsumers.length === 0,
  legacyConsumers.map((entry) => `${entry.file}:${entry.lines.join(',')}`).join(' · ')
);

const preventiveLabelsSource = readFileSync(join(PROJECT_ROOT, PREVENTIVE_LABELS_PATH), 'utf8');
assert(
  '1.5 PreventiveLabels.js conserva el puente `.vgIcon` para Coordinación y `.icon` para Sede/Técnico',
  /vgIcon\s*:/.test(preventiveLabelsSource) && /icon\s*:/.test(preventiveLabelsSource),
  'falta vgIcon o icon en PreventiveLabels.js'
);

const notificationSource = entries.find((entry) => entry.file.endsWith('/CoordinatorNotificationCenterModal.js')).source;
assert(
  '1.6 CoordinatorNotificationCenterModal.js migra statusMetaOf a vgIcon sin emojis en metadatos',
  /vgIcon\s*:/.test(stripJsComments(notificationSource)),
  'statusMetaOf no declara vgIcon'
);

const usageWearSource = entries.find((entry) => entry.file.endsWith('/CoordinatorUsageWearSubTab.js')).source;
const usageWearStripped = stripJsComments(usageWearSource);
assert(
  '1.7 CoordinatorUsageWearSubTab.js consume vgIcon y <VgIcon> y no lee `.icon`',
  /\.vgIcon\b/.test(usageWearStripped)
    && /<VgIcon\b/.test(usageWearStripped)
    && !/\.icon\b/.test(usageWearStripped),
  `vgIcon=${/\.vgIcon\b/.test(usageWearStripped)} VgIcon=${/<VgIcon\b/.test(usageWearStripped)} legacyIcon=${/\.icon\b/.test(usageWearStripped)}`
);

const metricsViewSource = entries.find((entry) => entry.file.endsWith('/CoordinatorMetricsView.js')).source;
const metricsViewStripped = stripJsComments(metricsViewSource);
assert(
  '1.8 CoordinatorMetricsView.js sustituye ★ por <VgIcon name="star" size="sm" />',
  metricsViewStripped.includes('<VgIcon name="star" size="sm" />') && !metricsViewStripped.includes('★'),
  'no usa VgIcon star o conserva ★'
);

const suggestionSource = entries.find((entry) => entry.file.endsWith('/SuggestionFormat.js')).source;
assert(
  '1.9 SuggestionFormat.js conserva suggestionBadgeLabel limpio sin emojis',
  /export\s+function\s+suggestionBadgeLabel\b/.test(suggestionSource)
    && findForbiddenGlyphs(suggestionSource).length === 0,
  'falta suggestionBadgeLabel o contiene glifos prohibidos'
);

// ─── 2. Auto-prueba de la guarda ─────────────────────────────────────────────
console.log('\n--- 2. La guarda se prueba a sí misma (muestras sintéticas) ---\n');

const pictographic = findForbiddenGlyphs("const template = '<button>🏢 Gestionar</button>';");
assert(
  '2.1 Detecta un emoji Extended_Pictographic en una plantilla',
  pictographic.length === 1 && pictographic[0].glyphs.includes('🏢'),
  JSON.stringify(pictographic)
);

const specialGlyphs = ['★', '✕', '✓', '✗', '✘'];
const specialResults = specialGlyphs.map((glyph) => ({
  glyph,
  findings: findForbiddenGlyphs(`const label = '${glyph} Acción';`)
}));
assert(
  '2.2 Detecta los cinco símbolos prohibidos ★ ✕ ✓ ✗ ✘',
  specialResults.every((result) => result.findings.length === 1 && result.findings[0].glyphs === result.glyph),
  specialResults.map((result) => `${result.glyph}:${result.findings.length}`).join(' ')
);

const allowedTypography = findForbiddenGlyphs(
  "const close = '<button class=\"vg-btn vg-btn-close\">×</button>';\n"
  + "const text = 'A — B · C • D 12 €';"
);
assert(
  '2.3 Acepta × en .vg-btn-close y signos tipográficos estándar — · • €',
  allowedTypography.length === 0,
  JSON.stringify(allowedTypography)
);

const comments = findForbiddenGlyphs(
  "// identidad recomendación ↔ primer puesto 🚚\n"
  + "/* nota histórica ★ ✕ ✓ ✗ ✘ */\n"
  + "const ok = 'texto limpio';"
);
assert(
  '2.4 Ignora comentarios JS con ↔ y glifos, sin afectar a las cadenas ejecutables',
  comments.length === 0,
  JSON.stringify(comments)
);

const urlString = findForbiddenGlyphs(
  "const safeUrl = 'https://example.com/panel';\n"
  + "const badText = 'https://example.com/🚚';"
);
assert(
  '2.5 No confunde `//` de una URL dentro de una cadena con un comentario JS',
  urlString.length === 1 && urlString[0].line === 2,
  JSON.stringify(urlString)
);

const simulatedConsumer = findLegacyIconConsumers([
  {
    file: 'simulated-consumer.js',
    source: "import { getOrderStatusBadge } from '../utils/PreventiveLabels.js';\n"
      + 'const badge = getOrderStatusBadge(status);\n'
      + 'const glyph = badge.icon;'
  }
]);
const simulatedVgConsumer = findLegacyIconConsumers([
  {
    file: 'simulated-vg-consumer.js',
    source: "import { getOrderStatusBadge } from '../utils/PreventiveLabels.js';\n"
      + 'const badge = getOrderStatusBadge(status);\n'
      + 'const glyph = badge.vgIcon;'
  }
]);
assert(
  '2.6 Detecta un consumidor simulado de PreventiveLabels.js que lee `.icon` y acepta `.vgIcon`',
  simulatedConsumer.length === 1
    && simulatedConsumer[0].lines[0] === 3
    && simulatedVgConsumer.length === 0,
  `legacy=${JSON.stringify(simulatedConsumer)} vg=${JSON.stringify(simulatedVgConsumer)}`
);

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);
console.log(` Archivos auditados: ${SCOPE_FILES.length} | Con glifos prohibidos: ${forbiddenByFile.length}`);

if (failures === 0) {
  console.log(' RESULTADO: 100% EN VERDE. CERO EMOJIS EN EL CANAL COORDINACIÓN.');
  console.log('======================================================================');
  process.exit(0);
}

console.log(' RESULTADO: FALLOS EN LA GUARDA CERO EMOJIS.');
console.log('======================================================================');
process.exit(1);
