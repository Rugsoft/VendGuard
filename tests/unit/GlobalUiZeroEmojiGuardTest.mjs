/**
 * VendGuard - Guarda global de cero emojis UI (GlobalUiZeroEmojiGuardTest.mjs)
 *
 * Módulo 50 · T-M50-06 (`RF-04.3`, `D4`, `D6`, `QA-8`, `CA-05`).
 *
 * Regla congelada: toda la capa UI compartida (`app.js`, `views/**`, `components/**`
 * excluyendo `vendor/` y `utils/OfflineStorage.js`) no puede contener emojis ni
 * glifos pictográficos en plantillas, atributos ni cadenas ejecutables:
 *   - Prohibido: `\p{Extended_Pictographic}`, `\u{1F300}`–`\u{1FAFF}`,
 *     `\u{2600}`–`\u{27BF}`, `★` (U+2605), `✕` (U+2715), `✓` (U+2713),
 *     `✗` (U+2717) y `✘` (U+2718).
 *   - Excluido: `©` (U+00A9) como símbolo legal de atribución y pie.
 *   - Permitido: signos tipográficos estándar (`×`, `—`, `·`, `•`, `€`).
 *   - Los comentarios JS de línea y de bloque se eliminan antes de escanear.
 *   - Las tablas heredadas `.icon` / `MACHINE_TYPE_ICONS` de `PreventiveLabels.js`
 *     e `IncidentStatusPermissions.js` (en `utils/`) quedan fuera del alcance
 *     (Non-Goal §4.2) y se conservan intactas.
 *
 * La guarda se prueba a sí misma con muestras sintéticas para no certificar un
 * escáner roto y verifica la sincronía documental del cierre de la Oleada 6 (M50)
 * en `docs/design.md`, `docs/roadmap_rediseno_estudio_calido.md` y
 * `specs/technical/auditoria_arquitectura_triage.md` §6.
 *
 * Dogma Vanilla: Node.js native ESM, zero external dependencies, zero network.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const ALWAYS_SCANNED_FILES = Object.freeze([
  'public/assets/js/app.js',
  'public/assets/js/utils/OfflineStorage.js'
]);

const SCANNED_DIRECTORIES = Object.freeze([
  'public/assets/js/views',
  'public/assets/js/components'
]);

const EXCLUDED_DIRECTORY = 'vendor';

const LEGACY_ICON_TABLE_FILES = Object.freeze([
  'public/assets/js/utils/PreventiveLabels.js',
  'public/assets/js/utils/IncidentStatusPermissions.js'
]);

const LEGACY_ICON_TABLE_NAMES = Object.freeze(
  LEGACY_ICON_TABLE_FILES.map((file) => file.split('/').pop())
);

const COVERAGE_CORE_FILES = Object.freeze([
  'public/assets/js/app.js',
  'public/assets/js/utils/OfflineStorage.js',
  'public/assets/js/components/ConnectionStateBanner.js',
  'public/assets/js/components/MachineCard.js',
  'public/assets/js/components/OperationalZoneManagementTab.js',
  'public/assets/js/views/CoordinatorDashboardView.js',
  'public/assets/js/views/LocationPortalView.js',
  'public/assets/js/views/TechnicianRouteView.js',
  'public/assets/js/views/QrReportView.js',
  'public/assets/js/views/PublicRefundTrackingView.js'
]);

const DESIGN_DOCUMENT_PATH = 'docs/design.md';
const ROADMAP_DOCUMENT_PATH = 'docs/roadmap_rediseno_estudio_calido.md';
const TRIAGE_DOCUMENT_PATH = 'specs/technical/auditoria_arquitectura_triage.md';

const FORBIDDEN_PATTERN = /(?!©)[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}★✕✓✗✘]/gu;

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
 * Recorre un directorio relativo y devuelve sus `.js` (excluyendo `vendor/` y las
 * tablas legadas de iconos que no entran en el alcance M50).
 *
 * @param {string} relativeDirectory
 * @returns {string[]}
 */
