/**
 * VendGuard - CoordinatorTerritorialMapTab Component (CoordinatorTerritorialMapTab.js)
 *
 * Coordinator territorial triage map (RF-MAP-09, RNF-MAP-02, RNF-MAP-06).
 *
 * Features:
 * 1. Large-format panoramic map of the whole territory rendering every site with unresolved
 *    incidents or preventive orders over standard public map tiles (OpenStreetMap) projected
 *    with the shared vanilla Web Mercator utility — zero libraries, zero API keys and zero
 *    paid providers (constitutional Art. IV, plan.md §5).
 * 2. Site markers with a numeric badge counting pending machines at that building, and
 *    semantic colors: red for critical perishable risk, blue for ordinary incidents,
 *    green for preventive-only sites.
 * 3. Multi-technician detection: sites worked concurrently by more than one technician show
 *    a distinctive badge listing their names to support one-click consolidated reassignment.
 * 4. Reactive filters by assigned technician, critical-only (perishable cold chain) and
 *    unassigned-only; markers re-render immediately when the filter changes.
 * 5. Clicking an unassigned site starts the technical assignment flow for its incidents.
 * 6. Zoom and pan with vanilla pointer events: buttons, mouse wheel, double click, drag
 *    and pinch gestures, plus a fit-whole-territory reset button. The fitted Mercator
 *    window is never mutated; the view state derives an effective window so tiles and
 *    markers always share the same isotropic scale. Zooming out goes well below the
 *    fitted scale so small site clusters (e.g. a two-site Barcelona demo park) can still
 *    reveal the whole city and its surroundings without changing the fitted window.
 *
 * Dogma Vanilla: Vue 3 Options API in native ESM, no npm dependencies, no bundlers.
 */

import { api } from '../api.js';
import { computeTileWindow, buildMapTiles, projectToWindow } from '../utils/Mercator.js';
import { mapZoomPanState, MapZoomPanMethods } from '../utils/MapZoomPan.js';
import { VgIcon } from './VgIcon.js';

const MARKER_COLORS = {
  critical: 'var(--color-chart-crimson)',
  ordinary: 'var(--color-chart-slate)',
  preventive: 'var(--color-chart-sage)',
  unassigned: 'var(--color-chart-ochre)'
};

/**
 * Panoramic canvas height ratio: the SVG overlay uses a 100 x 62 viewBox, so marker
 * percentages from the square Mercator window are scaled by this factor. The window
 * is computed with a padding factor above 1/0.62 so the cropped central band keeps
 * every site inside the visible area.
 */
const TERRITORIAL_CANVAS_HEIGHT_RATIO = 0.62;
const TERRITORIAL_WINDOW_PADDING_FACTOR = 1.8;

/**
 * Zoom interaction constants. The fitted view is scale 1; the minimum sits well below
 * it so operators can zoom out to the whole metropolitan area even when all active
 * sites cluster in a couple of neighborhoods and the fitted window covers barely one
 * tile. TERRITORIAL_MIN_WINDOW_FRACTION guarantees an absolute geographic floor for the
 * widest reachable window: 0.0009 of the Mercator world (~27 km side at Barcelona's
 * latitude) always covers the whole city and its surroundings regardless of how small
 * the active-site cluster is. When zooming out, the tile zoom level drops adaptively
 * (slippy-map style) so the wider window never compounds the number of tile requests.
 */
const TERRITORIAL_MIN_SCALE = 0.15;
const TERRITORIAL_MIN_WINDOW_FRACTION = 0.0009;
const TERRITORIAL_MAX_SCALE = 12;

/**
 * Marker sizing (RF-MAP-09). The pin is drawn in viewBox units, so it renders at a
 * constant screen size at every zoom: a designed 32px dot that is right at the fitted
 * view but, on the metropolitan view, big enough to swallow the canvas and pile up on
 * top of neighbouring sites when several incidents share an area. Below the fitted
 * scale the radius therefore shrinks progressively, never below a legible floor, and
 * the invisible hit area keeps enough room to stay clickable.
 */
const TERRITORIAL_MARKER_RADIUS = 3.6;
const TERRITORIAL_MARKER_SHRINK_EXPONENT = 0.65;
const TERRITORIAL_MARKER_MIN_RADIUS = 1;
const TERRITORIAL_MARKER_HIT_FACTOR = 2.5;
const TERRITORIAL_MARKER_MIN_HIT_RADIUS = 3;

export {
  MARKER_COLORS,
  TERRITORIAL_CANVAS_HEIGHT_RATIO,
  TERRITORIAL_MIN_SCALE,
  TERRITORIAL_MIN_WINDOW_FRACTION,
  TERRITORIAL_MAX_SCALE,
  TERRITORIAL_MARKER_RADIUS,
  TERRITORIAL_MARKER_MIN_RADIUS,
  TERRITORIAL_MARKER_HIT_FACTOR,
  TERRITORIAL_MARKER_MIN_HIT_RADIUS,
  TERRITORIAL_MARKER_SHRINK_EXPONENT
};

