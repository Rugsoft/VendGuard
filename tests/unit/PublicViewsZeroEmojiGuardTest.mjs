/**
 * VendGuard - Guarda de cero emojis y cero hex de las vistas públicas QR + Tracking
 * (PublicViewsZeroEmojiGuardTest.mjs)
 *
 * Módulo 49 · T-M49-06 (`RF-06.1`, `D6`, `QA-8`, `QA-9`, `QA-11`).
 *
 * Regla congelada: los 6 archivos públicos del canal ciudadano
 * (`QrReportView.js`, `QrRefundRequestBlock.js`, `QrSanitaryQuarantineModal.js`,
 * `QrSeasonalPauseNotice.js`, `QrInactiveMachineNotice.js` y
 * `PublicRefundTrackingView.js`) no pueden contener emojis ni glifos
 * pictográficos en plantillas, atributos ni cadenas ejecutables:
 *   - Prohibido: `\p{Extended_Pictographic}`, `★` (U+2605), `✕` (U+2715),
 *     `✓` (U+2713), `✗` (U+2717) y `✘` (U+2718).
 *   - Excluido: `©` (U+00A9) como símbolo legal de atribución y pie.
 *   - Permitido: signos tipográficos estándar (`×`, `—`, `·`, `•`, `€`).
 *   - Los comentarios JS (`//`, `/* ... *\/`) se eliminan antes de escanear
 *     emojis para no flagrar flechas documentales como `→`.
 *   - Ningún archivo consume `.icon` ni `MACHINE_TYPE_ICONS` de
 *     `IncidentStatusPermissions.js`; el puente limpio es `<VgIcon>` y
 *     `MACHINE_TYPE_VG_ICONS`.
 *   - Cero literales hex (`#[0-9a-fA-F]{3,8}\b`) en el código fuente de los 6
 *     archivos; los colores entran por tokens `var(--color-*)`.
 *
 * La guarda se prueba a sí misma con muestras sintéticas para no certificar un
 * escáner roto y verifica que `docs/design.md` mantenga el cierre documental de
 * la Oleada 5 (M49), su shell `.vg-public-shell`, la timeline
 * `.vg-public-timeline`, `CEILING <= 1` y los hitos previos de las Oleadas 3 y 4.
 *
 * Dogma Vanilla: Node.js native ESM, zero external dependencies, zero network.
 */

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const PUBLIC_VIEWS_FILES = Object.freeze([
  'public/assets/js/views/QrReportView.js',
  'public/assets/js/components/QrRefundRequestBlock.js',
  'public/assets/js/components/QrSanitaryQuarantineModal.js',
  'public/assets/js/components/QrSeasonalPauseNotice.js',
  'public/assets/js/components/QrInactiveMachineNotice.js',
  'public/assets/js/views/PublicRefundTrackingView.js'
]);

const SCOPE_FILES = PUBLIC_VIEWS_FILES;
const DESIGN_DOCUMENT_PATH = 'docs/design.md';
const FORBIDDEN_PATTERN = /(?!©)[\p{Extended_Pictographic}★✕✓✗✘]/gu;
const LEGACY_ICON_PATTERN = /\bMACHINE_TYPE_ICONS\b|\.icon\b/;
const HEX_PATTERN = /#[0-9a-fA-F]{3,8}\b/g;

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
 * Detecta el consumo de `.icon` y `MACHINE_TYPE_ICONS` de
 * `IncidentStatusPermissions.js` fuera de comentarios JS.
 *
 * @param {string} source
 * @returns {Array<{line:number, kind:string}>}
 */
function findLegacyIconConsumers(source) {
  const scanSource = stripJsComments(source);
  const findings = [];
  scanSource.split(/\r?\n/).forEach((line, index) => {
    if (/\.icon\b/.test(line)) {
      findings.push({ line: index + 1, kind: '.icon' });
    }
    if (/\bMACHINE_TYPE_ICONS\b/.test(line)) {
      findings.push({ line: index + 1, kind: 'MACHINE_TYPE_ICONS' });
    }
  });
  return findings;
}

/**
 * Busca literales hex de color en el fuente completo, alineado con el trinquete
 * `DesignTokenDebtRatchetTest.mjs` (que también escanea el texto sin recortar).
 *
 * @param {string} source
 * @returns {Array<{line:number, literals:string[]}>}
 */
