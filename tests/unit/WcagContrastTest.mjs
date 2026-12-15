/**
 * VendGuard - WCAG AA Contrast Unit Tests (WcagContrastTest.mjs)
 *
 * Cierra el hueco 3 de la auditoría de trazabilidad del módulo 11 (T-PAUSE-28, RNF-04,
 * Constitución Art. II). Actualizado en el Módulo 44 (RNF-01, QA-1) tras migrar
 * `AMBER_TECHNICAL_TOKENS`, `BADGE_URGENCY_PALETTE` y `BADGE_STATUS_PALETTE` a tokens
 * CSS `var(--color-*)` de «Estudio Cálido»: la suite resuelve cada variable contra
 * `public/assets/css/design-tokens.css` antes de medir el contraste real.
 *
 * Qué mide
 *   Todas las parejas texto/fondo declaradas por el sistema de estado se resuelven con la
 *   fórmula de luminancia relativa de WCAG 2.1 y se exige el umbral AA de texto normal
 *   (4,5:1). Entran:
 *     1. El ámbar técnico del módulo 11 (`AMBER_TECHNICAL_TOKENS`, pausa de SLA).
 *     2. Las urgencias (`BADGE_URGENCY_PALETTE`).
 *     3. Los estados del ciclo de vida (`BADGE_STATUS_PALETTE`).
 *     4. Los semáforos sanitarios y los estados de orden preventiva, leídos por su API
 *        pública (`getSanitaryStatusBadge` / `getOrderStatusBadge`).
 *     5. La pareja de aviso del sistema de diseño (`--color-warning-bg` /
 *        `--color-warning-text`) que pinta la cabecera del modal de pausa, leída del
 *        propio `design-tokens.css`.
 *
 * Qué NO mide, y por qué
 *   Los filos decorativos de las insignias (1,1-1,6:1). WCAG 1.4.11 se aplica a los
 *   límites que identifican un control, no a un borde cuyo único cometido es agrupar: el
 *   estado lo comunica el texto y esa es la pareja que se exige. Sus ratios se publican
 *   como información.
 *
 * Dogma Vanilla: ejecutable con `node` sin dependencias npm.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AMBER_TECHNICAL_TOKENS,
  BADGE_URGENCY_PALETTE,
  BADGE_STATUS_PALETTE
} from '../../public/assets/js/utils/IncidentStatusPermissions.js';

import {
  MACHINE_SANITARY_STATUSES,
  PREVENTIVE_ORDER_STATUSES,
  getSanitaryStatusBadge,
  getOrderStatusBadge
} from '../../public/assets/js/utils/PreventiveLabels.js';

let assertions = 0;
let failures = 0;

function assert(description, condition, details = '') {
  assertions++;
  if (condition) {
    console.log(`  [PASS] ${description}`);
  } else {
    console.error(`  [FAIL] ${description}`);
    if (details) {
      console.error(`         Reason: ${details}`);
    }
    failures++;
  }
}

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - WCAG AA Contrast (RNF-01 / Art. II)');
console.log('======================================================================\n');

// ─── Utilidad WCAG 2.1 ────────────────────────────────────────────────────────
const relativeLuminance = (hex) => {
  const channels = [1, 3, 5]
    .map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255)
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));

  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
};

const contrastRatio = (foreground, background) => {
  const [lighter, darker] = [relativeLuminance(foreground), relativeLuminance(background)]
    .sort((a, b) => b - a);

  return (lighter + 0.05) / (darker + 0.05);
};

const AA_NORMAL_TEXT = 4.5;

// ─── Tokens reales de `design-tokens.css` ─────────────────────────────────────
const tokensCssPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../public/assets/css/design-tokens.css'
);
const tokensCss = fs.readFileSync(tokensCssPath, 'utf8');

const cssToken = (name) => {
  const match = tokensCss.match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})`));
  return match ? match[1] : null;
};

/**
 * Resuelve un valor `var(--color-*)` contra `design-tokens.css`. Cualquier valor que no
 * sea una variable CSS se devuelve tal cual (las escalas preventivas siguen declarando
 * sus literales hex propios).
 */
const resolveTokenValue = (value) => {
  if (typeof value !== 'string') return value;
  const varMatch = value.match(/^var\((--[a-z0-9-]+)\)$/i);
  return varMatch ? (cssToken(varMatch[1]) || value) : value;
};

/**
 * Excepciones declaradas: con la paleta pastel «Estudio Cálido» (Módulo 44, RNF-01)
 * todas las parejas de estado alcanzan AA de texto normal, incluidas urgencia CRÍTICA
 * (carmesí #8c2d27 sobre #fceceb) y estado CANCELLED (tinta apagada #5e6776 sobre
 * #f2efe9). La lista queda vacía a propósito: cualquier fallo nuevo debe verse.
 */
const DOCUMENTED_EXCEPTIONS = Object.freeze({});

// ─── Recolección de parejas ───────────────────────────────────────────────────
const textPairs = [];
const borderPairs = [];

