/**
 * VendGuard - Guarda de cero emojis del Técnico de Ruta Móvil (TechnicianMobileZeroEmojiGuardTest.mjs)
 *
 * Módulo 47 · T-M47-08 (`RF-06.1`, `RF-06.2`, `D6`, `C1`).
 *
 * Regla congelada: los 17 archivos activos del canal Técnico (2 vistas y 15
 * componentes, incluido `PendingInfoPauseModal.js`) no pueden contener emojis ni
 * glifos pictográficos en plantillas, atributos ni cadenas ejecutables, ni
 * literales hexadecimales de color:
 *   - Prohibido: `\p{Extended_Pictographic}`, `★` (U+2605), `✕` (U+2715),
 *     `✓` (U+2713), `✗` (U+2717) y `✘` (U+2718).
 *   - Permitido: signos tipográficos estándar (`×`, `—`, `·`, `•`, `€`).
 *   - Los comentarios JS (`//`, `/* ... *\/`) se eliminan antes de escanear
 *     emojis para no flagrar flechas documentales como `↔`.
 *   - Cero literales hex (`#[0-9a-fA-F]{3,8}\b`) en el código fuente de los 17
 *     archivos; los colores entran por tokens `var(--color-*)`.
 *
 * La guarda se prueba a sí misma con muestras sintéticas para no certificar un
 * escáner roto y verifica que `docs/design.md` mantenga el cierre documental de
 * la Oleada 3 (M47), su shell móvil, `CEILING <= 48` y la sincronización con la
 * Oleada 2 (M46).
 *
 * Dogma Vanilla: Node.js native ESM, zero external dependencies, zero network.
 */

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

const TECHNICIAN_ACTIVE_FILES = Object.freeze([
  'public/assets/js/views/TechnicianRouteView.js',
  'public/assets/js/components/OfflineSyncTrayModal.js',
  'public/assets/js/views/TechnicianMetricsView.js',
  'public/assets/js/components/TechnicianPreventiveRouteTab.js',
  'public/assets/js/components/TechnicianChecklistModal.js',
  'public/assets/js/components/TechnicianSparePartsPauseModal.js',
  'public/assets/js/components/TechnicianResolutionPartsBlock.js',
  'public/assets/js/components/TechnicianReinspectionModal.js',
  'public/assets/js/components/TechnicianMachineHistoryModal.js',
  'public/assets/js/components/TechnicianRouteMapModal.js',
  'public/assets/js/components/TechnicianVanStockPanel.js',
  'public/assets/js/components/TechnicianServiceSheetBlock.js',
  'public/assets/js/components/TechnicianOpportunisticModal.js',
  'public/assets/js/components/TechnicianSanitaryQuarantineListModal.js',
  'public/assets/js/components/TechnicianResolutionRefundBlock.js',
  'public/assets/js/components/TechnicianSanitaryResolutionBlock.js',
  'public/assets/js/components/PendingInfoPauseModal.js'
]);

const SCOPE_FILES = TECHNICIAN_ACTIVE_FILES;
const DESIGN_DOCUMENT_PATH = 'docs/design.md';
const FORBIDDEN_PATTERN = /[\p{Extended_Pictographic}★✕✓✗✘]/gu;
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
console.log(' VendGuard: Frontend Test Suite - Guarda cero emojis Técnico de Ruta (T-M47-08)');
console.log('======================================================================\n');

// ─── 1. Cobertura real de los 17 archivos activos ────────────────────────────
console.log('--- 1. Cobertura del canal Técnico y contrato cero emojis/cero hex ---\n');

assert(
  '1.1 El alcance congela los 17 archivos activos del canal Técnico, incluidos PendingInfoPauseModal.js y OfflineSyncTrayModal.js',
  SCOPE_FILES.length === 17
    && new Set(SCOPE_FILES).size === 17
    && SCOPE_FILES.every((file) => file.endsWith('.js'))
    && SCOPE_FILES.includes('public/assets/js/components/PendingInfoPauseModal.js')
    && SCOPE_FILES.includes('public/assets/js/components/OfflineSyncTrayModal.js')
    && SCOPE_FILES.includes('public/assets/js/views/TechnicianRouteView.js'),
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
  '1.3 Ningún archivo activo del Técnico contiene emojis ni glifos prohibidos fuera de comentarios JS',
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
  '1.4 Ningún archivo activo del Técnico declara literales hexadecimales de color',
  hexByFile.length === 0,
  hexByFile
    .slice(0, 8)
    .map((entry) => `${entry.file}: ${entry.findings.slice(0, 3).map((finding) => `${finding.line}[${finding.literals.join(',')}]`).join(', ')}`)
    .join(' · ')
);

