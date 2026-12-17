/**
 * VendGuard - Chart theme helper unit tests (ChartThemeTest.mjs)
 *
 * Certifies the public API of public/assets/js/utils/ChartTheme.js (Module 45,
 * T-M45-02: RF-01.2, RNF-02, D2, C3, Q3):
 *   - resolveCssToken reads computed CSS custom properties and is SSR/Node safe.
 *   - getChartThemeTokens returns a frozen map of the seven chart series tokens
 *     plus inks, hairlines, surface card and body font, all resolved from CSS.
 *   - Tooltip, axis and legend builders return the light «Estudio Cálido»
 *     configuration and merge caller overrides (callbacks included).
 *   - destroyChartSafe stops and destroys instances without leaking exceptions.
 *   - The helper never embeds hex or rgb() colors and has no external imports.
 *
 * Dogma Vanilla: Node.js native ESM, zero external dependencies, zero network.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import * as ChartTheme from '../../public/assets/js/utils/ChartTheme.js';

const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const HELPER_PATH = fileURLToPath(new URL('../../public/assets/js/utils/ChartTheme.js', import.meta.url));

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
console.log(' VendGuard: Frontend Test Suite - ChartTheme.js (T-M45-02 / Q3)');
console.log('======================================================================\n');

// Synthetic CSS values keep the test independent from hex literals.
const CSS_VARIABLES = Object.freeze({
  '--color-chart-slate': 'slate-series',
  '--color-chart-sage': 'sage-series',
  '--color-chart-ochre': 'ochre-series',
  '--color-chart-lavender': 'lavender-series',
  '--color-chart-crimson': 'crimson-series',
  '--color-chart-neutral': 'neutral-series',
  '--color-chart-line': 'line-series',
  '--color-ink': 'ink-primary',
  '--color-ink-secondary': 'ink-secondary-value',
  '--color-ink-muted': 'ink-muted-value',
  '--color-hairline': 'hairline-value',
  '--color-hairline-soft': 'hairline-soft-value',
  '--color-surface-card': 'surface-card-value',
  '--font-body': 'Inter, sans-serif'
});

const EXPECTED_TOKEN_KEYS = [
  'slate',
  'sage',
  'ochre',
  'lavender',
  'crimson',
  'neutral',
  'line',
  'ink',
  'inkSecondary',
  'inkMuted',
  'hairline',
  'hairlineSoft',
  'surfaceCard',
  'fontBody'
];

let computedStyleCalls = 0;

function installStyleMock(overrides = {}) {
  globalThis.document = { documentElement: { id: 'document-root' } };
  globalThis.getComputedStyle = (element) => {
    computedStyleCalls++;
    return {
      getPropertyValue(name) {
        if (Object.prototype.hasOwnProperty.call(overrides, name)) {
          return overrides[name];
        }
        return CSS_VARIABLES[name] ?? '';
      }
    };
  };
}

function uninstallStyleMock() {
  delete globalThis.document;
  delete globalThis.getComputedStyle;
}

// ─── Group 1: Public API and Node/SSR safety ─────────────────────────────────
console.log('--- Group 1: Public API and Node/SSR safety ---');

const EXPECTED_EXPORTS = [
  'buildChartAxisOptions',
  'buildChartLegendOptions',
  'buildChartTooltipOptions',
  'destroyChartSafe',
  'getChartThemeTokens',
  'resolveCssToken'
];

assert(
  '1.1 The helper exports exactly the six public functions of the contract',
  JSON.stringify(Object.keys(ChartTheme).sort()) === JSON.stringify(EXPECTED_EXPORTS)
    && EXPECTED_EXPORTS.every((name) => typeof ChartTheme[name] === 'function'),
  `exports: ${Object.keys(ChartTheme).sort().join(', ')}`
);

assert(
  '1.2 resolveCssToken is safe without window or document and returns the empty fallback',
  ChartTheme.resolveCssToken('--color-chart-slate') === ''
);

assert(
  '1.3 resolveCssToken returns the provided fallback when the DOM is unavailable',
  ChartTheme.resolveCssToken('--color-chart-slate', 'fallback-token') === 'fallback-token'
);

assert(
  '1.4 resolveCssToken rejects invalid token names without touching the DOM',
  ChartTheme.resolveCssToken('', 'empty-name') === 'empty-name'
    && ChartTheme.resolveCssToken(null, 'null-name') === 'null-name'
    && ChartTheme.resolveCssToken(42, 'number-name') === 'number-name'
);

const nodeTokens = ChartTheme.getChartThemeTokens();
assert(
  '1.5 getChartThemeTokens works in Node, returns a frozen object and declares all keys',
  Object.isFrozen(nodeTokens)
    && JSON.stringify(Object.keys(nodeTokens)) === JSON.stringify(EXPECTED_TOKEN_KEYS)
    && EXPECTED_TOKEN_KEYS.every((key) => nodeTokens[key] === '')
);

// ─── Group 2: Token resolution from computed CSS ─────────────────────────────
console.log('\n--- Group 2: Token resolution from computed CSS ---');

computedStyleCalls = 0;
installStyleMock({ '--color-chart-slate': '  padded-slate  ', '--color-chart-sage': '' });
assert(
  '2.1 resolveCssToken trims the computed value and reads document.documentElement',
  ChartTheme.resolveCssToken('--color-chart-slate') === 'padded-slate'
    && computedStyleCalls === 1
);

assert(
  '2.2 resolveCssToken falls back when the computed property is empty',
  ChartTheme.resolveCssToken('--color-chart-sage', 'missing-fallback') === 'missing-fallback'
);

uninstallStyleMock();

installStyleMock();
const tokens = ChartTheme.getChartThemeTokens();

assert(
  '2.3 getChartThemeTokens returns a frozen object with the 14 contract keys',
  Object.isFrozen(tokens)
    && JSON.stringify(Object.keys(tokens)) === JSON.stringify(EXPECTED_TOKEN_KEYS),
  `keys: ${Object.keys(tokens).join(', ')}`
);

assert(
  '2.4 The seven chart series tokens resolve from --color-chart-* variables',
  tokens.slate === CSS_VARIABLES['--color-chart-slate']
    && tokens.sage === CSS_VARIABLES['--color-chart-sage']
    && tokens.ochre === CSS_VARIABLES['--color-chart-ochre']
    && tokens.lavender === CSS_VARIABLES['--color-chart-lavender']
    && tokens.crimson === CSS_VARIABLES['--color-chart-crimson']
    && tokens.neutral === CSS_VARIABLES['--color-chart-neutral']
    && tokens.line === CSS_VARIABLES['--color-chart-line']
);

assert(
  '2.5 Ink, hairline, surface and font tokens resolve from their design tokens',
  tokens.ink === CSS_VARIABLES['--color-ink']
    && tokens.inkSecondary === CSS_VARIABLES['--color-ink-secondary']
    && tokens.inkMuted === CSS_VARIABLES['--color-ink-muted']
    && tokens.hairline === CSS_VARIABLES['--color-hairline']
    && tokens.hairlineSoft === CSS_VARIABLES['--color-hairline-soft']
    && tokens.surfaceCard === CSS_VARIABLES['--color-surface-card']
    && tokens.fontBody === CSS_VARIABLES['--font-body']
);

installStyleMock({ '--font-body': '' });
const tokensWithoutFont = ChartTheme.getChartThemeTokens();
assert(
  '2.6 Missing CSS tokens resolve to empty strings, never to hardcoded JS colors',
  tokensWithoutFont.fontBody === '' && tokensWithoutFont.slate === CSS_VARIABLES['--color-chart-slate']
);

// ─── Group 3: Light «Estudio Cálido» tooltip options ─────────────────────────
console.log('\n--- Group 3: Light «Estudio Cálido» tooltip options ---');

installStyleMock();
const tooltip = ChartTheme.buildChartTooltipOptions();

assert(
  '3.1 Tooltip paints a light card with hairline border, soft radius and compact padding',
  tooltip.backgroundColor === tokens.surfaceCard
    && tooltip.borderColor === tokens.hairlineSoft
    && tooltip.borderWidth === 1
    && tooltip.cornerRadius === 8
    && tooltip.padding === 10
);

assert(
  '3.2 Tooltip title and body use accessible inks and the body font at 12px',
  tooltip.titleColor === tokens.ink
    && tooltip.bodyColor === tokens.inkSecondary
    && tooltip.titleFont.family === tokens.fontBody
    && tooltip.bodyFont.family === tokens.fontBody
    && tooltip.titleFont.size === 12
    && tooltip.bodyFont.size === 12
);

const labelCallback = (context) => String(context.raw);
const tooltipWithCallbacks = ChartTheme.buildChartTooltipOptions({
  padding: 14,
  callbacks: { label: labelCallback, title: () => 'title' }
});

assert(
  '3.3 Tooltip overrides merge shallowly and preserve caller callbacks',
  tooltipWithCallbacks.padding === 14
    && tooltipWithCallbacks.callbacks.label === labelCallback
    && tooltipWithCallbacks.callbacks.title() === 'title'
    && tooltipWithCallbacks.backgroundColor === tokens.surfaceCard
    && tooltipWithCallbacks.titleFont.family === tokens.fontBody
);

uninstallStyleMock();
const tooltipWithoutCss = ChartTheme.buildChartTooltipOptions();
assert(
  '3.4 Tooltip builder is safe without CSS (empty colors, no exception)',
  tooltipWithoutCss.backgroundColor === ''
    && tooltipWithoutCss.titleFont.family === ''
    && tooltipWithoutCss.borderWidth === 1
);

// ─── Group 4: Clean axis options ─────────────────────────────────────────────
console.log('\n--- Group 4: Clean axis options ---');

installStyleMock();
const axis = ChartTheme.buildChartAxisOptions();

assert(
  '4.1 Axis ticks use ink-muted with the 12px body font and grid uses hairline',
  axis.ticks.color === tokens.inkMuted
    && axis.ticks.font.family === tokens.fontBody
    && axis.ticks.font.size === 12
    && axis.grid.color === tokens.hairline
);

const axisWithOverrides = ChartTheme.buildChartAxisOptions({
  position: 'right',
  beginAtZero: true,
  ticks: { precision: 0, color: 'custom-tick', font: { weight: 600 } },
  grid: { display: false }
});

assert(
  '4.2 Axis overrides merge per level without losing ticks, grid or font defaults',
  axisWithOverrides.position === 'right'
    && axisWithOverrides.beginAtZero === true
    && axisWithOverrides.ticks.precision === 0
    && axisWithOverrides.ticks.color === 'custom-tick'
    && axisWithOverrides.ticks.font.family === tokens.fontBody
    && axisWithOverrides.ticks.font.size === 12
    && axisWithOverrides.ticks.font.weight === 600
    && axisWithOverrides.grid.display === false
    && axisWithOverrides.grid.color === tokens.hairline
);

// ─── Group 5: Legend options ─────────────────────────────────────────────────
console.log('\n--- Group 5: Legend options ---');

const legend = ChartTheme.buildChartLegendOptions();

assert(
  '5.1 Legend uses point style, compact box and secondary ink with 12px body font',
  legend.usePointStyle === true
    && legend.boxWidth === 10
    && legend.color === tokens.inkSecondary
    && legend.font.family === tokens.fontBody
    && legend.font.size === 12
);

const legendWithOverrides = ChartTheme.buildChartLegendOptions({
  boxWidth: 14,
  font: { size: 11 }
});

assert(
  '5.2 Legend overrides merge while preserving point style and font family',
  legendWithOverrides.usePointStyle === true
    && legendWithOverrides.boxWidth === 14
    && legendWithOverrides.color === tokens.inkSecondary
    && legendWithOverrides.font.family === tokens.fontBody
    && legendWithOverrides.font.size === 11
);

// ─── Group 6: Safe Chart.js teardown ─────────────────────────────────────────
console.log('\n--- Group 6: Safe Chart.js teardown ---');

const teardownOrder = [];
const runningChart = {
  stop() { teardownOrder.push('stop'); },
  destroy() { teardownOrder.push('destroy'); }
};
const teardownResult = ChartTheme.destroyChartSafe(runningChart);

assert(
  '6.1 destroyChartSafe calls stop() before destroy() and returns null',
  teardownResult === null
    && JSON.stringify(teardownOrder) === JSON.stringify(['stop', 'destroy'])
);

assert(
  '6.2 destroyChartSafe tolerates null, undefined and primitives',
  ChartTheme.destroyChartSafe(null) === null
    && ChartTheme.destroyChartSafe(undefined) === null
    && ChartTheme.destroyChartSafe('chart') === null
    && ChartTheme.destroyChartSafe(0) === null
);

const destroyOnlyOrder = [];
assert(
  '6.3 destroyChartSafe handles instances missing stop() or destroy()',
  ChartTheme.destroyChartSafe({ destroy() { destroyOnlyOrder.push('destroy'); } }) === null
    && JSON.stringify(destroyOnlyOrder) === JSON.stringify(['destroy'])
    && ChartTheme.destroyChartSafe({ stop() {} }) === null
    && ChartTheme.destroyChartSafe({}) === null
);

const throwingOrder = [];
let teardownThrew = false;
let throwingResult = 'not-called';
try {
  throwingResult = ChartTheme.destroyChartSafe({
    stop() {
      throwingOrder.push('stop');
      throw new Error('stop failed');
    },
    destroy() {
      throwingOrder.push('destroy');
      throw new Error('destroy failed');
    }
  });
} catch (error) {
  teardownThrew = true;
}

assert(
  '6.4 destroyChartSafe still calls destroy() and swallows teardown exceptions',
  teardownThrew === false
    && throwingResult === null
    && JSON.stringify(throwingOrder) === JSON.stringify(['stop', 'destroy'])
);

// ─── Group 7: Source hygiene (Q3, Art. IV) ───────────────────────────────────
console.log('\n--- Group 7: Source hygiene (Q3, Art. IV) ---');

const helperSource = readFileSync(HELPER_PATH, 'utf8');

assert(
  '7.1 ChartTheme.js contains no hex color literals',
  !/#[0-9a-fA-F]{3,8}\b/.test(helperSource)
);

assert(
  '7.2 ChartTheme.js contains no rgb()/rgba() color declarations',
  !/rgba?\s*\(/i.test(helperSource)
);

assert(
  '7.3 ChartTheme.js is a pure ES module with no imports or require() calls',
  !/^\s*import\s/m.test(helperSource)
    && !/\brequire\s*\(/.test(helperSource)
    && !/from\s+['"](?!\.\.?\/)/.test(helperSource)
);

uninstallStyleMock();

console.log(`\n${PROJECT_ROOT ? '' : ''}======================================================================`);
console.log(` Total Assertions: ${assertions} | Passed: ${assertions - failures} | Failed: ${failures}`);

if (failures === 0) {
  console.log(' RESULT: 100% IN GREEN. CHART THEME HELPER CERTIFIED.');
  console.log('======================================================================\n');
  process.exit(0);
}

console.error(` RESULT: FAILED IN ${failures} ASSERTIONS.`);
console.log('======================================================================\n');
process.exit(1);
