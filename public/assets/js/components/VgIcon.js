/**
 * VendGuard - VgIcon (VgIcon.js)
 *
 * Native monochrome line-icon catalog for «Estudio Cálido» (M44, T-EC-02).
 * Satisfies RF-01.3, RNF-02, D2 and Art. IV:
 * - Self-contained Vue 3 Options API component (native ES module, zero imports or builds).
 * - 24x24 viewBox, 1.5 stroke width, currentColor stroke, decorative (`aria-hidden="true"`).
 * - Sizes: sm 15 px, md 18 px, lg 20 px.
 * - Zero hex literals and zero emojis.
 *
 * The catalog stores path data only; the template renders the icons with native SVG
 * `<path>` elements, so no raw markup injection is needed.
 */

export const VG_ICON_SIZES = Object.freeze({
  sm: 15,
  md: 18,
  lg: 20
});

/**
 * Freeze one icon path list.
 *
 * @param {...string} paths
 * @returns {readonly string[]}
 */
function icon(...paths) {
  return Object.freeze(paths);
}

/**
 * Catalog of line icons from the technical contract §3.
 * 26 canonical names (including the aliases `slash` / `x-circle` and
 * `panel-left-close` / `menu`) cover the 25+ required glyphs.
 */
export const VG_ICON_PATHS = Object.freeze({
  'alert-triangle': icon(
    'M10.3 4.2 2.9 17a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z',
    'M12 9v4',
    'M12 17h.01'
  ),
  map: icon(
    'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z',
    'M9 4v14',
    'M15 6v14'
  ),
  'rotate-ccw': icon(
    'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8',
    'M3 3v5h5'
  ),
  'shield-check': icon(
    'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z',
    'm9 12 2 2 4-4'
  ),
  'layout-grid': icon(
    'M4 4h6v6H4z',
    'M14 4h6v6h-6z',
    'M4 14h6v6H4z',
    'M14 14h6v6h-6z'
  ),
  truck: icon(
    'M3 6h11v10H3z',
    'M14 9h4l3 3v4h-7z',
    'M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
    'M18 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'
  ),
  wrench: icon(
    'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z'
  ),
  'bar-chart': icon(
    'M4 4v16h16',
    'M8 16v-5',
    'M12 16V8',
    'M16 16v-3'
  ),
  'trending-up': icon(
    'm3 17 6-6 4 4 8-8',
    'M15 7h6v6'
  ),
  building: icon(
    'M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16',
    'M16 9h2a2 2 0 0 1 2 2v10',
    'M2 21h20',
    'M7 7h2v2H7z',
    'M11 7h2v2h-2z',
    'M7 12h2v2H7z',
    'M11 12h2v2h-2z',
    'M9 21v-4h3v4'
  ),
  'calendar-off': icon(
    'M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z',
    'M8 3v4',
    'M16 3v4',
    'M4 10h16',
    'm3 3 18 18'
  ),
  bell: icon(
    'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9',
    'M10.3 21a1.94 1.94 0 0 0 3.4 0'
  ),
  'book-open': icon(
    'M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z',
    'M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z'
  ),
  'log-out': icon(
    'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4',
    'm16 17 5-5-5-5',
    'M21 12H9'
  ),
  search: icon(
    'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z',
    'm21 21-4.3-4.3'
  ),
  'message-square': icon(
    'M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'
  ),
  eye: icon(
    'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z',
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'
  ),
  'qr-code': icon(
    'M4 4h6v6H4z',
    'M14 4h6v6h-6z',
    'M4 14h6v6H4z',
    'M7 7h.01',
    'M17 7h.01',
    'M7 17h.01',
    'M14 14h2',
    'M18 14h2v2',
    'M14 18h2v2',
    'M18 20h2'
  ),
  play: icon(
    'M7 4.5v15l12-7.5-12-7.5Z'
  ),
  slash: icon(
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
    'm5.6 5.6 12.8 12.8'
  ),
  'x-circle': icon(
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
    'm15 9-6 6',
    'm9 9 6 6'
  ),
  'pause-circle': icon(
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
    'M10 9v6',
    'M14 9v6'
  ),
  'shopping-bag': icon(
    'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z',
    'M3 6h18',
    'M16 10a4 4 0 0 1-8 0'
  ),
  user: icon(
    'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2',
    'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z'
  ),
  'panel-left-close': icon(
    'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
    'M9 3v18',
    'm16 15-3-3 3-3'
  ),
  menu: icon(
    'M4 6h16',
    'M4 12h16',
    'M4 18h16'
  )
});

export const VG_ICON_NAMES = Object.freeze(Object.keys(VG_ICON_PATHS));

/**
 * Neutral fallback for unknown icon names: never throws and never leaves an empty glyph.
 */
const FALLBACK_PATHS = Object.freeze([
  'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
  'M12 8v5',
  'M12 16h.01'
]);

export const VgIcon = {
  name: 'VgIcon',

  props: {
    /**
     * Icon name from the catalog (kebab-case, e.g. 'alert-triangle').
     */
    name: {
      type: String,
      required: true
    },
    /**
     * Pixel size: 'sm' (15), 'md' (18) or 'lg' (20).
     */
    size: {
      type: String,
      default: 'md',
      validator(value) {
        return Object.prototype.hasOwnProperty.call(VG_ICON_SIZES, value);
      }
    }
  },

  computed: {
    /**
     * Known name preserved as-is; unknown names resolve to 'unknown'.
     */
    resolvedName() {
      return Object.prototype.hasOwnProperty.call(VG_ICON_PATHS, this.name) ? this.name : 'unknown';
    },

    /**
     * Path data list for the requested icon, or the neutral fallback.
     */
    paths() {
      return VG_ICON_PATHS[this.name] || FALLBACK_PATHS;
    },

    /**
     * Pixel width and height for the resolved size.
     */
    pixelSize() {
      return VG_ICON_SIZES[this.size] || VG_ICON_SIZES.md;
    }
  },

  template: `
    <svg
      class="vg-icon"
      :class="'vg-icon--' + resolvedName"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
      :width="pixelSize"
      :height="pixelSize"
    >
      <path v-for="(d, index) in paths" :key="index" :d="d" />
    </svg>
  `
};

export default VgIcon;