const collect = (source, label, tokens) => {
  if (!tokens || !tokens.bg || !tokens.color) return;
  const bg = resolveTokenValue(tokens.bg);
  const fg = resolveTokenValue(tokens.color);
  textPairs.push({ source, label, fg, bg, ratio: contrastRatio(fg, bg) });
  if (tokens.border) {
    borderPairs.push({ source, label, ratio: contrastRatio(resolveTokenValue(tokens.border), bg) });
  }
};

collect('AMBER', 'AMBER_TECHNICAL', AMBER_TECHNICAL_TOKENS);
for (const [key, tokens] of Object.entries(BADGE_URGENCY_PALETTE)) collect('URGENCY', key, tokens);
for (const [key, tokens] of Object.entries(BADGE_STATUS_PALETTE)) collect('STATUS', key, tokens);
for (const key of Object.keys(MACHINE_SANITARY_STATUSES)) collect('SANITARY', key, getSanitaryStatusBadge(key));
for (const key of Object.keys(PREVENTIVE_ORDER_STATUSES)) collect('ORDER', key, getOrderStatusBadge(key));

// La pareja del sistema de diseño que pinta la cabecera del modal de pausa.
const warningBg = cssToken('--color-warning-bg');
const warningText = cssToken('--color-warning-text');

if (warningBg && warningText) {
  textPairs.push({
    source: 'DESIGN_TOKEN',
    label: 'WARNING_SURFACE',
    fg: warningText,
    bg: warningBg,
    ratio: contrastRatio(warningText, warningBg)
  });
}

// ─── Grupo 1: Fórmula y anclaje del ámbar del módulo 11 ───────────────────────
console.log('--- Grupo 1: Fórmula WCAG y anclaje del ámbar de pausa (RNF-01 / RNF-04) ---');

assert('1.1 La fórmula de luminancia reproduce los extremos conocidos (negro/blanco = 21:1)',
  Math.abs(contrastRatio('#000000', '#ffffff') - 21) < 0.01
    && Math.abs(contrastRatio('#ffffff', '#ffffff') - 1) < 0.001);

assert('1.2 La fórmula es simétrica respecto al orden de los colores',
  Math.abs(contrastRatio('#f7efe2', '#785525') - contrastRatio('#785525', '#f7efe2')) < 0.0001);

assert('1.3 El ámbar técnico se ancla a los tokens de aviso de «Estudio Cálido»',
  AMBER_TECHNICAL_TOKENS.bg === 'var(--color-warning-bg)'
    && AMBER_TECHNICAL_TOKENS.color === 'var(--color-warning-text)'
    && AMBER_TECHNICAL_TOKENS.border === 'var(--color-warning-border)');

const amber = textPairs.find((pair) => pair.label === 'AMBER_TECHNICAL');
assert('1.4 El ámbar de la pausa de SLA supera AA de texto normal con holgura',
  amber.ratio >= AA_NORMAL_TEXT,
  `ratio medido: ${amber.ratio.toFixed(2)}:1`);

// ─── Grupo 2: Cobertura de todas las parejas declaradas ───────────────────────
console.log('\n--- Grupo 2: Cobertura de las parejas de estado declaradas ---');

const bySource = textPairs.reduce((acc, pair) => {
  acc[pair.source] = (acc[pair.source] || 0) + 1;
  return acc;
}, {});

assert('2.1 Se miden las cinco familias de tokens de estado, sin dejar ninguna fuera',
  ['AMBER', 'URGENCY', 'STATUS', 'SANITARY', 'ORDER', 'DESIGN_TOKEN'].every((source) => bySource[source] > 0),
  `familias medidas: ${JSON.stringify(bySource)}`);

// Guardian de mantenimiento: si aparece una pareja nueva sin medición, este número cambia y
// la aserción obliga a revisarla en lugar de dejarla pasar en silencio.
const EXPECTED_PAIR_COUNT = 26;
assert('2.2 Ninguna pareja nueva entra en el sistema sin pasar por esta medición',
  textPairs.length === EXPECTED_PAIR_COUNT,
  `parejas medidas: ${textPairs.length} · esperadas: ${EXPECTED_PAIR_COUNT}`);

assert('2.3 Todos los estados del ciclo de vida declaran color de texto y de fondo',
  Object.values(BADGE_STATUS_PALETTE).every((tokens) => Boolean(tokens.bg && tokens.color)));

const paletteValues = [
  AMBER_TECHNICAL_TOKENS,
  ...Object.values(BADGE_URGENCY_PALETTE),
  ...Object.values(BADGE_STATUS_PALETTE)
].flatMap((tokens) => [tokens.bg, tokens.color, tokens.border]).filter(Boolean);

assert('2.4 Las paletas de estado consumen exclusivamente tokens var(--color-*) declarados en design-tokens.css',
  paletteValues.length > 0
    && paletteValues.every((value) => /^var\(--color-[a-z0-9-]+\)$/.test(value) && resolveTokenValue(value) !== value),
  `valores no tokenizados: ${JSON.stringify(paletteValues.filter((v) => !/^var\(--color-[a-z0-9-]+\)$/.test(v) || resolveTokenValue(v) === v))}`);