function collectJsFiles(relativeDirectory) {
  const absoluteDirectory = join(PROJECT_ROOT, relativeDirectory);
  const collected = [];

  for (const entry of readdirSync(absoluteDirectory, { withFileTypes: true })) {
    const relativePath = `${relativeDirectory}/${entry.name}`;

    if (entry.isDirectory()) {
      if (entry.name === EXCLUDED_DIRECTORY) {
        continue;
      }
      collected.push(...collectJsFiles(relativePath));
      continue;
    }

    if (
      entry.isFile()
      && entry.name.endsWith('.js')
      && !LEGACY_ICON_TABLE_NAMES.includes(entry.name)
    ) {
      collected.push(relativePath);
    }
  }

  return collected;
}

const SCOPE_FILES = Object.freeze([
  ...ALWAYS_SCANNED_FILES,
  ...SCANNED_DIRECTORIES.flatMap((directory) => collectJsFiles(directory))
].sort());

/**
 * Elimina comentarios JS (`//` y bloques) preservando cadenas, plantillas y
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

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - Guarda global cero emojis UI (T-M50-06)');
console.log('======================================================================\n');

// ─── 1. Cobertura global y contrato cero emojis/cero glifos ─────────────────
console.log('--- 1. Cobertura de la capa UI compartida y contrato cero emojis ---\n');

assert(
  '1.1 El alcance cubre app.js, OfflineStorage.js, views/** y components/** (sin vendor/), sin duplicados y con las vistas núcleo de M50',
  SCOPE_FILES.length > 0
    && SCOPE_FILES.every((file) => file.endsWith('.js'))
    && new Set(SCOPE_FILES).size === SCOPE_FILES.length
    && SCOPE_FILES.every((file) => !file.includes('/vendor/'))
    && COVERAGE_CORE_FILES.every((file) => SCOPE_FILES.includes(file)),
  `archivos=${SCOPE_FILES.length}, unicos=${new Set(SCOPE_FILES).size}, faltan=${COVERAGE_CORE_FILES.filter((file) => !SCOPE_FILES.includes(file)).join(', ')}`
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
  '1.3 Ningún archivo de la capa UI contiene emojis ni glifos prohibidos fuera de comentarios JS (© legal excluido)',
  forbiddenByFile.length === 0,
  forbiddenByFile
    .slice(0, 8)
    .map((entry) => `${entry.file}: ${entry.findings.slice(0, 3).map((finding) => `${finding.line}[${finding.glyphs}]`).join(', ')}`)
    .join(' · ')
);

const legacyTablesOutsideScope = LEGACY_ICON_TABLE_FILES.every((file) => {
  const absolute = join(PROJECT_ROOT, file);
  if (!existsSync(absolute)) {
    return false;
  }
  const source = readFileSync(absolute, 'utf8');
  return /\bv?icon\s*:/.test(source) && source.includes('icon:');
});

assert(
  '1.4 Las tablas heredadas PreventiveLabels.js e IncidentStatusPermissions.js quedan fuera del alcance y se conservan en utils/',
  legacyTablesOutsideScope
    && LEGACY_ICON_TABLE_FILES.every((file) => !SCOPE_FILES.includes(file))
    && LEGACY_ICON_TABLE_NAMES.every((name) => !SCOPE_FILES.some((scanned) => scanned.endsWith(`/${name}`))),
  `enAlcance=${SCOPE_FILES.filter((file) => LEGACY_ICON_TABLE_NAMES.some((name) => file.endsWith(name))).join(', ') || 'ninguno'}`
);

const reportSource = entries.find((entry) => entry.file.endsWith('/QrReportView.js'))?.source || '';
const trackingSource = entries.find((entry) => entry.file.endsWith('/PublicRefundTrackingView.js'))?.source || '';
const restockerMapSource = entries.find((entry) => entry.file.endsWith('/RestockerRouteMapModal.js'))?.source || '';

assert(
  '1.5 Las vistas con pie conservan el símbolo legal © y no es emoji UI',
  reportSource.includes('©') && trackingSource.includes('©') && restockerMapSource.includes('©')
);

// ─── 2. Auto-prueba de la guarda ─────────────────────────────────────────────
console.log('\n--- 2. La guarda se prueba a sí misma (muestras sintéticas) ---\n');

const pictographic = findForbiddenGlyphs("const template = '<button>🏢 Gestionar</button>';");
assert(
  '2.1 Detecta un emoji Extended_Pictographic en una plantilla',
  pictographic.length === 1 && pictographic[0].line === 1 && pictographic[0].glyphs.includes('🏢'),
  JSON.stringify(pictographic)
);

const sharedHistoricalEmojis = findForbiddenGlyphs(
  "const a = '⚠️ Red no disponible'; const b = '🔒 Copia en modo lectura';"
);
assert(
  '2.2 Detecta los emojis compartidos históricos ⚠ y 🔒 (ConnectionStateBanner / OfflineStorage)',
  sharedHistoricalEmojis.length === 1
    && sharedHistoricalEmojis[0].glyphs.includes('⚠')
    && sharedHistoricalEmojis[0].glyphs.includes('🔒'),
  JSON.stringify(sharedHistoricalEmojis)
);

const specialGlyphs = ['★', '✕', '✓', '✗', '✘'];
const specialResults = specialGlyphs.map((glyph) => ({
  glyph,
  findings: findForbiddenGlyphs(`const label = '${glyph} Acción';`)
}));
assert(
  '2.3 Detecta los cinco símbolos prohibidos ★ ✕ ✓ ✗ ✘',
  specialResults.every((result) => result.findings.length === 1 && result.findings[0].glyphs === result.glyph),
  specialResults.map((result) => `${result.glyph}:${result.findings.length}`).join(' ')
);

const allowedLegalCopyright = findForbiddenGlyphs(
  "const attribution = '© <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors';"
);
assert(
  '2.4 Acepta el símbolo legal © de atribución y pie',
  allowedLegalCopyright.length === 0,
  JSON.stringify(allowedLegalCopyright)
);

const allowedTypography = findForbiddenGlyphs(
  "const close = '<button class=\"vg-btn vg-btn-close\">×</button>';\n"
  + "const text = 'A — B · C • D 12 €';"
);
assert(
  '2.5 Acepta × y signos tipográficos estándar — · • €',
  allowedTypography.length === 0,
  JSON.stringify(allowedTypography)
);

const comments = findForbiddenGlyphs(
  "// identidad recomendación → primer puesto 🚚\n"
  + "/* nota histórica ★ ✕ ✓ ✗ ✘ ⚠ 🔒 */\n"
  + "const ok = 'texto limpio';"
);
assert(
  '2.6 Ignora comentarios JS con → y glifos, sin afectar a las cadenas ejecutables',
  comments.length === 0,
  JSON.stringify(comments)
);

