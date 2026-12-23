/**
 * VendGuard - Design Token Debt Ratchet (DesignTokenDebtRatchetTest.mjs)
 *
 * Cierra por congelacion el hallazgo §6 del informe de auditoria arquitectonica: los
 * componentes JS acumulan colores hex hardcodeados en lugar de consumir los tokens de
 * `public/assets/css/design-tokens.css`. La deuda no es un riesgo funcional, pero **crecia**:
 * 2.063 literales el 30/09, 2.466 el 08/10 (+403 en ocho dias), 2.277 el 12/10
 * (-189 en cuatro dias: la migracion de los botones del panel) y 2.271 el 12/10
 * (-6 mas al retirar la paleta heredada `.btn`: los dos botones de aviso del QR
 * dejaron de pintar su propia caja y su propio hex en linea).
 *
 * Regla de conteo (deliberadamente simple y reproducible):
 *   - Raiz: `public/assets/js`, recursivo.
 *   - Extension: `.js`.
 *   - Excluido: cualquier ruta bajo `vendor/` (Vue embebido, no es codigo del proyecto).
 *   - Patron: `#[0-9a-fA-F]{3,8}\b` (colores hex de 3 a 8 digitos).
 *
 * Contrato del trinquete:
 *   - Si el contador SUBE por encima de CEILING, la suite falla: un color nuevo debe entrar por
 *     token (`var(--color-...)`) o el autor debe subir el techo de forma visible en revision.
 *   - Si el contador BAJA (refactor por componentes), hay que bajar CEILING en el mismo commit
 *     para que la mejora quede fijada. La suite imprime el contador actual para ello.
 *   - Los dos tramos cerrados el 2026-10-12: los 149 botones del panel del coordinador no declaran
 *     geometria ni color en linea (sus variantes viven en `design-tokens.css` y las vigila
 *     `CoordinatorButtonVariantsGuardTest`) y la paleta heredada `.btn` se retiro del frontend
 *     (plantillas `Admin*`, barra superior, portal de sede, vista del tecnico y paginas QR; lo vigila
 *     `LegacyButtonPaletteRetirementTest`). Ambos bajaron el techo. Queda en backlog la geometria en
 *     linea que todavia declaran algunos botones fuera del panel: esta suite solo evita que la deuda
 *     vuelva a crecer.
 *
 * Dogma Vanilla: Node.js native ESM, zero external dependencies, zero network in tests.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ROOT = join(PROJECT_ROOT, 'public/assets/js');
const TRIAGE_DOC = join(PROJECT_ROOT, 'specs/technical/auditoria_arquitectura_triage.md');
const DESIGN_TOKENS_CSS = join(PROJECT_ROOT, 'public/assets/css/design-tokens.css');
const STYLES_CSS = join(PROJECT_ROOT, 'public/assets/css/styles.css');
const INDEX_HTML = join(PROJECT_ROOT, 'public/index.html');
const EXCLUDED_DIR = 'vendor';
const HEX_PATTERN = /#[0-9a-fA-F]{3,8}\b/g;
const TABOO_HTML_REDS = Object.freeze(['#fff5f5', '#feb2b2', '#9b2c2c', '#fee2e2']);
const JS_CEILING_RELATIVE = 'public/assets/js/components/OperationalZoneManagementTab.js';
const JS_DEFAULT_ZONE_COLOR = "export const DEFAULT_ZONE_COLOR = '#3e5673';";

/**
 * Techo congelado el 2026-10-20 con el contador medido en esa fecha: **2.269** literales.
 *
 * La pestaña de administración territorial (Módulo 17, T-ZONE-11) entró sin deuda
 * cromática: declara dos literales —el azul de voltaje con el que arranca el alta y el
 * blanco del marcador sobre el color de la zona— y todo lo demás entra por token
 * (`var(--color-…)`) o por dato (el `color_hex` que elige el coordinador). La cifra baja
 * desde 2.271, así que el techo baja con ella.
 * Bajarlo es la direccion esperada; subirlo exige una decision explicita en el commit.
 *
 * Quinto tramo (18/11, Módulo 36): las superficies de sinergia entran sin deuda nueva y
 * los avisos de despacho L1/SAT consumen los tokens de aviso; el contador baja a **2.242**
 * y el techo lo acompaña.
 *
 * Sexto tramo (01/12, Módulo 40): las etiquetas de desgaste, sus dictámenes y las
 * fuentes de lectura entran por token (`var(--color-…)`) y el componente móvil del
 * contador deja de declarar geometría en línea; el contador baja a **2.179** y el
 * techo lo acompaña.
 *
 * Séptimo tramo (15/12, Módulo 44 · T-EC-06): la superficie «Triaje y Avisos» migra
 * sus banners, KPIs, filas y acciones a tokens CSS (`var(--color-…)`) y deja 0 hex
 * en la superficie; el contador baja a **2.059** y el techo lo acompaña.
 *
 * Octavo tramo (16/12, Módulo 45 · T-M45-07): los 8 subcomponentes de Coordinación y
 * gráficas (`CoordinatorIncidentDetailModal`, `CoordinatorSparePartsAnalyticsTab`,
 * `CoordinatorSparePartsTab`, `AuditLogViewer`, `MetricBreakdownTable`, `MetricCards`,
 * `ExecutiveReportModal` y `CoordinatorDashboardView`) migran a tokens CSS sin
 * fallbacks hex; el contador baja a **903** y el techo lo acompaña.
 *
 * Noveno tramo (17/12, Módulo 46 · T-M46-05): los 3 últimos componentes con deuda
 * hex del Portal de Sede (`IncidentReportModal`, `ImagePreview` y `ReopenTicketModal`)
 * migran a tokens CSS y dejan los 12 archivos exclusivos de la sede en 0 hex; el
 * contador baja a **531** y el techo lo acompaña.
 *
 * Décimo tramo (18/12, Módulo 47 · T-M47-06): `TechnicianRouteMapModal` resuelve sus
 * 5 tonos de parada desde `--color-chart-*` vía `getComputedStyle` y deja el mapa SVG
 * en 0 hex y 0 emojis; el contador baja a **48** y el techo lo acompaña.
 *
 * Undécimo tramo (21/12, Módulo 49 · T-M49-06): los 6 archivos públicos del canal
 * ciudadano (`QrReportView`, `QrRefundRequestBlock`, `QrSanitaryQuarantineModal`,
 * `QrSeasonalPauseNotice`, `QrInactiveMachineNotice` y `PublicRefundTrackingView`)
 * migran a tokens CSS y `<VgIcon>` y quedan en 0 hex, con la guarda
 * `PublicViewsZeroEmojiGuardTest`; el único literal restante es el `color_hex` de
 * usuario de `OperationalZoneManagementTab.js` (dato, no deuda), el contador baja
 * a **1** y el techo lo acompaña.
 *
 * Duodécimo y último tramo (22/12, Módulo 50 · T-M50-06): la consolidación cierra
 * el contador en **1** literal JS (solo `DEFAULT_ZONE_COLOR = '#3e5673'`, dato y no
 * deuda) con `CEILING = 1`; el trinquete vigila además `0` hex fuera de `:root` en
 * `design-tokens.css` y `styles.css`, la ausencia de rojos Tailwind en
 * `public/index.html` y la sincronía exacta con el acta de triaje §6 (`QA-8`).
 */
