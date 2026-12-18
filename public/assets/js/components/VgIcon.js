/**
 * VendGuard - VgIcon (VgIcon.js)
 *
 * Native monochrome line-icon catalog for «Estudio Cálido» (M44, T-EC-02; M45, T-M45-03).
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
 * The 26 canonical M44 names (including the aliases `slash` / `x-circle` and
 * `panel-left-close` / `menu`) stay intact at the head; M45 (T-M45-03) appends
 * 33 consolidated semantic icons, M46 (T-M46-01) appends `coffee` and
 * `cup-soda`, and M47 (T-M47-01) appends `navigation`, `more-horizontal`,
 * `square`, `wifi` and `wifi-off` for 66 names in total.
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
  ),
  'check-circle': icon(
    'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z',
    'm8.5 12.5 2.5 2.5 4.5-5.5'
  ),
  check: icon('M20 6 9 17l-5-5'),
  x: icon(
    'M18 6 6 18',
    'm6 6 12 12'
  ),
  plus: icon(
    'M12 5v14',
    'M5 12h14'
  ),
  pencil: icon(
    'M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z',
    'm15 5 4 4'
  ),
  trash: icon(
    'M3 6h18',
    'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6',
    'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
    'M10 11v6',
    'M14 11v6'
  ),
  'refresh-cw': icon(
    'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8',
    'M21 3v5h-5',
    'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16',
    'M8 16H3v5'
  ),
  download: icon(
    'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4',
    'm7 10 5 5 5-5',
    'M12 15V3'
  ),
  upload: icon(
    'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4',
    'm17 8-5-5-5 5',
    'M12 3v12'
  ),
  printer: icon(
    'M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2',
    'M6 9V3h12v6',
    'M6 14h12v8H6z'
  ),
  clipboard: icon(
    'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2',
    'M9 2h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z',
    'M8 11h8',
    'M8 15h8'
  ),
  'file-text': icon(
    'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z',
    'M14 2v5h6',
    'M10 9H8',
    'M16 13H8',
    'M16 17H8'
  ),
  package: icon(
    'm7.5 4.27 9 5.15',
    'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z',
    'm3.3 7 8.7 5 8.7-5',
    'M12 22V12'
  ),
  snowflake: icon(
    'M2 12h20',
    'M12 2v20',
    'm20 16-4-4 4-4',
    'm4 8 4 4-4 4',
    'm16 4-4 4-4-4',
    'm8 20 4-4 4 4'
  ),
  thermometer: icon(
    'M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z'
  ),
  'map-pin': icon(
    'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z',
    'M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'
  ),
  calendar: icon(
    'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
    'M8 2v4',
    'M16 2v4',
    'M3 10h18'
  ),
  clock: icon(
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
    'M12 7v5l3 2'
  ),
  lock: icon(
    'M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z',
    'M7 11V7a5 5 0 0 1 10 0v4'
  ),
  key: icon(
    'M8 21a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z',
    'M11.6 12.4 20 4',
    'M16 8l3 3',
    'M19 5l2 2'
  ),
  settings: icon(
    'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z',
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'
  ),
  filter: icon(
    'M22 3H2l8 9.46V19l4 2v-8.54Z'
  ),
  users: icon(
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2',
    'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
    'M22 21v-2a4 4 0 0 0-3-3.87',
    'M16 3.13a4 4 0 0 1 0 7.75'
  ),
  mail: icon(
    'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
    'm22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7'
  ),
  phone: icon(
    'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92Z'
  ),
  star: icon(
    'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01Z'
  ),
  info: icon(
    'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z',
    'M12 16v-4',
    'M12 8h.01'
  ),
  ban: icon(
    'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z',
    'm4.93 4.93 14.14 14.14'
  ),
  zap: icon(
    'M13 2 3 14h9l-1 8 10-12h-9l1-8Z'
  ),
  coins: icon(
    'M9 16a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z',
    'M15 22a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z'
  ),
  globe: icon(
    'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z',
    'M2 12h20',
    'M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z'
  ),
  camera: icon(
    'M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z',
    'M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z'
  ),
  warehouse: icon(
    'M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l8-3.2a2 2 0 0 1 1.48 0l8 3.2A2 2 0 0 1 22 8.35Z',
    'M6 18h12',
    'M6 14h12',
    'M6 10h12'
  ),
  coffee: icon(
    'M17 8h1a4 4 0 0 1 0 8h-1',
    'M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z',
    'M6 2v2',
    'M10 2v2',
    'M14 2v2'
  ),
  'cup-soda': icon(
    'm6 8 1.75 12.28a2 2 0 0 0 2 1.72h4.54a2 2 0 0 0 2-1.72L18 8',
    'M5 8h14',
    'M7 15a6.47 6.47 0 0 1 5 0 6.47 6.47 0 0 0 5 0',
    'm12 8 1-6h2'
  ),
  navigation: icon(
    'M3 11 22 2l-9 19-2-8-8-2Z'
  ),
  'more-horizontal': icon(
    'M5 12h.01',
    'M12 12h.01',
    'M19 12h.01'
  ),
  square: icon(
    'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z'
  ),
  wifi: icon(
    'M12 20h.01',
    'M2 8.82a15 15 0 0 1 20 0',
    'M5 12.859a10 10 0 0 1 14 0',
    'M8.5 16.429a5 5 0 0 1 7 0'
  ),
  'wifi-off': icon(
    'M12 20h.01',
    'M8.5 16.429a5 5 0 0 1 7 0',
    'M5 12.859a10 10 0 0 1 5.17-2.69',
    'M19 12.859a10 10 0 0 0-2.007-1.523',
    'M2 8.82a15 15 0 0 1 4.177-2.643',
    'M22 8.82a15 15 0 0 0-11.288-3.764',
    'm2 2 20 20'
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
