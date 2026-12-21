/**
 * VendGuard - Guarda de cero emojis del Reponedor de Ruta Móvil (RestockerMobileZeroEmojiGuardTest.mjs)
 *
 * Módulo 48 · T-M48-06 (`RF-06.1`, `RF-06.2`, `D6`, `QA-11`).
 *
 * Regla congelada: los 2 archivos activos del canal Reponedor
 * (`RestockerRouteView.js` y `RestockerRouteMapModal.js`) no pueden contener
 * emojis ni glifos pictográficos en plantillas, atributos ni cadenas
 * ejecutables, ni literales hexadecimales de color:
 *   - Prohibido: `\p{Extended_Pictographic}`, `★` (U+2605), `✕` (U+2715),
 *     `✓` (U+2713), `✗` (U+2717) y `✘` (U+2718).
 *   - Excluido: `©` (U+00A9) como símbolo legal de atribución OpenStreetMap.
 *   - Permitido: signos tipográficos estándar (`×`, `—`, `·`, `•`, `€`).
 *   - Los comentarios JS (`//`, `/* ... *\/`) se eliminan antes de escanear
 *     emojis para no flagrar flechas documentales como `→`.
 *   - Cero literales hex (`#[0-9a-fA-F]{3,8}\b`) en el código fuente de los 2
 *     archivos; los colores entran por tokens `var(--color-*)`.
 *
 * La guarda se prueba a sí misma con muestras sintéticas para no certificar un
 * escáner roto, verifica que `docs/design.md` mantenga el cierre documental de
 * la Oleada 4 (M48) sin perder la Oleada 3 (M47) y comprueba que
 * `docs/features_pendientes.md` registre el pendiente `Q4` (guardia de cierre
 * de sesión `Salir` en `AppNavbar.js` sobre las 6 colas offline del Reponedor).
 *
 * Dogma Vanilla: Node.js native ESM, zero external dependencies, zero network.
 */

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const RESTOCKER_ACTIVE_FILES = Object.freeze([
  'public/assets/js/components/RestockerRouteView.js',
  'public/assets/js/components/RestockerRouteMapModal.js'
]);

const SCOPE_FILES = RESTOCKER_ACTIVE_FILES;
const DESIGN_DOCUMENT_PATH = 'docs/design.md';
const PENDING_FEATURES_PATH = 'docs/features_pendientes.md';
const FORBIDDEN_PATTERN = /(?!©)[\p{Extended_Pictographic}★✕✓✗✘]/gu;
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
console.log(' VendGuard: Frontend Test Suite - Guarda cero emojis Reponedor Móvil (T-M48-06)');
console.log('======================================================================\n');

// ─── 1. Cobertura real de los 2 archivos activos ────────────────────────────
console.log('--- 1. Cobertura del canal Reponedor y contrato cero emojis/cero hex ---\n');

assert(
  '1.1 El alcance congela los 2 archivos activos del canal Reponedor',
  SCOPE_FILES.length === 2
    && new Set(SCOPE_FILES).size === 2
    && SCOPE_FILES.every((file) => file.endsWith('.js'))
    && SCOPE_FILES.includes('public/assets/js/components/RestockerRouteView.js')
    && SCOPE_FILES.includes('public/assets/js/components/RestockerRouteMapModal.js'),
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
  '1.3 Ningún archivo activo del Reponedor contiene emojis ni glifos prohibidos fuera de comentarios JS (© legal OSM excluido)',
  forbiddenByFile.length === 0,
  forbiddenByFile
    .slice(0, 8)
    .map((entry) => `${entry.file}: ${entry.findings.slice(0, 3).map((finding) => `${finding.line}[${finding.glyphs}]`).join(', ')}`)
    .join(' · ')
);

const hexByFile = entries
  .map((entry) => ({ file: entry.file, findings: findHexLiterals(entry.source) }))
  .filter((entry) => entry.findings.length > 0);

assert(
  '1.4 Ningún archivo activo del Reponedor declara literales hexadecimales de color',
  hexByFile.length === 0,
  hexByFile
    .slice(0, 8)
    .map((entry) => `${entry.file}: ${entry.findings.slice(0, 3).map((finding) => `${finding.line}[${finding.literals.join(',')}]`).join(', ')}`)
    .join(' · ')
);

const mapModalSource = entries.find((entry) => entry.file.endsWith('RestockerRouteMapModal.js'))?.source || '';
assert(
  '1.5 El mapa conserva la atribución legal © OpenStreetMap (no es emoji UI)',
  mapModalSource.includes('© <a href="https://www.openstreetmap.org/copyright"')
);

// ─── 2. Sincronización documental del cierre M48 y pendiente Q4 ─────────────
console.log('\n--- 2. Sincronización de docs/design.md (Oleada 4 · M48) y pendiente Q4 ---\n');

const designDocument = readFileSync(join(PROJECT_ROOT, DESIGN_DOCUMENT_PATH), 'utf8');
const wavesStart = designDocument.indexOf('## Ámbito por oleadas');
const wavesSection = wavesStart >= 0 ? designDocument.slice(wavesStart) : '';

assert(
  '2.1 docs/design.md conserva la sección «Ámbito por oleadas»',
  wavesStart >= 0 && wavesSection.includes('Oleada 1')
);