const urlString = findForbiddenGlyphs(
  "const safeUrl = 'https://example.com/panel';\n"
  + "const badText = 'https://example.com/🚚';"
);
assert(
  '2.7 No confunde `//` de una URL dentro de una cadena con un comentario JS',
  urlString.length === 1 && urlString[0].line === 2,
  JSON.stringify(urlString)
);

const attributeGlyph = findForbiddenGlyphs(
  '<button aria-label="Cerrar ★" class="vg-btn">Cerrar</button>'
);
assert(
  '2.8 Detecta glifos prohibidos en atributos HTML de la plantilla',
  attributeGlyph.length === 1 && attributeGlyph[0].glyphs === '★',
  JSON.stringify(attributeGlyph)
);

const templateLiteralGlyph = findForbiddenGlyphs(
  'const view = `\n  <option>💳 Pago</option>\n`;'
);
assert(
  '2.9 Detecta un emoji dentro de una plantilla literal y conserva el número de línea',
  templateLiteralGlyph.length === 1
    && templateLiteralGlyph[0].line === 2
    && templateLiteralGlyph[0].glyphs.includes('💳'),
  JSON.stringify(templateLiteralGlyph)
);

// ─── 3. Sincronización documental del cierre M50 ────────────────────────────
console.log('\n--- 3. Sincronización documental del cierre Oleada 6 (M50) ---\n');

