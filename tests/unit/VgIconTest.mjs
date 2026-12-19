/**
 * VendGuard - VgIconTest (T-EC-02 M44 Wave 1 · T-M45-03 M45 Wave 1b · T-M46-01 M46 · T-M47-01 M47)
 *
 * Certifies the native SVG line icon catalog (`public/assets/js/components/VgIcon.js`)
 * with its 66 consolidated names: the 26 M44 icons preserved intact, the 33
 * semantic icons added in M45, the 2 icons appended in M46 and the 5 icons
 * appended in M47 (contract §3).
 * without a browser, network or external dependencies:
 *
 * 1. Module contract: Vue 3 ESM component with `name` and `size` props, default export,
 *    zero imports, zero hex literals, zero emojis and no `v-html`.
 * 2. Catalog contract (spec §3): every catalogued icon name exists, is unique and has
 *    non-empty, syntactically valid SVG path data.
 * 3. Rendering contract: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
 *    stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">`,
 *    with pixel sizes `sm` 15, `md` 18, `lg` 20 and paths rendered through a `v-for`.
 * 4. Fail-safe behavior for unknown names and unknown sizes (fallback, never throws).
 *
 * Dogma Vanilla: Node.js native ESM, zero external dependencies, zero network.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SOURCE_PATH = fileURLToPath(new URL('../../public/assets/js/components/VgIcon.js', import.meta.url));
const SOURCE = readFileSync(SOURCE_PATH, 'utf8');
const HEX_PATTERN = /#[0-9a-fA-F]{3,8}\b/g;
const EMOJI_PATTERN = /\p{Extended_Pictographic}/u;
const SVG_PATH_PATTERN = /^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\s]+$/;

const {
  VgIcon,
  default: DefaultIcon,
  VG_ICON_NAMES,
  VG_ICON_PATHS,
  VG_ICON_SIZES
} = await import('../../public/assets/js/components/VgIcon.js');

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
console.log(' VendGuard: Frontend Test Suite - VgIcon (T-EC-02 · M44)');
console.log('======================================================================\n');

// ---------------------------------------------------------------------
// GROUP 1: Module contract
// ---------------------------------------------------------------------
console.log('--- Group 1: Module contract ---');

assert('1.1 Exports a Vue 3 ESM component named VgIcon with a template',
  VgIcon && VgIcon.name === 'VgIcon' && typeof VgIcon.template === 'string' && VgIcon.template.length > 0);

assert('1.2 The default export is the same component object',
  DefaultIcon === VgIcon);

assert('1.3 Declares the required String `name` prop',
  VgIcon.props?.name?.type === String && VgIcon.props.name.required === true);

const sizeProp = VgIcon.props?.size;
const sizeValidator = sizeProp?.validator;

assert('1.4 Declares the `size` prop with default `md` and validator for sm/md/lg',
  sizeProp?.type === String
    && sizeProp.default === 'md'
    && typeof sizeValidator === 'function'
    && sizeValidator('sm') === true
    && sizeValidator('md') === true
    && sizeValidator('lg') === true
    && sizeValidator('xl') === false
    && sizeValidator('') === false
    && sizeValidator(null) === false);

assert('1.5 Declares exactly the three contract pixel sizes: sm 15, md 18, lg 20',
  VG_ICON_SIZES?.sm === 15
    && VG_ICON_SIZES?.md === 18
    && VG_ICON_SIZES?.lg === 20
    && Object.keys(VG_ICON_SIZES).length === 3);

assert('1.6 Zero external dependencies (no import, require, script tag or remote URL)',
  !/^\s*import\s/m.test(SOURCE)
    && !SOURCE.includes('require(')
    && !/https?:\/\//i.test(SOURCE)
    && !/<script\b/i.test(SOURCE),
  'VgIcon must be a self-contained native ES module.');

assert('1.7 Zero hex literals in VgIcon.js (design token debt frozen)',
  (SOURCE.match(HEX_PATTERN) || []).length === 0,
  `hex found: ${JSON.stringify(SOURCE.match(HEX_PATTERN))}`);

assert('1.8 Zero emojis in VgIcon.js (M44 Coordination sweep)',
  !EMOJI_PATTERN.test(SOURCE),
  'Icons must be monochrome line SVG, never emojis.');

assert('1.9 No v-html in the template (paths render through native SVG elements)',
  !VgIcon.template.includes('v-html'));

// ---------------------------------------------------------------------
// GROUP 2: Catalog contract (technical contract §3)
// ---------------------------------------------------------------------
console.log('\n--- Group 2: Catalog contract ---');

const M44_ICON_NAMES = [
  'alert-triangle',
  'map',
  'rotate-ccw',
  'shield-check',
  'layout-grid',
  'truck',
  'wrench',
  'bar-chart',
  'trending-up',
  'building',
  'calendar-off',
  'bell',
  'book-open',
  'log-out',
  'search',
  'message-square',
  'eye',
  'qr-code',
  'play',
  'slash',
  'x-circle',
  'pause-circle',
  'shopping-bag',
  'user',
  'panel-left-close',
  'menu'
];

const M45_ICON_NAMES = [
  'check-circle',
  'check',
  'x',
  'plus',
  'pencil',
  'trash',
  'refresh-cw',
  'download',
  'upload',
  'printer',
  'clipboard',
  'file-text',
  'package',
  'snowflake',
  'thermometer',
  'map-pin',
  'calendar',
  'clock',
  'lock',
  'key',
  'settings',
  'filter',
  'users',
  'mail',
  'phone',
  'star',
  'info',
  'ban',
  'zap',
  'coins',
  'globe',
  'camera',
  'warehouse'
];

const M46_ICON_NAMES = [
  'coffee',
  'cup-soda'
];

const M47_ICON_NAMES = [
  'navigation',
  'more-horizontal',
  'square',
  'wifi',
  'wifi-off'
];

const REQUIRED_ICON_NAMES = [...M44_ICON_NAMES, ...M45_ICON_NAMES, ...M46_ICON_NAMES, ...M47_ICON_NAMES];

assert('2.1 Catalog exports every required icon name from contract §3 (66 names: 26 M44 + 33 M45 + 2 M46 + 5 M47)',
  Array.isArray(VG_ICON_NAMES)
    && VG_ICON_NAMES.length === 66
    && REQUIRED_ICON_NAMES.length === 66
    && REQUIRED_ICON_NAMES.every((name) => VG_ICON_NAMES.includes(name)),
  `catalog=${VG_ICON_NAMES?.length ?? 'n/a'} · missing: ${JSON.stringify(REQUIRED_ICON_NAMES.filter((name) => !VG_ICON_NAMES.includes(name)))}`);

assert('2.1b The 26 original M44 icons keep their names and head order (no regression)',
  JSON.stringify(VG_ICON_NAMES.slice(0, M44_ICON_NAMES.length)) === JSON.stringify(M44_ICON_NAMES),
  JSON.stringify(VG_ICON_NAMES.slice(0, M44_ICON_NAMES.length)));

assert('2.1c The 33 semantic M45 icons are present in the catalog',
  M45_ICON_NAMES.every((name) => VG_ICON_NAMES.includes(name)),
  `missing: ${JSON.stringify(M45_ICON_NAMES.filter((name) => !VG_ICON_NAMES.includes(name)))}`);

assert('2.1d The 2 M46 icons (coffee, cup-soda) keep their position before the M47 tail',
  JSON.stringify(VG_ICON_NAMES.slice(-(M46_ICON_NAMES.length + M47_ICON_NAMES.length), -M47_ICON_NAMES.length)) === JSON.stringify(M46_ICON_NAMES),
  JSON.stringify(VG_ICON_NAMES.slice(-(M46_ICON_NAMES.length + M47_ICON_NAMES.length), -M47_ICON_NAMES.length)));

assert('2.1e The 5 M47 icons (navigation, more-horizontal, square, wifi, wifi-off) close the catalog in order',
  JSON.stringify(VG_ICON_NAMES.slice(-M47_ICON_NAMES.length)) === JSON.stringify(M47_ICON_NAMES),
  JSON.stringify(VG_ICON_NAMES.slice(-M47_ICON_NAMES.length)));

assert('2.2 VG_ICON_NAMES mirrors the catalog keys one-to-one',
  JSON.stringify(VG_ICON_NAMES) === JSON.stringify(Object.keys(VG_ICON_PATHS || {})));

assert('2.3 Catalog names are unique kebab-case identifiers',
  new Set(VG_ICON_NAMES).size === VG_ICON_NAMES.length
    && VG_ICON_NAMES.every((name) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)));

assert('2.4 Every icon has at least one non-empty SVG path',
  VG_ICON_NAMES.every((name) => {
    const paths = VG_ICON_PATHS[name];
    return Array.isArray(paths) && paths.length >= 1
      && paths.every((d) => typeof d === 'string' && d.trim().length >= 4);
  }));

assert('2.5 Every path is syntactically valid SVG path data starting with a move command',
  VG_ICON_NAMES.every((name) => VG_ICON_PATHS[name].every((d) => /^[Mm]/.test(d) && SVG_PATH_PATTERN.test(d))),
  JSON.stringify(VG_ICON_NAMES.filter((name) => !VG_ICON_PATHS[name].every((d) => /^[Mm]/.test(d) && SVG_PATH_PATTERN.test(d)))));

assert('2.6 Catalog entries have distinct geometry (no duplicated icon)',
  new Set(VG_ICON_NAMES.map((name) => JSON.stringify(VG_ICON_PATHS[name]))).size === VG_ICON_NAMES.length);

// ---------------------------------------------------------------------
// GROUP 3: Rendering contract
// ---------------------------------------------------------------------
console.log('\n--- Group 3: Rendering contract ---');

const TEMPLATE = VgIcon.template;

assert('3.1 Root SVG declares the 24×24 viewBox, no fill, currentColor stroke and 1.5 stroke width',
  /<svg\b/.test(TEMPLATE)
    && TEMPLATE.includes('viewBox="0 0 24 24"')
    && TEMPLATE.includes('fill="none"')
    && TEMPLATE.includes('stroke="currentColor"')
    && TEMPLATE.includes('stroke-width="1.5"'));

assert('3.2 Root SVG uses round caps and joins and is decorative for assistive tech',
  TEMPLATE.includes('stroke-linecap="round"')
    && TEMPLATE.includes('stroke-linejoin="round"')
    && TEMPLATE.includes('aria-hidden="true"'));

assert('3.3 Width and height bind to the resolved pixel size',
  TEMPLATE.includes(':width="pixelSize"') && TEMPLATE.includes(':height="pixelSize"'));

assert('3.4 Paths render with a v-for over `paths` and a `:d="d"` binding',
  /<path\b[^>]*v-for="\(d, index\) in paths"[^>]*:d="d"/.test(TEMPLATE));

assert('3.5 Root SVG carries the vg-icon class and a modifier bound to the resolved name',
  TEMPLATE.includes('class="vg-icon"')
    && /:class="[^"]*resolvedName/.test(TEMPLATE));

assert('3.6 Template declares no inline hex color and no emoji',
  !/#[0-9a-fA-F]{3,8}\b/.test(TEMPLATE) && !EMOJI_PATTERN.test(TEMPLATE));

// ---------------------------------------------------------------------
// GROUP 4: Computed behavior and fail-safe fallbacks
// ---------------------------------------------------------------------
console.log('\n--- Group 4: Computed behavior and fallbacks ---');

function createIcon(overrides = {}) {
  const instance = { name: 'alert-triangle', size: 'md', ...overrides };
  for (const [key, getter] of Object.entries(VgIcon.computed || {})) {
    Object.defineProperty(instance, key, {
      get: () => getter.call(instance)
    });
  }
  return instance;
}

assert('4.1 resolvedName keeps a known catalog name and paths returns its catalog geometry',
  VG_ICON_NAMES.every((name) => {
    const icon = createIcon({ name });
    return icon.resolvedName === name
      && JSON.stringify(icon.paths) === JSON.stringify(VG_ICON_PATHS[name]);
  }));

assert('4.2 pixelSize resolves sm/md/lg to 15/18/20 pixels',
  createIcon({ size: 'sm' }).pixelSize === 15
    && createIcon({ size: 'md' }).pixelSize === 18
    && createIcon({ size: 'lg' }).pixelSize === 20);

assert('4.3 Unknown size falls back to md (18 px) without throwing',
  createIcon({ size: 'xl' }).pixelSize === 18
    && createIcon({ size: undefined }).pixelSize === 18);

const unknownIcon = createIcon({ name: 'not-a-real-icon' });

assert('4.4 Unknown icon name uses a non-empty fallback and marks resolvedName as unknown',
  unknownIcon.resolvedName === 'unknown'
    && Array.isArray(unknownIcon.paths)
    && unknownIcon.paths.length >= 1
    && unknownIcon.paths.every((d) => /^[Mm]/.test(d) && SVG_PATH_PATTERN.test(d)),
  JSON.stringify(unknownIcon.paths));

assert('4.5 The fallback geometry is not a catalog entry and every catalog entry stays reachable',
  !JSON.stringify(VG_ICON_NAMES.map((name) => JSON.stringify(VG_ICON_PATHS[name]))).includes(JSON.stringify(unknownIcon.paths)));

// ---------------------------------------------------------------------
console.log('\n======================================================================');
console.log(` Total Assertions: ${assertions} | Passed: ${assertions - failures} | Failed: ${failures}`);
if (failures === 0) {
  console.log(' RESULT: 100% IN GREEN. CONDITION T-EC-02 FULFILLED SUCCESSFULLY.');
  console.log('======================================================================\n');
  process.exit(0);
} else {
  console.log(' RESULT: FAILURES DETECTED IN TEST SUITE.');
  console.log('======================================================================\n');
  process.exit(1);
}