const CEILING = 1;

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
 * Quita los comentarios CSS de bloque antes de escanear literales hex.
 *
 * @param {string} source
 * @returns {string}
 */
function stripCssComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ');
}

/**
 * Devuelve el CSS situado fuera de los bloques `:root { ... }` (sin comentarios).
 *
 * @param {string} source
 * @returns {string}
 */
function extractCssOutsideRoot(source) {
  const css = stripCssComments(source);
  const rootPattern = /:root\b\s*\{/g;
  let output = '';
  let lastIndex = 0;
  let match;

  while ((match = rootPattern.exec(css)) !== null) {
    output += css.slice(lastIndex, match.index);
    let cursor = match.index + match[0].length - 1;
    let depth = 0;
    for (; cursor < css.length; cursor++) {
      if (css[cursor] === '{') depth++;
      else if (css[cursor] === '}') {
        depth--;
        if (depth === 0) {
          cursor++;
          break;
        }
      }
    }
    lastIndex = cursor;
    rootPattern.lastIndex = cursor;
  }

  output += css.slice(lastIndex);
  return output;
}

/**
 * @param {string} source
 * @returns {string[]} rojos Tailwind heredados presentes en el HTML (en minúsculas)
 */
function findForbiddenHtmlReds(source) {
  const lower = source.toLowerCase();
  return TABOO_HTML_REDS.filter((hex) => lower.includes(hex));
}

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - Design token debt ratchet');
console.log('======================================================================\n');

/** @returns {{total: number, perFile: Record<string, number>}} */
function countHardcodedColors(directory) {
  const perFile = {};
  let total = 0;

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === EXCLUDED_DIR) {
        continue;
      }
      const nested = countHardcodedColors(fullPath);
      total += nested.total;
      Object.assign(perFile, nested.perFile);
      continue;
    }

    if (!entry.name.endsWith('.js')) {
      continue;
    }

    const matches = readFileSync(fullPath, 'utf8').match(HEX_PATTERN);
    if (matches && matches.length > 0) {
      perFile[fullPath] = matches.length;
      total += matches.length;
    }
  }

  return { total, perFile };
}