function findHexLiterals(source) {
  const findings = [];
  source.split(/\r?\n/).forEach((line, index) => {
    const matches = line.match(HEX_PATTERN);
    if (matches && matches.length > 0) {
      findings.push({ line: index + 1, literals: [...new Set(matches)] });
    }
  });
  return findings;
}

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - Guarda cero emojis vistas públicas (T-M49-06)');
console.log('======================================================================\n');

// ─── 1. Cobertura real de los 6 archivos públicos ───────────────────────────
console.log('--- 1. Cobertura del canal público y contrato cero emojis/cero hex ---\n');

assert(
  '1.1 El alcance congela los 6 archivos públicos del canal ciudadano',
  SCOPE_FILES.length === 6
    && new Set(SCOPE_FILES).size === 6
    && SCOPE_FILES.every((file) => file.endsWith('.js'))
    && SCOPE_FILES.includes('public/assets/js/views/QrReportView.js')
    && SCOPE_FILES.includes('public/assets/js/components/QrRefundRequestBlock.js')
    && SCOPE_FILES.includes('public/assets/js/components/QrSanitaryQuarantineModal.js')
    && SCOPE_FILES.includes('public/assets/js/components/QrSeasonalPauseNotice.js')
    && SCOPE_FILES.includes('public/assets/js/components/QrInactiveMachineNotice.js')
    && SCOPE_FILES.includes('public/assets/js/views/PublicRefundTrackingView.js'),
  `archivos=${SCOPE_FILES.length}, unicos=${new Set(SCOPE_FILES).size}`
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
  '1.3 Ningún archivo público contiene emojis ni glifos prohibidos fuera de comentarios JS (© legal excluido)',
  forbiddenByFile.length === 0,
  forbiddenByFile
    .slice(0, 8)
    .map((entry) => `${entry.file}: ${entry.findings.slice(0, 3).map((finding) => `${finding.line}[${finding.glyphs}]`).join(', ')}`)
    .join(' · ')
);

const legacyIconByFile = entries
  .map((entry) => ({ file: entry.file, findings: findLegacyIconConsumers(entry.source) }))
  .filter((entry) => entry.findings.length > 0);

assert(
  '1.4 Ningún archivo público consume `.icon` ni `MACHINE_TYPE_ICONS`',
  legacyIconByFile.length === 0,
  legacyIconByFile
    .slice(0, 8)
    .map((entry) => `${entry.file}: ${entry.findings.slice(0, 3).map((finding) => `${finding.line}[${finding.kind}]`).join(', ')}`)
    .join(' · ')
);

const hexByFile = entries
  .map((entry) => ({ file: entry.file, findings: findHexLiterals(entry.source) }))
  .filter((entry) => entry.findings.length > 0);

assert(
  '1.5 Ningún archivo público declara literales hexadecimales de color',
  hexByFile.length === 0,
  hexByFile
    .slice(0, 8)
    .map((entry) => `${entry.file}: ${entry.findings.slice(0, 3).map((finding) => `${finding.line}[${finding.literals.join(',')}]`).join(', ')}`)
    .join(' · ')
);

const reportSource = entries.find((entry) => entry.file.endsWith('/QrReportView.js'))?.source || '';
const trackingSource = entries.find((entry) => entry.file.endsWith('/PublicRefundTrackingView.js'))?.source || '';
assert(
  '1.6 Las vistas con pie conservan el símbolo legal © (no es emoji UI)',
  reportSource.includes('©') && trackingSource.includes('©')
);

// ─── 2. Sincronización documental del cierre M49 ────────────────────────────
console.log('\n--- 2. Sincronización de docs/design.md (Oleada 5 · M49) ---\n');

const designDocument = readFileSync(join(PROJECT_ROOT, DESIGN_DOCUMENT_PATH), 'utf8');
const wavesStart = designDocument.indexOf('## Ámbito por oleadas');
const wavesSection = wavesStart >= 0 ? designDocument.slice(wavesStart) : '';

assert(
  '2.1 docs/design.md conserva la sección «Ámbito por oleadas»',
  wavesStart >= 0 && wavesSection.includes('Oleada 1')
);

