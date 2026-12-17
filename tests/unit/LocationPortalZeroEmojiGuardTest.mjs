/**
 * VendGuard - Guarda de cero emojis del Portal de Sede (LocationPortalZeroEmojiGuardTest.mjs)
 *
 * Módulo 46 · T-M46-07 (`RF-06.1`, `RF-06.2`, `D4`, `D5`, `C1`, `C4`, `QA-10`, `QA-14`).
 *
 * Regla congelada: los 12 archivos exclusivos del Portal de Sede no pueden
 * contener emojis ni glifos pictográficos en plantillas, atributos ni cadenas
 * ejecutables:
 *   - Prohibido: `\p{Extended_Pictographic}`, `★` (U+2605), `✕` (U+2715),
 *     `✓` (U+2713), `✗` (U+2717) y `✘` (U+2718).
 *   - Permitido: signos tipográficos estándar (`×`, `—`, `·`, `•`, `€`).
 *   - Los comentarios JS (`//`, `/* ... *\/`) se eliminan antes de escanear.
 *   - `PendingInfoPauseModal.js` queda excluido explícitamente por `QA-14`
 *     (pertenece a la Oleada 3 / M47).
 *   - Ningún archivo exclusivo puede consumir `.icon` ni `MACHINE_TYPE_ICONS`
 *     de `public/assets/js/utils/IncidentStatusPermissions.js`; el puente
 *     limpio es `.vgIcon` / `MACHINE_TYPE_VG_ICONS`.
 *
 * La guarda se prueba a sí misma con muestras sintéticas para no certificar un
 * escáner roto y verifica que `docs/design.md` mantenga el cierre documental de
 * M46, `QA-11` y `CEILING <= 531`.
 *
 * Dogma Vanilla: Node.js native ESM, zero external dependencies, zero network.
 */

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const SITE_PORTAL_EXCLUSIVE_FILES = Object.freeze([
  'public/assets/js/views/LocationPortalView.js',
  'public/assets/js/components/MachineCard.js',
  'public/assets/js/components/SiteSanitaryStatusTab.js',
  'public/assets/js/components/SanitaryCertificateModal.js',
  'public/assets/js/components/SiteGlobalCertificateModal.js',
  'public/assets/js/components/IncidentReportModal.js',
  'public/assets/js/components/ImagePreview.js',
  'public/assets/js/components/ReopenTicketModal.js',
  'public/assets/js/components/LocationRefundsTab.js',
  'public/assets/js/components/LocationServiceHistoryTab.js',
  'public/assets/js/components/SiteMonthlySlaReportModal.js',
  'public/assets/js/components/SatisfactionSurveyModal.js'
]);

const EXPLICITLY_EXCLUDED_FILES = Object.freeze([
  'public/assets/js/components/PendingInfoPauseModal.js'
]);

const SCOPE_FILES = SITE_PORTAL_EXCLUSIVE_FILES;
const INCIDENT_STATUS_PERMISSIONS_PATH = 'public/assets/js/utils/IncidentStatusPermissions.js';
const DESIGN_DOCUMENT_PATH = 'docs/design.md';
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
 * el número de línea. Un `//` dentro de comillas o plantilla no es comentario.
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
 * Detecta el consumo de los símbolos heredados de IncidentStatusPermissions.js.
 * `.icon` solo se vigila en archivos que importan ese módulo; el identificador
 * `MACHINE_TYPE_ICONS` se prohíbe en cualquier archivo del alcance.
 *
 * @param {Array<{file:string, source:string}>} entries
 * @returns {Array<{file:string, lines:Array<{line:number, kind:string}>}>}
 */
function findLegacyPermissionConsumers(entries) {
  const offenders = [];
  const importPattern = /from\s+['"][^'"]*IncidentStatusPermissions\.js['"]/;
  for (const entry of entries) {
    const importsPermissions = importPattern.test(entry.source);
    const scanSource = stripJsComments(entry.source);
    const lines = [];
    scanSource.split(/\r?\n/).forEach((line, index) => {
      if (/\bMACHINE_TYPE_ICONS\b/.test(line)) {
        lines.push({ line: index + 1, kind: 'MACHINE_TYPE_ICONS' });
      }
      if (importsPermissions && /\.icon\b/.test(line)) {
        lines.push({ line: index + 1, kind: '.icon' });
      }
    });
    if (lines.length > 0) {
      offenders.push({ file: entry.file, lines });
    }
  }
  return offenders;
}

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - Guarda cero emojis Portal de Sede (T-M46-07)');
console.log('======================================================================\n');