export const CoordinatorTerritorialMapTab = {
  name: 'CoordinatorTerritorialMapTab',
  components: { VgIcon },
  props: {
    /**
     * Currently signed-in coordinator, used to authorize the assignment flow (RF-MAP-09).
     */
    currentUser: {
      type: Object,
      default: null
    }
  },
  emits: ['assign-incidents', 'open-preventive'],
  data() {
    return {
      sites: [],
      technicians: [],
      isLoading: false,
      errorMessage: '',
      // Cached cartographic window (zoom + tile-space viewport) for the current sites
      mapWindow: null,
      // Shared zoom/pan controller state (utils/MapZoomPan.js)
      ...mapZoomPanState(),
      filters: {
        technician_id: '',
        is_critical_only: false,
        unassigned_only: false,
        // Módulo 17 (M4): el filtro territorial es local. El contrato del mapa declara
        // «sin cambios de parámetros» (route_map_contracts §4.2.1), así que el catálogo de
        // zonas y la zona de cada sede se resuelven en cliente y el endpoint no se toca.
        zone_id: ''
      },
      // Catálogo territorial (id → { id, name, color_hex }) y zona viva de cada sede.
      zoneDirectory: {},
      siteZoneIds: {}
    };
  },
  computed: {
    /**
     * Sedes visibles: el servidor ya aplicó técnico y severidad; la zona se filtra aquí
     * sobre la foto recibida para no añadir parámetros al contrato del mapa.
     */
    visibleSites() {
      const zoneFilter = this.filters.zone_id;
      if (zoneFilter === '') {
        return this.sites;
      }
      if (zoneFilter === 'none') {
        return this.sites.filter(site => this.siteZone(site) === null);
      }
      return this.sites.filter(site => Number(this.siteZone(site)?.id) === Number(zoneFilter));
    },
    criticalSiteCount() {
      return this.visibleSites.filter(site => site.has_perishable_risk).length;
    },
    multiTechnicianSiteCount() {
      return this.visibleSites.filter(site => site.is_multi_technician).length;
    },
    totalActiveTasks() {
      return this.visibleSites.reduce((sum, site) => sum + Number(site.total_incidents || 0) + Number(site.total_preventives || 0), 0);
    },
    /** Zonas del selector, con las sedes activas que las pueblan en la foto actual. */
    zoneFilterOptions() {
      return Object.values(this.zoneDirectory)
        .map(zone => ({
          ...zone,
          sitesCount: this.sites.filter(site => Number(this.siteZone(site)?.id) === Number(zone.id)).length
        }))
        .sort((left, right) => String(left.name).localeCompare(String(right.name), 'es'));
    },
    /** Zona seleccionada en el filtro, para pintar su muestra cromática junto al selector. */
    selectedZone() {
      return this.filters.zone_id === '' || this.filters.zone_id === 'none'
        ? null
        : (this.zoneDirectory[Number(this.filters.zone_id)] || null);
    },
    /** Técnico elegido en el filtro, o `null` cuando se muestran todos. */
    selectedTechnician() {
      if (this.filters.technician_id === '' || this.filters.technician_id === null || this.filters.technician_id === undefined) {
        return null;
      }
      return this.technicians.find(tech => Number(tech.id) === Number(this.filters.technician_id)) || null;
    },
    /**
     * ¿El filtro de técnico ha dejado la foto sin sedes? No es lo mismo que un territorio
     * sin actividad: aquí sí hay averías, solo que ninguna asignada a ese operario.
     */
    isTechnicianFilterEmpty() {
      return this.sites.length === 0
        && this.filters.technician_id !== ''
        && this.filters.technician_id !== null
        && this.filters.technician_id !== undefined;
    },
    /** Nombre del técnico filtrado; etiqueta genérica si el censo no está disponible. */
    selectedTechnicianName() {
      return this.selectedTechnician ? this.selectedTechnician.name : 'El técnico seleccionado';
    },
    /**
     * Filtros de severidad activos, ya redactados para el vacío del mapa. Viajan al
     * servidor (a diferencia de la zona), así que un filtro que no casa devuelve la foto
     * vacía: sin esta etiqueta el mapa diría que no hay averías en el territorio.
     */
    severityFilterNoun() {
      const critical = Boolean(this.filters.is_critical_only);
      const unassigned = Boolean(this.filters.unassigned_only);
      if (critical && unassigned) {
        return 'tareas sin asignar de cadena de frío';
      }
      if (critical) {
        return 'avisos de cadena de frío (críticos)';
      }
      if (unassigned) {
        return 'tareas sin asignar';
      }
      return '';
    },
    /** ¿Los filtros de severidad han dejado la foto sin sedes? */
    isSeverityFilterEmpty() {
      return this.sites.length === 0 && this.severityFilterNoun !== '';
    },
    /** Vacío del técnico, precisando la severidad cuando también hay filtro de severidad. */
    technicianEmptyTitle() {
      return `${this.selectedTechnicianName} no tiene ${this.severityFilterNoun || 'tareas asignadas'} en el territorio.`;
    },
    /** Vacío por severidad sin filtro de técnico. */
    severityEmptyTitle() {
      return `No hay ${this.severityFilterNoun} en el territorio.`;
    },
    /** ¿El filtro activo ha dejado la foto sin sedes? */
    isZoneFilterEmpty() {
      return this.sites.length > 0 && this.visibleSites.length === 0;
    },
    /**
     * Standard public map tiles covering the effective (zoomed/panned) viewport (RF-MAP-09).
     */
    mapTiles() {
      return buildMapTiles(this.effectiveWindow() || this.computeTerritorialWindow());
    },
    /**
     * Maximum zoom scale exposed to the template disabled state.
     */
    zoomMaxScale() {
      return TERRITORIAL_MAX_SCALE;
    },
    /**
     * Minimum zoom scale exposed to the template disabled state: delegates to the
     * shared controller hook with the dynamic metropolitan floor.
     */
    zoomMinScale() {
      return this.getMinScale();
    },
    /**
     * Visible marker radius for the current zoom: the designed size at or above the
     * fitted scale, progressively smaller (with a legible floor) below it.
     */
    markerRadius() {
      const scale = Number(this.view.scale);
      if (!Number.isFinite(scale) || scale >= 1) {
        return TERRITORIAL_MARKER_RADIUS;
      }
      return Math.max(
        TERRITORIAL_MARKER_MIN_RADIUS,
        TERRITORIAL_MARKER_RADIUS * Math.pow(scale, TERRITORIAL_MARKER_SHRINK_EXPONENT)
      );
    },
    /**
     * Invisible hit radius: always comfortably larger than the visible pin, and never
     * below a usable target even when the pin shrinks on the metropolitan view.
     */
    markerHitRadius() {
      return Math.max(TERRITORIAL_MARKER_MIN_HIT_RADIUS, this.markerRadius * TERRITORIAL_MARKER_HIT_FACTOR);
    },
    /**
     * Exposed panoramic ratio so templates and tests share the same constant.
     */
    canvasHeightRatio() {
      return TERRITORIAL_CANVAS_HEIGHT_RATIO;
    }
  },
  watch: {
    'filters.technician_id'() {
      this.loadTerritorialData();
    },
    'filters.is_critical_only'() {
      this.loadTerritorialData();
    },
    'filters.unassigned_only'() {
      this.loadTerritorialData();
    }
  },
  mounted() {
    // Las lecturas auxiliares son independientes del motor de sugerencias: si el catálogo
    // territorial o el censo de técnicos fallan, el mapa conserva sus marcadores con el
    // color semántico habitual.
    this.loadZoneContext();
    this.loadTechnicians();
    this.loadTerritorialData();
  },
  methods: {
    // ---------------------------------------------------------------------
    // Zoom & pan controller hooks and delegation (utils/MapZoomPan.js)
    // ---------------------------------------------------------------------
    ...MapZoomPanMethods,
    getBaseWindow() {
      return this.mapWindow || this.computeTerritorialWindow();
    },
    /**
     * Dynamic lower bound: never above the static 0.15 floor, and lowered further when
     * the fitted window is too small so zooming out can always reveal at least the
     * guaranteed metropolitan area.
     */
    getMinScale() {
      const base = this.mapWindow || this.computeTerritorialWindow();
      if (!base) {
        return 1;
      }
      const spanFraction = base.sideTiles / Math.pow(2, base.zoom);
      return Math.min(TERRITORIAL_MIN_SCALE, spanFraction / TERRITORIAL_MIN_WINDOW_FRACTION);
    },
    getMaxScale() {
      return TERRITORIAL_MAX_SCALE;
    },
    /**
     * Pixel-aware tile choice: reports the rendered canvas width so the shared
     * controller picks a tile level where every 256px tile displays near its native
     * size (wide panoramic canvases get sharp imagery instead of upscaled bitmaps).
     */
    getRenderWidthPx() {
      if (typeof document === 'undefined') {
        return 0;
      }
      const canvas = document.querySelector('[data-testid="territorial-canvas"]');
      if (!canvas || !canvas.getBoundingClientRect) {
        return 0;
      }
      const width = Math.round(canvas.getBoundingClientRect().width);
      return width > 0 ? width : 0;
    },
    /**
     * Loads the territorial matrix applying the current reactive filters (RF-MAP-09).
     * The silent variant (silent = true) skips the full-canvas spinner and clears a
     * previous error message only on success, so a reactive refresh after assigning
     * from the map never blanks the view nor steals the user's zoom/pan state.
     */
    async loadTerritorialData(silent = false) {
      if (!silent) {
        this.isLoading = true;
        this.errorMessage = '';
      }
      const params = {};
      if (this.filters.technician_id !== '' && this.filters.technician_id !== null && this.filters.technician_id !== undefined) {
        params.technician_id = this.filters.technician_id;
      }
      if (this.filters.is_critical_only) {
        params.is_critical_only = 1;
      }
      if (this.filters.unassigned_only) {
        params.unassigned_only = 1;
      }
      try {
        const response = await api.map.getActiveIncidents(params);
        const payload = response && response.data ? response.data : response;
        this.sites = Array.isArray(payload && payload.locations) ? payload.locations : [];
        this.applyZoneContext();
        const hadWindow = !!this.mapWindow;
        this.mapWindow = this.computeTerritorialWindow();
        if (silent) {
          // A successful silent refresh clears any stale error banner without
          // blanking the freshly reloaded markers.
          this.errorMessage = '';
        }
        // A reactive silent refresh keeps the user's zoom/pan view; the re-fit is only
        // forced when the map was empty before (no window to derive a view from).
        if (!silent || !hadWindow) {
          this.resetView();
        }
      } catch (err) {
        // Silent refreshes keep the current markers on transient failures; only a
        // non-silent load reports the error and clears the board.
        if (!silent) {
          this.sites = [];
          this.mapWindow = null;
          this.errorMessage = (err && err.message) || 'No se pudo cargar el mapa territorial. Comprueba tu conexión.';
        }
      } finally {
        if (!silent) {
          this.isLoading = false;
        }
      }
    },
    /**
     * Carga el censo de técnicos activos que alimenta el filtro «Técnico asignado»
     * (RF-MAP-09). El contrato cartográfico no publica el censo (§4.2.1), así que el
     * selector bebe de la misma fuente que el panel de asignación
     * —`GET /api/coordinator/users?role=TECHNICIAN&status=active`— para que dé de alta y de
     * baja al personal sin duplicar listas. Un fallo deja el selector en «Todos los
     * técnicos» sin impedir el resto del mapa.
     */
    async loadTechnicians() {
      try {
        const response = await api.coordinator.getUsers({ role: 'TECHNICIAN', status: 'active' });
        const list = Array.isArray(response) ? response : (Array.isArray(response?.data) ? response.data : []);
        this.technicians = list
          .filter(user => user && user.id !== undefined && user.id !== null && user.is_active !== false)
          .map(user => ({ id: user.id, name: String(user.name || `Técnico #${user.id}`) }));
      } catch (error) {
        this.technicians = [];
      }
    },
    /**
     * Computes the square Web Mercator window framing every active site of the territory.
     */
    computeTerritorialWindow() {
      return computeTileWindow(
        this.sites.map(site => ({ lat: Number(site.latitude), lng: Number(site.longitude) })),
        { paddingFactor: TERRITORIAL_WINDOW_PADDING_FACTOR }
      );
    },
    /**
     * Hides a broken tile image without touching the marker overlay (RNF-MAP-04).
     */
    hideTile(event) {
      if (event && event.target && event.target.style) {
        event.target.style.display = 'none';
      }
    },

    // ---------------------------------------------------------------------
    // Contexto territorial del Mapa M4 (Módulo 17, RF-01 / RF-03 / RF-06.1)
    // ---------------------------------------------------------------------

    /**
     * Carga el catálogo de zonas y la zona viva de cada sede, en dos lecturas independientes
     * del endpoint del mapa. Se resuelve en cliente porque el contrato cartográfico prohíbe
     * añadir parámetros o campos (§4.2.1) y el filtro es solo de presentación.
     */
    async loadZoneContext() {
      try {
        const [zonesPayload, locationsPayload] = await Promise.all([
          api.coordinator.getZones(),
          api.admin.getLocations()
        ]);

        const zones = Array.isArray(zonesPayload?.zones)
          ? zonesPayload.zones
          : (Array.isArray(zonesPayload) ? zonesPayload : []);
        const locations = Array.isArray(locationsPayload)
          ? locationsPayload
          : (Array.isArray(locationsPayload?.locations) ? locationsPayload.locations : []);

        const directory = {};
        zones.forEach(zone => {
          if (zone && zone.id !== undefined && zone.id !== null) {
            directory[Number(zone.id)] = {
              id: Number(zone.id),
              name: String(zone.name || ''),
              color_hex: String(zone.color_hex || '')
            };
          }
        });

        const zoneIds = {};
        locations.forEach(location => {
          if (location && location.id !== undefined && location.zone_id !== undefined && location.zone_id !== null) {
            zoneIds[Number(location.id)] = Number(location.zone_id);
          }
        });

        this.zoneDirectory = directory;
        this.siteZoneIds = zoneIds;
        this.applyZoneContext();
      } catch (error) {
        // Sin catálogo territorial el mapa sigue siendo útil: el filtro por zona queda
        // vacío y cada marcador conserva su color semántico de criticidad.
        this.zoneDirectory = {};
        this.siteZoneIds = {};
        this.applyZoneContext();
      }
    },

    /** Proyecta la zona viva de cada sede sobre la foto ya cargada del mapa. */
    applyZoneContext() {
      this.sites.forEach(site => {
        const zoneId = this.siteZoneIds[Number(site.location_id)];
        site.zone_id = zoneId === undefined ? null : zoneId;
      });
    },

    /** Zona de la sede, o `null` si no hereda ninguna demarcación (RF-03.4). */
    siteZone(site) {
      const zoneId = site?.zone_id ?? this.siteZoneIds[Number(site?.location_id)];
      if (zoneId === undefined || zoneId === null) {
        return null;
      }
      return this.zoneDirectory[Number(zoneId)] || { id: Number(zoneId), name: '', color_hex: '' };
    },

    /** Nombre visible de la demarcación de la sede. */
    siteZoneName(site) {
      const zone = this.siteZone(site);
      if (!zone) {
        return 'Sin zona asignada';
      }
      return zone.name || `Zona #${zone.id}`;
    },

    /** Color corporativo de la zona; la hairline para las sedes sin demarcación. */
    siteZoneColor(site) {
      return this.siteZone(site)?.color_hex || 'var(--color-hairline)';
    },
    // ---------------------------------------------------------------------
    // ---------------------------------------------------------------------
    // Panoramic band adaptation + delegation to the shared controller
    // ---------------------------------------------------------------------
    /**
     * Panoramic-canvas adaptation of the shared zoom: ny is canvas-normalized and
     * converted through the band mapping (canvas shows the central [0.19, 0.81] band
     * of the square window) before delegating to the shared anchored zoom.
     */
    zoomToPoint(scale, nx, ny) {
      const bandY = (Number(ny) - (1 - TERRITORIAL_CANVAS_HEIGHT_RATIO) / 2) / TERRITORIAL_CANVAS_HEIGHT_RATIO;
      return MapZoomPanMethods.zoomToPoint.call(this, scale, nx, bandY);
    },

    /**
     * Maps a square-window percentage onto the visible central band of the panoramic
     * canvas ([0, 100]). Vertical only: horizontally the window already spans the full
     * canvas width, so X percentages pass through unchanged.
     */
    territorialBandCrop(value) {
      const ratio = TERRITORIAL_CANVAS_HEIGHT_RATIO;
      return (Number(value) - (1 - ratio) * 50) / ratio;
    },
    /**
     * Inline style for a standard tile inside the panoramic canvas: left passes through
     * untouched, top is band-cropped, and the square tile stretches vertically by 1/ratio
     * because the canvas crops the central Mercator band.
     */
    territorialTileStyle(tile) {
      const ratio = TERRITORIAL_CANVAS_HEIGHT_RATIO;
      return {
        left: tile.leftPct + '%',
        top: this.territorialBandCrop(tile.topPct) + '%',
        width: tile.widthPct + '%',
        height: (tile.heightPct / ratio) + '%'
      };
    },
    /**
     * Semantic marker color per site (RF-MAP-09 / RNF-MAP-06).
     */
    siteColor(site) {
      if (site.has_perishable_risk) {
        return MARKER_COLORS.critical;
      }
      if (Number(site.total_incidents || 0) > 0) {
        return MARKER_COLORS.ordinary;
      }
      return MARKER_COLORS.preventive;
    },
    sitePendingCount(site) {
      return Number(site.total_incidents || 0) + Number(site.total_preventives || 0);
    },
    technicianNames(site) {
      return (site.assigned_technicians || []).map(tech => tech.name).join(' / ');
    },
    /**
     * Projects geographic coordinates into the panoramic SVG overlay (viewBox 100 x 62)
     * of the effective (zoomed/panned) window. X passes through from the square Mercator
     * window; Y is band-cropped to the visible central band and scaled into the 62-unit
     * viewBox keeping the isotropic scale.
     */
    sitePosition(site) {
      const projected = this.siteWindowPosition(site);
      return {
        x: projected.x,
        y: this.territorialBandCrop(projected.y) * TERRITORIAL_CANVAS_HEIGHT_RATIO
      };
    },
    /**
     * Raw projection of a site in window-normalized units (0..100), WITHOUT the
     * panoramic band crop applied by sitePosition().
     */
    siteWindowPosition(site) {
      const mapWindow = this.effectiveWindow() || this.computeTerritorialWindow();
      return projectToWindow(Number(site.latitude), Number(site.longitude), mapWindow);
    },
    /**
     * Marks unassigned sites so they can start the assignment flow (RF-MAP-09).
     */
    isUnassignedSite(site) {
      // H-47-UI-01: `has_unassigned` also covers preventive orders, but the
      // assignment modal works on incidents. A preventive-only site must not
      // open an empty incident assignment dialog.
      return Number(site.total_incidents || 0) > 0 && Boolean(site.has_unassigned);
    },
    /**
     * Site whose only active work is preventive. Preventive orders keep their
     * own assignment flow in the preventive tab (RF-PREV-02), so the map offers
     * a direct link there instead of the incident assignment dialog.
     */
    isPreventiveOnlySite(site) {
      return Number(site.total_incidents || 0) === 0
        && Number(site.total_preventives || 0) > 0;
    },

    /**
     * Marks sites worked by several technicians as consolidable: the coordinator unifies the
     * building's active incidents under a single owner even when nothing is left unassigned
     * (RF-MAP-09 EARS de sede multi-técnico, T-MAP-25). Preventive orders keep their own
     * assignment and are reassigned from their own tab (RF-PREV-02, EARS 2.6).
     */
    isConsolidableSite(site) {
      return Boolean(site && site.is_multi_technician);
    },

    /** Rótulo de la acción de la sede: asignación inicial o consolidación de la visita. */
    siteActionLabel(site) {
      return this.isUnassignedSite(site) ? 'Asignar técnico' : 'Consolidar visita';
    },
    /**
     * Clicking an unassigned site opens the technical assignment flow for its tickets.
     * Clicks fired right after a drag gesture are ignored so panning never triggers
     * accidental assignments.
     */
    handleSiteClick(site) {
      if (this.suppressNextClick) {
        this.suppressNextClick = false;
        return;
      }
      // RF-MAP-09: pulsing a site frames it on the map whatever its assignment state;
      // only unassigned sites additionally open the assignment flow.
      this.focusOnSite(site);
      // T-MAP-25: una sede multi-técnico sin trabajo sin asignar sigue ofreciendo el flujo de
      // consolidación, que es el caso que motiva el EARS de multi-técnico de RF-MAP-09.
      if (!this.isUnassignedSite(site) && !this.isConsolidableSite(site)) {
        return;
      }
      this.$emit('assign-incidents', { locationId: site.location_id, siteCode: site.site_code });
    },
    /** Opens the preventive orders tab for a preventive-only site. */
    handlePreventiveClick(site) {
      this.focusOnSite(site);
      this.$emit('open-preventive', { locationId: site.location_id, siteCode: site.site_code });
    },
    /**
     * Centers the site marker on the canvas and zooms in up to x2 the fitted scale
     * (contracts 7.1). Uses the raw window projection: the cropped band coordinates of
     * sitePosition() would place the site off-center on the Y axis.
     */
    focusOnSite(site) {
      const point = this.siteWindowPosition(site);
      this.focusOn(point.x / 100, point.y / 100);
    }
  },
  template: `
  <div class="territorial-map-tab">
    <div class="d-flex justify-content-between align-items-center mb-2">
      <h2 class="fw-bold mb-0" style="display: inline-flex; align-items: center; gap: 6px; font-family: inherit; font-size: 0.83em; font-weight: 700; letter-spacing: normal; color: inherit;"><VgIcon name="map" size="md" /> Mapa Territorial de Averías</h2>
      <button type="button" class="vg-btn vg-btn-sm vg-btn-primary-outline" data-testid="btn-refresh-territorial" @click="loadTerritorialData()" :disabled="isLoading">
        <span v-if="isLoading" class="spinner-border spinner-border-sm me-1" role="status"></span>
        <VgIcon name="refresh-cw" size="sm" /> Actualizar
      </button>
    </div>

    <div v-if="errorMessage" class="alert alert-danger py-2 small" role="alert">
      <span><VgIcon name="alert-triangle" size="sm" /> {{ errorMessage }}</span>
    </div>

    <!-- Reactive triage filters (RF-MAP-09) -->
    <div class="territorial-filters">
      <label class="vg-territorial-filter-label" for="territorial-technician-filter">Técnico asignado</label>
      <select id="territorial-technician-filter" v-model="filters.technician_id" class="vg-select vg-territorial-select" data-testid="filter-territorial-technician">
        <option value="">Todos los técnicos</option>
        <option v-for="tech in technicians" :key="tech.id" :value="tech.id">{{ tech.name }}</option>
      </select>
      <!-- Filtro por zona operativa (Módulo 17, RF-01 / RF-06.1): colorea y acota los centros -->
      <label class="vg-territorial-filter-label" for="territorial-zone-filter">Zona operativa</label>
      <select id="territorial-zone-filter" v-model="filters.zone_id" class="vg-select vg-territorial-select" data-testid="filter-territorial-zone">
        <option value="">Todas las zonas</option>
        <option v-for="zone in zoneFilterOptions" :key="zone.id" :value="zone.id">
          {{ zone.name }} ({{ zone.sitesCount }})
        </option>
        <option value="none">Sin zona asignada</option>
      </select>
      <span
        v-if="selectedZone"
        class="d-inline-flex align-items-center gap-1 small"
        style="color: var(--color-ink-muted);"
        data-testid="territorial-zone-swatch"
      >
        <i class="route-dot" :style="{ background: selectedZone.color_hex }"></i>
        {{ selectedZone.name }}
      </span>
      <div class="form-check form-check-inline territorial-filter-check">
        <input class="form-check-input" type="checkbox" id="territorial-critical-only" v-model="filters.is_critical_only" data-testid="filter-territorial-critical" />
        <label class="form-check-label" for="territorial-critical-only">Solo cadena de frío (críticas)</label>
      </div>
      <div class="form-check form-check-inline territorial-filter-check">
        <input class="form-check-input" type="checkbox" id="territorial-unassigned-only" v-model="filters.unassigned_only" data-testid="filter-territorial-unassigned" />
        <label class="form-check-label" for="territorial-unassigned-only">Solo sin asignar</label>
      </div>
    </div>

    <div v-if="isLoading" class="text-center py-5">
      <div class="spinner-border text-primary" role="status"></div>
      <p class="mt-3 mb-0 small">Cargando el mapa territorial del parque…</p>
    </div>

    <template v-else>
      <div v-if="isTechnicianFilterEmpty" class="territorial-empty text-center py-5" data-testid="territorial-technician-empty">
        <p class="fw-bold mb-1">{{ technicianEmptyTitle }}</p>
        <p class="text-muted small mb-0">Ajuste los filtros del mapa para volver a ver todo el parque.</p>
      </div>

      <div v-else-if="isSeverityFilterEmpty" class="territorial-empty text-center py-5" data-testid="territorial-filter-empty">
        <p class="fw-bold mb-1">{{ severityEmptyTitle }}</p>
        <p class="text-muted small mb-0">Desactive «Solo cadena de frío (críticas)» o «Solo sin asignar» para volver a ver todo el parque.</p>
      </div>

      <div v-else-if="sites.length === 0" class="territorial-empty text-center py-5">
        <p class="fw-bold mb-1">No hay averías ni preventivos activos en el territorio.</p>
        <p class="text-muted small mb-0">El mapa se poblará automáticamente cuando se registren intervenciones.</p>
      </div>

      <div v-else-if="isZoneFilterEmpty" class="territorial-empty text-center py-5" data-testid="territorial-zone-empty">
        <p class="fw-bold mb-1">Ninguna sede con actividad en la zona seleccionada.</p>
        <p class="text-muted small mb-0">Cambie el filtro territorial para volver a ver todo el parque.</p>
      </div>

      <template v-else>
        <div class="territorial-map-summary small text-muted mb-2" data-testid="territorial-summary">
          {{ visibleSites.length }} sede(s) con actividad · {{ totalActiveTasks }} tarea(s) activa(s) · {{ criticalSiteCount }} crítica(s) · {{ multiTechnicianSiteCount }} con multi-técnico
        </div>

        <!-- Panoramic standard public map tiles (OpenStreetMap) with the interactive SVG
             overlay: keyless, zero external libraries (Art. IV, plan.md §5). Vanilla
             gestures: wheel, double click, drag and pinch zoom/pan (RF-MAP-09). -->
        <div class="territorial-map-canvas-wrapper">
          <div
            class="territorial-map-canvas territorial-map-interactive"
            data-testid="territorial-canvas"
            @wheel.prevent="handleWheel"
            @dblclick.prevent="handleDblClick"
            @pointerdown="handlePointerDown"
            @pointermove="handlePointerMove"
            @pointerup="handlePointerUp"
            @pointercancel="handlePointerUp"
            @pointerleave="handlePointerLeave"
          >
            <div class="territorial-tile-layer" aria-hidden="true">
              <img
                v-for="tile in mapTiles"
                :key="tile.key"
                class="territorial-tile"
                :src="tile.url"
                alt=""
                draggable="false"
                :style="territorialTileStyle(tile)"
                @error="hideTile"
                @dragstart.prevent
              />
            </div>
            <svg class="territorial-map-overlay" viewBox="0 0 100 62" preserveAspectRatio="none" role="img" aria-label="Mapa territorial de sedes con averías activas">
            <g
              v-for="site in visibleSites"
              :key="site.location_id"
              class="territorial-marker"
              :class="{ 'is-unassigned': isUnassignedSite(site), 'is-multi-technician': site.is_multi_technician }"
              :transform="'translate(' + sitePosition(site).x + ', ' + sitePosition(site).y + ')'"
              role="button"
              tabindex="0"
              :aria-label="'Sede ' + site.name + ': ' + sitePendingCount(site) + ' tarea(s) pendientes' + (isUnassignedSite(site) ? '. Sin asignar.' : '')"
              @click="handleSiteClick(site)"
              @keydown.enter.prevent="handleSiteClick(site)"
            >
              <circle :r="markerHitRadius" fill="transparent" class="territorial-marker-hit" />
              <!-- Aro de demarcación: el relleno sigue hablando de criticidad y el aro, de zona. -->
              <circle
                v-if="siteZone(site)"
                :r="markerRadius * 1.7"
                fill="none"
                :stroke="siteZoneColor(site)"
                stroke-width="2.2"
                class="territorial-marker-zone-ring"
              />
              <circle :r="markerRadius" :fill="siteColor(site)" class="territorial-marker-circle" />
              <circle v-if="isUnassignedSite(site)" :r="markerRadius * 1.5" class="territorial-marker-unassigned-ring" />
              <text :y="-(markerRadius + 1.9)" text-anchor="middle" class="territorial-marker-badge">{{ sitePendingCount(site) }}</text>
              <text v-if="site.is_multi_technician" :y="markerRadius + 3.4" text-anchor="middle" class="territorial-marker-multi-badge">MT</text>
            </g>
            </svg>
            <div class="territorial-map-attribution">(c) <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors</div>
            <div class="territorial-map-controls">
              <button type="button" class="vg-btn vg-btn-icon vg-btn-secondary territorial-map-btn" data-testid="btn-zoom-in" :disabled="view.scale >= zoomMaxScale" @click="zoomIn" aria-label="Acercar el mapa">+</button>
              <button type="button" class="vg-btn vg-btn-icon vg-btn-secondary territorial-map-btn" data-testid="btn-zoom-out" :disabled="view.scale <= zoomMinScale" @click="zoomOut" aria-label="Alejar el mapa">−</button>
              <button type="button" class="vg-btn vg-btn-icon vg-btn-secondary territorial-map-btn" data-testid="btn-fit-territory" :disabled="view.scale <= zoomMinScale" @click="resetView" aria-label="Ver el territorio completo">⤢</button>
            </div>
          </div>
          <div class="territorial-map-legend small">
            <span><i class="route-dot" style="background: var(--color-chart-crimson)"></i> Crítica (perecederos)</span>
            <span><i class="route-dot" style="background: var(--color-chart-slate)"></i> Ordinaria</span>
            <span><i class="route-dot" style="background: var(--color-chart-sage)"></i> Preventiva</span>
            <span><i class="route-dot" style="background: var(--color-chart-ochre)"></i> Sin asignar</span>
            <span v-if="selectedZone" data-testid="territorial-zone-legend">
              <i class="route-dot" :style="{ background: selectedZone.color_hex }"></i> {{ selectedZone.name }}
            </span>
          </div>
        </div>

        <!-- Site detail cards with technician and multi-technician badges -->
        <div class="territorial-site-list">
          <div
            v-for="site in visibleSites"
            :key="'card-' + site.location_id"
            class="territorial-site-card"
            :class="{ 'is-unassigned': isUnassignedSite(site) }"
            :style="{ borderLeft: '3px solid ' + siteZoneColor(site) }"
            :data-zone-id="siteZone(site)?.id ?? 'none'"
          >
            <span class="territorial-site-badge" :style="{ background: siteColor(site) }">{{ sitePendingCount(site) }}</span>
            <span class="territorial-site-main">
              <strong>{{ site.name }}</strong>
              <small class="text-muted d-block">{{ site.address }}</small>
              <small class="d-block" style="color: var(--color-ink-muted);" data-testid="territorial-site-zone">
                <VgIcon name="map-pin" size="sm" /> {{ siteZoneName(site) }}
              </small>
              <small class="d-block" :class="{ 'text-danger fw-bold': site.is_multi_technician }">
                <template v-if="site.is_multi_technician"><VgIcon name="users" size="sm" /> {{ technicianNames(site) }}</template>
                <template v-else-if="site.assigned_technicians && site.assigned_technicians.length > 0">{{ technicianNames(site) }}</template>
                <template v-else-if="isPreventiveOnlySite(site)">Preventivo sin asignar</template>
                <template v-else>Sin asignar</template>
              </small>
            </span>
            <button
              v-if="isPreventiveOnlySite(site)"
              type="button"
              class="vg-btn vg-btn-sm vg-btn-secondary"
              data-testid="btn-open-preventive-site"
              title="Abrir las órdenes preventivas de esta sede"
              @click="handlePreventiveClick(site)"
            >
              <VgIcon name="clipboard" size="sm" /> Ver preventivo
            </button>
            <button
              v-if="isUnassignedSite(site) || isConsolidableSite(site)"
              type="button"
              class="vg-btn vg-btn-sm vg-btn-primary"
              data-testid="btn-assign-site"
              @click="handleSiteClick(site)"
            >
              {{ siteActionLabel(site) }}
            </button>
          </div>
        </div>
      </template>
    </template>
  </div>
  `
};