assert(
  '2.2 La sección documenta el cierre de la Oleada 5 (M49), los 6 archivos públicos, la guarda, el shell .vg-public-shell, la timeline .vg-public-timeline, --color-ink-muted y CEILING <= 1',
  wavesSection.includes('Oleada 5')
    && wavesSection.includes('M49')
    && wavesSection.includes('PublicViewsZeroEmojiGuardTest.mjs')
    && wavesSection.includes('QrReportView.js')
    && wavesSection.includes('QrRefundRequestBlock.js')
    && wavesSection.includes('QrSanitaryQuarantineModal.js')
    && wavesSection.includes('QrSeasonalPauseNotice.js')
    && wavesSection.includes('QrInactiveMachineNotice.js')
    && wavesSection.includes('PublicRefundTrackingView.js')
    && wavesSection.includes('6 archivos públicos')
    && wavesSection.includes('.vg-public-shell')
    && wavesSection.includes('.vg-public-timeline')
    && wavesSection.includes('--color-ink-muted')
    && wavesSection.includes('Acción Primero')
    && wavesSection.includes('VgIcon.js')
    && wavesSection.includes('66')
    && wavesSection.includes('CEILING <= 1')
);

assert(
  '2.3 La sección conserva los hitos previos de las Oleadas 4 (M48) y 3 (M47) y sus guardas',
  wavesSection.includes('Oleada 4')
    && wavesSection.includes('M48')
    && wavesSection.includes('RestockerMobileZeroEmojiGuardTest.mjs')
    && wavesSection.includes('Oleada 3')
    && wavesSection.includes('M47')
    && wavesSection.includes('TechnicianMobileZeroEmojiGuardTest.mjs')
);

// ─── 3. Auto-prueba de la guarda ─────────────────────────────────────────────
console.log('\n--- 3. La guarda se prueba a sí misma (muestras sintéticas) ---\n');

const pictographic = findForbiddenGlyphs("const template = '<button>🏢 Gestionar</button>';");
assert(
  '3.1 Detecta un emoji Extended_Pictographic en una plantilla',
  pictographic.length === 1 && pictographic[0].line === 1 && pictographic[0].glyphs.includes('🏢'),
  JSON.stringify(pictographic)
);

const publicHistoricalEmojis = findForbiddenGlyphs(
  "const a = '⏸️ Fuera de servicio';\nconst b = '📍 Ubicación';\nconst c = 'ℹ️ Información';\nconst d = '🔒 Privado';\nconst e = '📞 Contacto';"
);
assert(
  '3.2 Detecta los 5 emojis históricos del canal público ⏸ 📍 ℹ 🔒 📞',
  publicHistoricalEmojis.length === 5
    && publicHistoricalEmojis[0].glyphs.includes('⏸')
    && publicHistoricalEmojis[1].glyphs.includes('📍')
    && publicHistoricalEmojis[2].glyphs.includes('ℹ')
    && publicHistoricalEmojis[3].glyphs.includes('🔒')
    && publicHistoricalEmojis[4].glyphs.includes('📞'),
  JSON.stringify(publicHistoricalEmojis)
);

const specialGlyphs = ['★', '✕', '✓', '✗', '✘'];
const specialResults = specialGlyphs.map((glyph) => ({
  glyph,
  findings: findForbiddenGlyphs(`const label = '${glyph} Acción';`)
}));
assert(
  '3.3 Detecta los cinco símbolos prohibidos ★ ✕ ✓ ✗ ✘',
  specialResults.every((result) => result.findings.length === 1 && result.findings[0].glyphs === result.glyph),
  specialResults.map((result) => `${result.glyph}:${result.findings.length}`).join(' ')
);

const allowedLegalCopyright = findForbiddenGlyphs(
  "const attribution = '© <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors';"
);
assert(
  '3.4 Acepta el símbolo legal © de atribución y pie',
  allowedLegalCopyright.length === 0,
  JSON.stringify(allowedLegalCopyright)
);

const allowedTypography = findForbiddenGlyphs(
  "const close = '<button class=\"vg-btn vg-btn-close\">×</button>';\n"
  + "const text = 'A — B · C • D 12 €';"
);
assert(
  '3.5 Acepta × y signos tipográficos estándar — · • €',
  allowedTypography.length === 0,
  JSON.stringify(allowedTypography)
);