const { total, perFile } = countHardcodedColors(ROOT);
const filesAffected = Object.keys(perFile).length;

console.log(`  Contador actual: ${total} literales hex en ${filesAffected} ficheros JS (techo ${CEILING}).\n`);

const ceilingFileAbsolute = join(PROJECT_ROOT, JS_CEILING_RELATIVE);
const ceilingFileSource = readFileSync(ceilingFileAbsolute, 'utf8');

assert(
  '1.1 El escáner encuentra literales hex en el frontend (no está roto ni vacío)',
  total > 0 && filesAffected > 0,
  `total=${total}, ficheros=${filesAffected}`
);

assert(
  `1.2 La deuda de colores hardcodeados no supera el techo congelado (${CEILING})`,
  total <= CEILING,
  `contador=${total} > techo=${CEILING}. Usa var(--color-...) en el componente nuevo o baja el contador; subir el techo exige justificarlo en el commit.`
);

assert(
  "1.3 El único literal hex JS permitido es DEFAULT_ZONE_COLOR = '#3e5673' en OperationalZoneManagementTab.js",
  total === 1
    && filesAffected === 1
    && perFile[ceilingFileAbsolute] === 1
    && ceilingFileSource.includes(JS_DEFAULT_ZONE_COLOR)
    && !ceilingFileSource.includes("'#2560ff'"),
  `total=${total}, ficheros=${Object.keys(perFile).join(', ')}`
);

// El acta declara la cifra congelada y el cierre M50 en §6. Se normaliza el separador de
// millar para que la comprobación sobreviva a cualquier configuración regional del intérprete.
const triageContent = readFileSync(TRIAGE_DOC, 'utf8');
const triageNormalized = triageContent.replace(/\./g, '');
assert(
  '1.4 El techo JS y el cierre M50 coinciden con la cifra congelada en el acta de triaje §6 (QA-8)',
  triageNormalized.includes(`CEILING = ${CEILING}`)
    && triageContent.includes('Módulo 50 · T-M50-06')
    && triageContent.includes('DEFAULT_ZONE_COLOR')
    && triageContent.includes("'#3e5673'")
    && triageContent.includes('hex fuera de `:root`')
    && triageContent.includes('rojos Tailwind')
    && triageContent.includes('GlobalUiZeroEmojiGuardTest.mjs'),
  'El acta §6 debe declarar CEILING = 1, el cierre Módulo 50 · T-M50-06, DEFAULT_ZONE_COLOR \'#3e5673\', 0 hex fuera de `:root`, rojos Tailwind y GlobalUiZeroEmojiGuardTest.mjs.'
);

