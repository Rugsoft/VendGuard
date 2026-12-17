/**
 * VendGuard - ChartTheme Utility (ChartTheme.js)
 *
 * Single source of truth for the Chart.js visual theme (Module 45, T-M45-02:
 * RF-01.2, RNF-02, D2, C3, Q3). Colors are never duplicated in JavaScript:
 * every value is read at call time from the CSS custom properties declared in
 * public/assets/css/design-tokens.css through getComputedStyle.
 *
 * SSR/Node safety: every reader fails soft to an empty string (or the caller's
 * fallback) when document or getComputedStyle are unavailable.
 *
 * Dogma Vanilla: pure ES module, zero dependencies, zero hex colors.
 */

const TOKEN_BY_NAME = Object.freeze({
  slate: '--color-chart-slate',
  sage: '--color-chart-sage',
  ochre: '--color-chart-ochre',
  lavender: '--color-chart-lavender',
  crimson: '--color-chart-crimson',
  neutral: '--color-chart-neutral',
  line: '--color-chart-line',
  ink: '--color-ink',
  inkSecondary: '--color-ink-secondary',
  inkMuted: '--color-ink-muted',
  hairline: '--color-hairline',
  hairlineSoft: '--color-hairline-soft',
  surfaceCard: '--color-surface-card',
  fontBody: '--font-body'
});

const CHART_FONT_SIZE = 12;

/**
 * Resolves one computed CSS custom property from the document root.
 * Returns the fallback when the DOM is unavailable or the variable is empty.
 *
 * @param {string} tokenName CSS custom property, e.g. '--color-chart-slate'.
 * @param {string} [fallback=''] Value returned when the token cannot be read.
 * @returns {string}
 */
export function resolveCssToken(tokenName, fallback = '') {
  if (typeof tokenName !== 'string' || tokenName.trim() === '') {
    return fallback;
  }

  const scope = typeof globalThis !== 'undefined' ? globalThis : null;
  const root = scope?.document?.documentElement;
  const computeStyle = scope?.getComputedStyle;

  if (!root || typeof computeStyle !== 'function') {
    return fallback;
  }

  try {
    const rawValue = computeStyle.call(scope, root).getPropertyValue(tokenName.trim());
    const value = typeof rawValue === 'string' ? rawValue.trim() : '';
    return value || fallback;
  } catch (error) {
    return fallback;
  }
}

/**
 * Returns the frozen design-token map consumed by every Chart.js surface.
 * Values are resolved from CSS on each call so theme changes stay live.
 *
 * @returns {Readonly<Record<string, string>>}
 */
export function getChartThemeTokens() {
  const tokens = {};

  for (const [key, cssVariable] of Object.entries(TOKEN_BY_NAME)) {
    tokens[key] = resolveCssToken(cssVariable);
  }

  return Object.freeze(tokens);
}

/**
 * Builds the light «Estudio Cálido» tooltip configuration.
 * Caller overrides (including Chart.js callbacks) are preserved.
 *
 * @param {Record<string, unknown>} [overrides={}]
 * @returns {Record<string, unknown>}
 */
export function buildChartTooltipOptions(overrides = {}) {
  const tokens = getChartThemeTokens();
  const safeOverrides = overrides && typeof overrides === 'object' ? overrides : {};

  return {
    backgroundColor: tokens.surfaceCard,
    borderColor: tokens.hairlineSoft,
    borderWidth: 1,
    cornerRadius: 8,
    padding: 10,
    titleColor: tokens.ink,
    bodyColor: tokens.inkSecondary,
    titleFont: { family: tokens.fontBody, size: CHART_FONT_SIZE },
    bodyFont: { family: tokens.fontBody, size: CHART_FONT_SIZE },
    ...safeOverrides
  };
}

/**
 * Builds clean axis defaults: ink-muted ticks, hairline grid and body font.
 * Nested overrides merge per level without dropping the base defaults.
 *
 * @param {Record<string, any>} [overrides={}]
 * @returns {Record<string, any>}
 */
export function buildChartAxisOptions(overrides = {}) {
  const tokens = getChartThemeTokens();
  const safeOverrides = overrides && typeof overrides === 'object' ? overrides : {};
  const overrideTicks = safeOverrides.ticks && typeof safeOverrides.ticks === 'object'
    ? safeOverrides.ticks
    : {};
  const overrideGrid = safeOverrides.grid && typeof safeOverrides.grid === 'object'
    ? safeOverrides.grid
    : {};
  const overrideFont = overrideTicks.font && typeof overrideTicks.font === 'object'
    ? overrideTicks.font
    : {};

  return {
    ...safeOverrides,
    ticks: {
      color: tokens.inkMuted,
      ...overrideTicks,
      font: {
        family: tokens.fontBody,
        size: CHART_FONT_SIZE,
        ...overrideFont
      }
    },
    grid: {
      color: tokens.hairline,
      ...overrideGrid
    }
  };
}

/**
 * Builds the legend labels configuration: point style, compact box, secondary
 * ink and body font. Designed to be spread inside plugins.legend.labels.
 *
 * @param {Record<string, any>} [overrides={}]
 * @returns {Record<string, any>}
 */
export function buildChartLegendOptions(overrides = {}) {
  const tokens = getChartThemeTokens();
  const safeOverrides = overrides && typeof overrides === 'object' ? overrides : {};
  const overrideFont = safeOverrides.font && typeof safeOverrides.font === 'object'
    ? safeOverrides.font
    : {};

  return {
    usePointStyle: true,
    boxWidth: 10,
    color: tokens.inkSecondary,
    ...safeOverrides,
    font: {
      family: tokens.fontBody,
      size: CHART_FONT_SIZE,
      ...overrideFont
    }
  };
}

/**
 * Stops and destroys a Chart.js instance without ever throwing.
 * Returns null so callers can clear their instance reference in one step.
 *
 * @param {object|null|undefined} chartInstance
 * @returns {null}
 */
export function destroyChartSafe(chartInstance) {
  if (chartInstance === null || typeof chartInstance !== 'object') {
    return null;
  }

  try {
    if (typeof chartInstance.stop === 'function') {
      chartInstance.stop();
    }
  } catch (error) {
    // A live animation may already point at a detached canvas; destroy still runs.
  }

  try {
    if (typeof chartInstance.destroy === 'function') {
      chartInstance.destroy();
    }
  } catch (error) {
    // A fast tab switch can tear down the canvas before Chart.js finishes.
  }

  return null;
}