const comments = findForbiddenGlyphs(
  "// identidad recomendación → primer puesto 🚚\n"
  + "/* nota histórica ★ ✕ ✓ ✗ ✘ */\n"
  + "const ok = 'texto limpio';"
);
assert(
  '3.6 Ignora comentarios JS con → y glifos, sin afectar a las cadenas ejecutables',
  comments.length === 0,
  JSON.stringify(comments)
);

const urlString = findForbiddenGlyphs(
  "const safeUrl = 'https://example.com/panel';\n"
  + "const badText = 'https://example.com/🚚';"
);
assert(
  '3.7 No confunde `//` de una URL dentro de una cadena con un comentario JS',
  urlString.length === 1 && urlString[0].line === 2,
  JSON.stringify(urlString)
);

const attributeGlyph = findForbiddenGlyphs(
  '<button aria-label="Cerrar ★" class="vg-btn">Cerrar</button>'
);
assert(
  '3.8 Detecta glifos prohibidos en atributos HTML de la plantilla',
  attributeGlyph.length === 1 && attributeGlyph[0].glyphs === '★',
  JSON.stringify(attributeGlyph)
);

const templateLiteralGlyph = findForbiddenGlyphs(
  'const view = `\n  <option>💳 Pago</option>\n`;'
);
assert(
  '3.9 Detecta un emoji dentro de una plantilla literal y conserva el número de línea',
  templateLiteralGlyph.length === 1
    && templateLiteralGlyph[0].line === 2
    && templateLiteralGlyph[0].glyphs.includes('💳'),
  JSON.stringify(templateLiteralGlyph)
);

const legacyIconConsumers = findLegacyIconConsumers(
  "const legacy = category.icon;\nconst iconMap = MACHINE_TYPE_ICONS.HOT_DRINKS;"
);
assert(
  '3.10 Detecta `.icon` y `MACHINE_TYPE_ICONS` heredados',
  legacyIconConsumers.length === 2
    && legacyIconConsumers[0].kind === '.icon'
    && legacyIconConsumers[1].kind === 'MACHINE_TYPE_ICONS',
  JSON.stringify(legacyIconConsumers)
);

const cleanVgIconConsumers = findLegacyIconConsumers(
  "const icon = MACHINE_TYPE_VG_ICONS.HOT_DRINKS;\n"
  + "const template = '<VgIcon :name=\"icon\" size=\"sm\" />';\n"
  + "// category.icon es legado y no debe contar dentro de un comentario\n"
  + "const className = 'vg-icon';"
);
assert(
  '3.11 Acepta `<VgIcon>` y `MACHINE_TYPE_VG_ICONS` y no confunde `.vg-icon` ni comentarios',
  cleanVgIconConsumers.length === 0,
  JSON.stringify(cleanVgIconConsumers)
);

const hexLiteral = findHexLiterals("const color = '#3e5673';\nconst other = \"var(--color-primary)\";");
assert(
  '3.12 Detecta un literal hexadecimal de color en JavaScript',
  hexLiteral.length === 1 && hexLiteral[0].line === 1 && hexLiteral[0].literals.includes('#3e5673'),
  JSON.stringify(hexLiteral)
);

const tokenOnly = findHexLiterals(
  "const bg = 'var(--color-surface-card)';\n"
  + "const border = 'rgb(31, 36, 45)';\n"
  + "const ok = 'sin deuda cromatica';"
);
assert(
  '3.13 Acepta tokens var(--color-*), funciones rgb() y texto sin literales hex',
  tokenOnly.length === 0,
  JSON.stringify(tokenOnly)
);

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);
console.log(` Archivos auditados: ${SCOPE_FILES.length} | Con glifos prohibidos: ${forbiddenByFile.length} | Con hex: ${hexByFile.length} | Con icono legado: ${legacyIconByFile.length}`);

if (failures === 0) {
  console.log(' RESULTADO: 100% EN VERDE. CERO EMOJIS UI, CERO HEX Y CERO ICONOS LEGADOS EN LAS VISTAS PÚBLICAS.');
  console.log('======================================================================');
  process.exit(0);
}

console.log(' RESULTADO: FALLOS EN LA GUARDA CERO EMOJIS DE LAS VISTAS PÚBLICAS.');
console.log('======================================================================');
process.exit(1);