// ─── Grupo 3: Umbral AA de texto normal ───────────────────────────────────────
console.log('\n--- Grupo 3: Umbral AA de texto normal ---');

const failing = textPairs.filter((pair) => pair.ratio < AA_NORMAL_TEXT);
const failingLabels = failing.map((pair) => `${pair.source}.${pair.label}`).sort();
const exceptionLabels = Object.keys(DOCUMENTED_EXCEPTIONS).sort();

assert('3.1 El conjunto de fallos reales coincide exactamente con las excepciones declaradas',
  JSON.stringify(failingLabels) === JSON.stringify(exceptionLabels),
  `fallos: ${JSON.stringify(failingLabels)} · excepciones: ${JSON.stringify(exceptionLabels)}`);

for (const [key, entry] of Object.entries(DOCUMENTED_EXCEPTIONS)) {
  const measured = failing.find((pair) => `${pair.source}.${pair.label}` === key);

  assert(`3.2 ${key} se declara con su ratio medido, su motivo y su alcance`,
    Boolean(measured)
      && Math.abs(measured.ratio - entry.measured) < 0.01
      && entry.reason.length > 40
      && entry.scope.includes('módulo')
      && entry.pendingProductOwnerDecision === true,
    `medido: ${measured ? measured.ratio.toFixed(2) : 'N/A'}`);
}

assert('3.3 Ningún estado del módulo 11 (ámbar de pausa, cuarentena, espera) entra en la lista de excepciones',
  !failingLabels.some((label) => label === 'AMBER.AMBER_TECHNICAL'
    || label === 'STATUS.PENDING_INFO'
    || label === 'SANITARY.QUARANTINE'
    || label === 'SANITARY.ATTENTION_REQUIRED'));

// ─── Grupo 4: Pareja de aviso del sistema de diseño ───────────────────────────
console.log('\n--- Grupo 4: Pareja de aviso del sistema de diseño (cabecera del modal de pausa) ---');

assert('4.1 Los tokens de aviso del sistema de diseño se leen del CSS real, no de una copia',
  warningBg !== null && warningText !== null,
  `bg: ${warningBg} · texto: ${warningText}`);

const warningPair = textPairs.find((pair) => pair.label === 'WARNING_SURFACE');
assert('4.2 La cabecera ámbar del modal de pausa también supera AA de texto normal',
  warningPair.ratio >= AA_NORMAL_TEXT,
  `ratio medido: ${warningPair.ratio.toFixed(2)}:1`);

assert('4.3 El ámbar técnico y la pareja de aviso resuelven a la misma familia pastel declarada en design-tokens.css',
  resolveTokenValue(AMBER_TECHNICAL_TOKENS.bg) === warningBg
    && resolveTokenValue(AMBER_TECHNICAL_TOKENS.color) === warningText
    && amber.ratio >= AA_NORMAL_TEXT
    && warningPair.ratio >= AA_NORMAL_TEXT,
  `amber: ${resolveTokenValue(AMBER_TECHNICAL_TOKENS.bg)}/${resolveTokenValue(AMBER_TECHNICAL_TOKENS.color)} · warning: ${warningBg}/${warningText}`);

// ─── Grupo 5: Filos decorativos (información, no umbral) ──────────────────────
console.log('\n--- Grupo 5: Filos decorativos: medidos e informados, fuera del umbral 1.4.11 ---');

assert('5.1 Todos los filos declarados se miden y se publican',
  borderPairs.length > 0 && borderPairs.every((pair) => Number.isFinite(pair.ratio)));

const worstBorder = borderPairs.reduce((acc, pair) => (pair.ratio < acc.ratio ? pair : acc), borderPairs[0]);
assert('5.2 El filo más flojo se declara explícitamente como decorativo, no como fallo',
  worstBorder.ratio < 3
    && !Object.keys(DOCUMENTED_EXCEPTIONS).some((label) => label.includes('border')),
  `filo más flojo: ${worstBorder.source}.${worstBorder.label} = ${worstBorder.ratio.toFixed(2)}:1`);

// Informe de la medición completa, para que el resultado sea auditable desde el log.
console.log('\n[INFORME] Ratios medidos (texto sobre fondo):');
for (const pair of [...textPairs].sort((a, b) => a.ratio - b.ratio)) {
  const verdict = pair.ratio >= AA_NORMAL_TEXT ? 'AA' : 'EXCEPCIÓN DECLARADA';
  console.log(`  ${pair.ratio.toFixed(2).padStart(6)}:1  ${verdict.padEnd(20)} ${pair.source}.${pair.label} (${pair.fg} sobre ${pair.bg})`);
}

// Resumen final
console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Pasadas: ${assertions - failures} | Fallidas: ${failures}`);

if (failures === 0) {
  console.log(' RESULTADO: 100% EN VERDE. RNF-04 (WCAG AA) CERTIFICADO SIN EXCEPCIONES.');
  console.log('======================================================================\n');
  process.exit(0);
} else {
  console.error(` RESULTADO: HAY ${failures} FALLOS.`);
  console.log('======================================================================\n');
  process.exit(1);
}