// ─── 1. Cobertura real de los 12 archivos exclusivos ─────────────────────────
console.log('--- 1. Cobertura del Portal de Sede y contrato cero emojis ---\n');

assert(
  '1.1 El alcance congela los 12 archivos exclusivos y excluye PendingInfoPauseModal.js (QA-14)',
  SCOPE_FILES.length === 12
    && new Set(SCOPE_FILES).size === 12
    && EXPLICITLY_EXCLUDED_FILES.length === 1
    && EXPLICITLY_EXCLUDED_FILES[0].endsWith('/PendingInfoPauseModal.js')
    && !SCOPE_FILES.includes(EXPLICITLY_EXCLUDED_FILES[0]),
  `archivos=${SCOPE_FILES.length}, unicos=${new Set(SCOPE_FILES).size}, excluidos=${EXPLICITLY_EXCLUDED_FILES.length}`
);

const missingFiles = SCOPE_FILES.filter((relative) => !existsSync(join(PROJECT_ROOT, relative)));
assert(
  '1.2 Todos los archivos del alcance y el archivo excluido existen en disco',
  missingFiles.length === 0
    && existsSync(join(PROJECT_ROOT, EXPLICITLY_EXCLUDED_FILES[0])),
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
  '1.3 Ningún archivo exclusivo contiene emojis ni glifos prohibidos fuera de comentarios JS',
  forbiddenByFile.length === 0,
  forbiddenByFile
    .slice(0, 8)
    .map((entry) => `${entry.file}: ${entry.findings.slice(0, 3).map((finding) => `${finding.line}[${finding.glyphs}]`).join(', ')}`)
    .join(' · ')
);

const legacyConsumers = findLegacyPermissionConsumers(entries);
assert(
  '1.4 Ningún archivo exclusivo consume `.icon` ni `MACHINE_TYPE_ICONS` de IncidentStatusPermissions.js',
  legacyConsumers.length === 0,
  legacyConsumers
    .map((entry) => `${entry.file}:${entry.lines.map((hit) => `${hit.line}[${hit.kind}]`).join(',')}`)
    .join(' · ')
);

// ─── 2. Sincronización documental del cierre M46 ─────────────────────────────
console.log('\n--- 2. Sincronización de docs/design.md (Oleada 2 · M46) ---\n');

const designDocument = readFileSync(join(PROJECT_ROOT, DESIGN_DOCUMENT_PATH), 'utf8');
const wavesStart = designDocument.indexOf('## Ámbito por oleadas');
const wavesSection = wavesStart >= 0 ? designDocument.slice(wavesStart) : '';

assert(
  '2.1 docs/design.md conserva la sección «Ámbito por oleadas»',
  wavesStart >= 0 && wavesSection.includes('Oleada 1')
);

assert(
  '2.2 La sección documenta el cierre de M46, QA-11 y CEILING <= 531',
  wavesSection.includes('M46')
    && wavesSection.includes('QA-11')
    && wavesSection.includes('CEILING <= 531')
    && wavesSection.includes('LocationPortalZeroEmojiGuardTest.mjs')
    && wavesSection.includes('PendingInfoPauseModal.js')
);

// ─── 3. Auto-prueba de la guarda ─────────────────────────────────────────────
console.log('\n--- 3. La guarda se prueba a sí misma (muestras sintéticas) ---\n');

const pictographic = findForbiddenGlyphs("const template = '<button>🏢 Gestionar</button>';");
assert(
  '3.1 Detecta un emoji Extended_Pictographic en una plantilla',
  pictographic.length === 1 && pictographic[0].line === 1 && pictographic[0].glyphs.includes('🏢'),
  JSON.stringify(pictographic)
);

const specialGlyphs = ['★', '✕', '✓', '✗', '✘'];
const specialResults = specialGlyphs.map((glyph) => ({
  glyph,
  findings: findForbiddenGlyphs(`const label = '${glyph} Acción';`)
}));
assert(
  '3.2 Detecta los cinco símbolos prohibidos ★ ✕ ✓ ✗ ✘',
  specialResults.every((result) => result.findings.length === 1 && result.findings[0].glyphs === result.glyph),
  specialResults.map((result) => `${result.glyph}:${result.findings.length}`).join(' ')
);