const designDocument = readFileSync(join(PROJECT_ROOT, DESIGN_DOCUMENT_PATH), 'utf8');
const wavesStart = designDocument.indexOf('## Ámbito por oleadas');
const wavesSection = wavesStart >= 0 ? designDocument.slice(wavesStart) : '';

assert(
  '3.1 docs/design.md conserva «Ámbito por oleadas» y documenta el cierre de la Oleada 6 (M50)',
  wavesStart >= 0
    && wavesSection.includes('Oleada 1')
    && wavesSection.includes('Oleada 6')
    && wavesSection.includes('M50')
    && wavesSection.includes('GlobalUiZeroEmojiGuardTest.mjs')
    && wavesSection.includes('CEILING = 1')
    && wavesSection.includes('DEFAULT_ZONE_COLOR')
    && wavesSection.includes('#3e5673')
    && wavesSection.includes('hex fuera de `:root`')
    && wavesSection.includes('vendguard-app-shell-v50')
    && wavesSection.includes('prefers-reduced-motion')
    && wavesSection.includes('@media print')
    && wavesSection.includes('aria-label')
    && wavesSection.includes('<h1>')
    && wavesSection.includes('<h3>')
);

assert(
  '3.2 La sección conserva los hitos previos de la Oleada 5 (M49) y su guarda',
  wavesSection.includes('Oleada 5')
    && wavesSection.includes('M49')
    && wavesSection.includes('PublicViewsZeroEmojiGuardTest.mjs')
    && wavesSection.includes('PublicRefundTrackingView.js')
);

const roadmapDocument = readFileSync(join(PROJECT_ROOT, ROADMAP_DOCUMENT_PATH), 'utf8');

assert(
  '3.3 docs/roadmap_rediseno_estudio_calido.md documenta el cierre de la Oleada 6 (M50)',
  roadmapDocument.includes('Oleada 6')
    && roadmapDocument.includes('M50')
    && roadmapDocument.includes('Implementada en re-design-polish-audit')
    && roadmapDocument.includes('GlobalUiZeroEmojiGuardTest.mjs')
    && roadmapDocument.includes('CEILING = 1')
    && roadmapDocument.includes('DEFAULT_ZONE_COLOR')
    && roadmapDocument.includes('#3e5673')
    && roadmapDocument.includes('`sw.js` → `v50`')
);

const triageDocument = readFileSync(join(PROJECT_ROOT, TRIAGE_DOCUMENT_PATH), 'utf8');

assert(
  '3.4 auditoria_arquitectura_triage.md §6 registra el cierre M50 y sincroniza la cifra congelada (QA-8)',
  triageDocument.includes('Módulo 50 · T-M50-06')
    && triageDocument.includes('CEILING = 1')
    && triageDocument.includes('DEFAULT_ZONE_COLOR')
    && triageDocument.includes("'#3e5673'")
    && triageDocument.includes('hex fuera de `:root`')
    && triageDocument.includes('rojos Tailwind')
    && triageDocument.includes('GlobalUiZeroEmojiGuardTest.mjs')
);

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);
console.log(` Archivos auditados: ${SCOPE_FILES.length} | Con glifos prohibidos: ${forbiddenByFile.length}`);

if (failures === 0) {
  console.log(' RESULTADO: 100% EN VERDE. CERO EMOJIS UI EN TODA LA CAPA COMPARTIDA.');
  console.log('======================================================================');
  process.exit(0);
}

console.log(' RESULTADO: FALLOS EN LA GUARDA GLOBAL DE EMOJIS UI.');
console.log('======================================================================');
process.exit(1);