assert(
  '2.2 La sección documenta el cierre de la Oleada 4 (M48), sus 2 archivos activos, la guarda, el shell de 4 destinos, las hojas 92dvh con Escape LIFO, la Visita Opción A, --color-chart-* y CEILING <= 48',
  wavesSection.includes('Oleada 4')
    && wavesSection.includes('M48')
    && wavesSection.includes('RestockerMobileZeroEmojiGuardTest.mjs')
    && wavesSection.includes('RestockerRouteView.js')
    && wavesSection.includes('RestockerRouteMapModal.js')
    && wavesSection.includes('.vg-restock-shell')
    && wavesSection.includes('barra inferior fija')
    && wavesSection.includes('< 768 px')
    && wavesSection.includes('Ruta')
    && wavesSection.includes('Furgoneta')
    && wavesSection.includes('L1 / Máquinas')
    && wavesSection.includes('Más')
    && wavesSection.includes('92dvh')
    && wavesSection.includes('Escape')
    && wavesSection.includes('LIFO')
    && wavesSection.includes('Opción A')
    && wavesSection.includes('--color-chart-*')
    && wavesSection.includes('CEILING <= 48')
);

assert(
  '2.3 La sección conserva el hito previo de la Oleada 3 (M47) y su guarda',
  wavesSection.includes('Oleada 3')
    && wavesSection.includes('M47')
    && wavesSection.includes('TechnicianMobileZeroEmojiGuardTest.mjs')
);

const pendingFeatures = readFileSync(join(PROJECT_ROOT, PENDING_FEATURES_PATH), 'utf8');

assert(
  '2.4 docs/features_pendientes.md registra el pendiente Q4: guardia de cierre de sesión Salir en AppNavbar.js sobre las 6 colas offline del Reponedor',
  pendingFeatures.includes('Q4')
    && pendingFeatures.includes('AppNavbar.js')
    && pendingFeatures.includes('Salir')
    && pendingFeatures.includes('Reponedor')
    && pendingFeatures.includes('6 colas offline')
    && pendingFeatures.includes('IndexedDB')
    && pendingFeatures.includes('restocker_id')
    && pendingFeatures.includes('M48')
);

// ─── 3. Auto-prueba de la guarda ─────────────────────────────────────────────
console.log('\n--- 3. La guarda se prueba a sí misma (muestras sintéticas) ---\n');

const pictographic = findForbiddenGlyphs("const template = '<button>🏢 Gestionar</button>';");
assert(
  '3.1 Detecta un emoji Extended_Pictographic en una plantilla',
  pictographic.length === 1 && pictographic[0].line === 1 && pictographic[0].glyphs.includes('🏢'),
  JSON.stringify(pictographic)
);

const historicalMapEmojis = findForbiddenGlyphs(
  "const a = '🗺️ Mapa de mi ruta';\nconst b = '🚗 Ruta completa';\nconst c = '🧭 Navegar con GPS';"
);
assert(
  '3.2 Detecta los 3 emojis históricos del mapa 🗺 🚗 🧭',
  historicalMapEmojis.length === 3
    && historicalMapEmojis[0].glyphs.includes('🗺')
    && historicalMapEmojis[1].glyphs.includes('🚗')
    && historicalMapEmojis[2].glyphs.includes('🧭'),
  JSON.stringify(historicalMapEmojis)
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
  '3.4 Acepta el símbolo legal © de atribución OpenStreetMap',
  allowedLegalCopyright.length === 0,
  JSON.stringify(allowedLegalCopyright)
);

const allowedTypography = findForbiddenGlyphs(
  "const close = '<button class=\"vg-btn vg-btn-close\">×</button>';\n"
  + "const text = 'A — B · C • D 12 €';"
);
assert(
  '3.5 Acepta × en .vg-btn-close y signos tipográficos estándar — · • €',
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

const hexLiteral = findHexLiterals("const color = '#3e5673';\nconst other = \"var(--color-primary)\";");
assert(
  '3.10 Detecta un literal hexadecimal de color en JavaScript',
  hexLiteral.length === 1 && hexLiteral[0].line === 1 && hexLiteral[0].literals.includes('#3e5673'),
  JSON.stringify(hexLiteral)
);

const tokenOnly = findHexLiterals(
  "const bg = 'var(--color-surface-card)';\n"
  + "const border = 'rgb(31, 36, 45)';\n"
  + "const ok = 'sin deuda cromatica';"
);
assert(
  '3.11 Acepta tokens var(--color-*), funciones rgb() y texto sin literales hex',
  tokenOnly.length === 0,
  JSON.stringify(tokenOnly)
);

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);
console.log(` Archivos auditados: ${SCOPE_FILES.length} | Con glifos prohibidos: ${forbiddenByFile.length} | Con hex: ${hexByFile.length}`);

if (failures === 0) {
  console.log(' RESULTADO: 100% EN VERDE. CERO EMOJIS UI Y CERO HEX EN EL CANAL REPONEDOR.');
  console.log('======================================================================');
  process.exit(0);
}

console.log(' RESULTADO: FALLOS EN LA GUARDA CERO EMOJIS DEL REPONEDOR.');
console.log('======================================================================');
process.exit(1);