const allowedTypography = findForbiddenGlyphs(
  "const close = '<button class=\"vg-btn vg-btn-close\">×</button>';\n"
  + "const text = 'A — B · C • D 12 €';"
);
assert(
  '3.3 Acepta × en .vg-btn-close y signos tipográficos estándar — · • €',
  allowedTypography.length === 0,
  JSON.stringify(allowedTypography)
);

const comments = findForbiddenGlyphs(
  "// identidad recomendación ↔ primer puesto 🚚\n"
  + "/* nota histórica ★ ✕ ✓ ✗ ✘ */\n"
  + "const ok = 'texto limpio';"
);
assert(
  '3.4 Ignora comentarios JS con ↔ y glifos, sin afectar a las cadenas ejecutables',
  comments.length === 0,
  JSON.stringify(comments)
);

const urlString = findForbiddenGlyphs(
  "const safeUrl = 'https://example.com/panel';\n"
  + "const badText = 'https://example.com/🚚';"
);
assert(
  '3.5 No confunde `//` de una URL dentro de una cadena con un comentario JS',
  urlString.length === 1 && urlString[0].line === 2,
  JSON.stringify(urlString)
);

const attributeGlyph = findForbiddenGlyphs(
  "<button aria-label=\"Cerrar ★\" class=\"vg-btn\">Cerrar</button>"
);
assert(
  '3.6 Detecta glifos prohibidos en atributos HTML de la plantilla',
  attributeGlyph.length === 1 && attributeGlyph[0].glyphs === '★',
  JSON.stringify(attributeGlyph)
);

const legacyIconConsumers = findLegacyPermissionConsumers([
  {
    file: 'simulated-legacy-icon.js',
    source: "import { INCIDENT_CATEGORIES } from '../utils/IncidentStatusPermissions.js';\n"
      + 'const category = INCIDENT_CATEGORIES.OTHER;\n'
      + 'const glyph = category.icon;'
  }
]);
const cleanVgIconConsumers = findLegacyPermissionConsumers([
  {
    file: 'simulated-vg-icon.js',
    source: "import { INCIDENT_CATEGORIES } from '../utils/IncidentStatusPermissions.js';\n"
      + '// category.icon es legado y no debe contar dentro de un comentario\n'
      + 'const glyph = INCIDENT_CATEGORIES.OTHER.vgIcon;\n'
      + "const className = 'vg-icon';"
  }
]);
assert(
  '3.7 Detecta `.icon` en un consumidor de IncidentStatusPermissions.js y acepta `.vgIcon`',
  legacyIconConsumers.length === 1
    && legacyIconConsumers[0].lines.length === 1
    && legacyIconConsumers[0].lines[0].line === 3
    && legacyIconConsumers[0].lines[0].kind === '.icon'
    && cleanVgIconConsumers.length === 0,
  `legacy=${JSON.stringify(legacyIconConsumers)} clean=${JSON.stringify(cleanVgIconConsumers)}`
);

const legacyMachineListConsumers = findLegacyPermissionConsumers([
  {
    file: 'simulated-legacy-list.js',
    source: 'const glyph = MACHINE_TYPE_ICONS.HOT_DRINKS;'
  }
]);
const cleanVgMachineListConsumers = findLegacyPermissionConsumers([
  {
    file: 'simulated-vg-list.js',
    source: 'const glyph = MACHINE_TYPE_VG_ICONS.HOT_DRINKS;'
  }
]);
assert(
  '3.8 Detecta MACHINE_TYPE_ICONS y acepta MACHINE_TYPE_VG_ICONS',
  legacyMachineListConsumers.length === 1
    && legacyMachineListConsumers[0].lines[0].kind === 'MACHINE_TYPE_ICONS'
    && cleanVgMachineListConsumers.length === 0,
  `legacy=${JSON.stringify(legacyMachineListConsumers)} clean=${JSON.stringify(cleanVgMachineListConsumers)}`
);

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);
console.log(` Archivos exclusivos auditados: ${SCOPE_FILES.length} | Con glifos prohibidos: ${forbiddenByFile.length}`);

if (failures === 0) {
  console.log(' RESULTADO: 100% EN VERDE. CERO EMOJIS EN LOS 12 ARCHIVOS EXCLUSIVOS DEL PORTAL DE SEDE.');
  console.log('======================================================================');
  process.exit(0);
}

console.log(' RESULTADO: FALLOS EN LA GUARDA CERO EMOJIS DEL PORTAL DE SEDE.');
console.log('======================================================================');
process.exit(1);