console.log('\n  Componentes con más deuda (candidatos naturales al refactor por tokens):');
for (const [file, count] of Object.entries(perFile).sort((a, b) => b[1] - a[1]).slice(0, 5)) {
  console.log(`    ${String(count).padStart(4)} ${file.replace(PROJECT_ROOT, '').replace(/\\/g, '/')}`);
}

// ─── 2. Deuda cromática cero CSS fuera de :root ─────────────────────────────
console.log('\n--- 2. Deuda cromática cero CSS fuera de :root (design-tokens.css y styles.css) ---\n');

const designTokensCss = readFileSync(DESIGN_TOKENS_CSS, 'utf8');
const designTokensStripped = stripCssComments(designTokensCss);
const designTokensOutsideHex = extractCssOutsideRoot(designTokensCss).match(HEX_PATTERN) || [];

assert(
  '2.1 design-tokens.css declara :root y conserva 0 literales hex fuera de :root (ignorando comentarios)',
  /:root\s*\{/.test(designTokensStripped) && designTokensOutsideHex.length === 0,
  `hex fuera de :root=${designTokensOutsideHex.length}: ${[...new Set(designTokensOutsideHex)].slice(0, 6).join(', ')}`
);

const stylesCss = readFileSync(STYLES_CSS, 'utf8');
const stylesOutsideHex = extractCssOutsideRoot(stylesCss).match(HEX_PATTERN) || [];

assert(
  '2.2 styles.css conserva 0 literales hex fuera de :root (ignorando comentarios)',
  stylesOutsideHex.length === 0,
  `hex fuera de :root=${stylesOutsideHex.length}: ${[...new Set(stylesOutsideHex)].slice(0, 6).join(', ')}`
);

const syntheticOutsideHex = extractCssOutsideRoot(
  ':root { --color-demo: #ffffff; }\n/* #fff5f5 */\n.demo { color: #123456; border-color: #abcdef; }'
).match(HEX_PATTERN) || [];
const syntheticInsideOnly = extractCssOutsideRoot(
  ':root { --color-demo: #ffffff; }\n.demo { color: var(--color-demo); }'
).match(HEX_PATTERN) || [];

assert(
  '2.3 El detector CSS acepta hex dentro de :root y en comentarios, y detecta los hex fuera de :root',
  syntheticOutsideHex.length === 2
    && syntheticOutsideHex.includes('#123456')
    && syntheticOutsideHex.includes('#abcdef')
    && syntheticInsideOnly.length === 0,
  `fuera=${JSON.stringify(syntheticOutsideHex)} dentro=${JSON.stringify(syntheticInsideOnly)}`
);

// ─── 3. Fallback de error de public/index.html ──────────────────────────────
console.log('\n--- 3. Fallback de error de public/index.html sin rojos Tailwind ---\n');

const indexHtml = readFileSync(INDEX_HTML, 'utf8');
const lingeringReds = findForbiddenHtmlReds(indexHtml);

assert(
  '3.1 public/index.html no contiene los rojos Tailwind heredados (#fff5f5, #feb2b2, #9b2c2c, #fee2e2)',
  lingeringReds.length === 0,
  `rojos presentes: ${lingeringReds.join(', ')}`
);

const syntheticReds = findForbiddenHtmlReds(
  '<body style="background: #FFF5F5; border: 1px solid #feb2b2; color: #9b2c2c;"><pre>#fee2e2</pre></body>'
);

assert(
  '3.2 El detector HTML identifica los 4 rojos Tailwind en una muestra sintética',
  TABOO_HTML_REDS.every((hex) => syntheticReds.includes(hex)),
  `detectados=${syntheticReds.join(', ')}`
);

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);

if (failures === 0) {
  console.log(' RESULTADO: 100% EN VERDE. DEUDA DE TOKENS CONGELADA.');
  console.log('======================================================================');
  process.exit(0);
}

console.log(' RESULTADO: FALLO EN LA CONGELACIÓN DE LA DEUDA DE TOKENS.');
console.log('======================================================================');
process.exit(1);