// ─── 2. Sincronización documental del cierre M47 ─────────────────────────────
console.log('\n--- 2. Sincronización de docs/design.md (Oleada 3 · M47) ---\n');

const designDocument = readFileSync(join(PROJECT_ROOT, DESIGN_DOCUMENT_PATH), 'utf8');
const wavesStart = designDocument.indexOf('## Ámbito por oleadas');
const wavesSection = wavesStart >= 0 ? designDocument.slice(wavesStart) : '';

assert(
  '2.1 docs/design.md conserva la sección «Ámbito por oleadas»',
  wavesStart >= 0 && wavesSection.includes('Oleada 1')
);

assert(
  '2.2 La sección documenta el cierre de la Oleada 3 (M47), el shell de una mano, la barra inferior fija < 768 px, «En curso ahora», la tira offline 44 px, las hojas 92dvh y CEILING <= 48',
  wavesSection.includes('Oleada 3')
    && wavesSection.includes('M47')
    && wavesSection.includes('TechnicianMobileZeroEmojiGuardTest.mjs')
    && wavesSection.includes('shell de una mano')
    && wavesSection.includes('barra inferior fija')
    && wavesSection.includes('< 768 px')
    && wavesSection.includes('En curso ahora')
    && wavesSection.includes('tira offline')
    && wavesSection.includes('44 px')
    && wavesSection.includes('hojas')
    && wavesSection.includes('92dvh')
    && wavesSection.includes('CEILING <= 48')
);

assert(
  '2.3 La sección conserva el hito previo de la Oleada 2 (M46) y su guarda',
  wavesSection.includes('M46')
    && wavesSection.includes('CEILING <= 531')
    && wavesSection.includes('LocationPortalZeroEmojiGuardTest.mjs')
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
  '<button aria-label="Cerrar ★" class="vg-btn">Cerrar</button>'
);
assert(
  '3.6 Detecta glifos prohibidos en atributos HTML de la plantilla',
  attributeGlyph.length === 1 && attributeGlyph[0].glyphs === '★',
  JSON.stringify(attributeGlyph)
);

const templateLiteralGlyph = findForbiddenGlyphs(
  'const view = `\n  <option>💳 Pago</option>\n`;'
);
assert(
  '3.7 Detecta un emoji dentro de una plantilla literal y conserva el número de línea',
  templateLiteralGlyph.length === 1
    && templateLiteralGlyph[0].line === 2
    && templateLiteralGlyph[0].glyphs.includes('💳'),
  JSON.stringify(templateLiteralGlyph)
);

const hexLiteral = findHexLiterals("const color = '#3e5673';\nconst other = \"var(--color-primary)\";");
assert(
  '3.8 Detecta un literal hexadecimal de color en JavaScript',
  hexLiteral.length === 1 && hexLiteral[0].line === 1 && hexLiteral[0].literals.includes('#3e5673'),
  JSON.stringify(hexLiteral)
);

const tokenOnly = findHexLiterals(
  "const bg = 'var(--color-surface-card)';\n"
  + "const border = 'rgb(31, 36, 45)';\n"
  + "const ok = 'sin deuda cromatica';"
);
assert(
  '3.9 Acepta tokens var(--color-*), funciones rgb() y texto sin literales hex',
  tokenOnly.length === 0,
  JSON.stringify(tokenOnly)
);

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);
console.log(` Archivos auditados: ${SCOPE_FILES.length} | Con glifos prohibidos: ${forbiddenByFile.length} | Con hex: ${hexByFile.length}`);

if (failures === 0) {
  console.log(' RESULTADO: 100% EN VERDE. CERO EMOJIS Y CERO HEX EN EL CANAL TÉCNICO.');
  console.log('======================================================================');
  process.exit(0);
}

console.log(' RESULTADO: FALLOS EN LA GUARDA CERO EMOJIS DEL TÉCNICO.');
console.log('======================================================================');
process.exit(1);
