/**
 * VendGuard - TechnicianRouteMapModal Component (TechnicianRouteMapModal.js)
 *
 * Interactive mobile route map modal for the field technician
 * (RF-MAP-05 to RF-MAP-08, RNF-MAP-02, RNF-MAP-03, RNF-MAP-06).
 *
 * Features:
 * 1. Responsive vertical mobile map rendering the ordered day route over standard public
 *    map tiles (OpenStreetMap) projected with native Web Mercator math — zero external
 *    libraries, zero API keys and zero paid services (constitutional Art. IV, plan.md §5).
 * 2. Sequential numbered circular markers (1, 2, 3...) with semantic institutional colors:
 *    amber in-progress, red critical perishable, blue ordinary incident, green preventive,
 *    grey completed with green check, and a vector start indicator for GPS position or
 *    Base Central.
 * 3. Tap a marker (or select a stop in the textual list) to open the stop summary sheet:
 *    site name, address, machine progress, urgency and "Navegar con GPS" button.
 * 4. One-tap Google Maps universal links per stop plus the full day route with waypoints;
 *    a non-intrusive notice explains waypoint truncation when the link limit is exceeded.
 * 5. Device GPS permission request; transparent fallback to Base Central with an informational
 *    notice when permissions are denied, the sensor is missing or the read fails (RF-MAP-06).
 * 6. Zoom and pan over the route with the shared vanilla controller (utils/MapZoomPan.js):
 *    buttons, mouse wheel, double click, drag and pinch gestures plus a fit-route reset
 *    button (RNF-MAP-02). Marker taps fired right after a drag are suppressed.
 * 7. Offline resilience (RNF-MAP-04): if a tile fails to load the broken image is hidden and
 *    the markers, route line and navigation buttons keep working on the fallback canvas.
 *
 * Dogma Vanilla: Vue 3 Options API in native ESM, no npm dependencies, no bundlers.
 */

import { api } from '../api.js';
import { ModalDialog } from './ModalDialog.js';
import { VgIcon } from './VgIcon.js';
import { Mercator, computeTileWindow, buildMapTiles, projectToWindow } from '../utils/Mercator.js';
import { mapZoomPanState, MapZoomPanMethods, MAP_ZOOM_PAN_DEFAULTS } from '../utils/MapZoomPan.js';
import { describeStopSlaContract } from '../utils/OfflineStorage.js';

const STOP_COLOR_TOKENS = Object.freeze({
  inProgress: '--color-chart-ochre',
  critical: '--color-chart-crimson',
  ordinary: '--color-chart-slate',
  preventive: '--color-chart-sage',
  completed: '--color-chart-neutral'
});

const STOP_COLORS = Object.freeze({
  inProgress: `var(${STOP_COLOR_TOKENS.inProgress})`,
  critical: `var(${STOP_COLOR_TOKENS.critical})`,
  ordinary: `var(${STOP_COLOR_TOKENS.ordinary})`,
  preventive: `var(${STOP_COLOR_TOKENS.preventive})`,
  completed: `var(${STOP_COLOR_TOKENS.completed})`
});

/**
 * Resolves a CSS custom property at call time through getComputedStyle.
 * Falls back to the CSS var() reference when the DOM is unavailable (SSR/Node).
 */
function resolveCssToken(token, fallback) {
  const scope = typeof globalThis !== 'undefined' ? globalThis : null;
  const view = scope && scope.window ? scope.window : scope;
  const root = ((view && view.document) || (scope && scope.document) || {}).documentElement;
  const computeStyle = (view && typeof view.getComputedStyle === 'function' ? view.getComputedStyle : null)
    || (scope && typeof scope.getComputedStyle === 'function' ? scope.getComputedStyle : null);
  if (!root || !computeStyle) {
    return fallback;
  }
  try {
    const rawValue = computeStyle.call(view || scope, root).getPropertyValue(token);
    const value = typeof rawValue === 'string' ? rawValue.trim() : '';
    return value || fallback;
  } catch (error) {
    return fallback;
  }
}

function stopColorFromTokens(key) {
  return resolveCssToken(STOP_COLOR_TOKENS[key], STOP_COLORS[key]);
}

/**
 * Standard public map tiles covering the route viewport (RF-MAP-07, plan.md §5).
 */
export { Mercator, STOP_COLORS };

export const TechnicianRouteMapModal = {
  name: 'TechnicianRouteMapModal',
  components: {
    ModalDialog,
    VgIcon
  },
  props: {
    /**
     * Controls modal visibility (v-model).
     */
    modelValue: {
      type: Boolean,
      default: false
    }
  },
  emits: ['update:modelValue'],
  data() {
    return {
      isLoading: false,
      errorMessage: '',
      routeData: null,
      selectedStopOrder: null,
      // Cached cartographic window (zoom + tile-space viewport) for the current route
      mapWindow: null,
      // Shared zoom/pan controller state (utils/MapZoomPan.js)
      ...mapZoomPanState(),
      // Device GPS state (RF-MAP-06)
      deviceCoordinates: null,
      gpsNotice: '',
      gpsPermission: 'unknown', // 'granted' | 'denied' | 'unavailable' | 'unknown'
      // Hard watchdog: some embedded browsers/webviews never invoke the geolocation
      // callbacks at all, so the app must not trust the browser-side timeout alone.
      gpsWatchdogMs: 5000
    };
  },
  computed: {
    isVisible() {
      return this.modelValue;
    },
    origin() {
      return (this.routeData && this.routeData.origin) || null;
    },
    stops() {
      return (this.routeData && this.routeData.stops) || [];
    },
    hasStops() {
      return this.stops.length > 0;
    },
    fullRouteUrl() {
      return (this.routeData && this.routeData.full_route_navigation_url) || '';
    },
    waypointsTruncated() {
      return Boolean(this.routeData && this.routeData.waypoints_truncated);
    },
    summary() {
      return (this.routeData && this.routeData.summary) || { total_stops: 0, total_tasks: 0, total_critical: 0, estimated_total_distance_km: 0 };
    },
    /**
     * Standard public map tiles covering the effective (zoomed/panned) route viewport.
     */
    mapTiles() {
      return this.buildMapTiles();
    },
    /**
     * Scale limits exposed to the template disabled state (shared controller bounds).
     */
    zoomMinScale() {
      return this.getMinScale();
    },
    zoomMaxScale() {
      return this.getMaxScale();
    },
    selectedStop() {
      if (this.selectedStopOrder === null) return null;
      return this.stops.find(stop => stop.order === this.selectedStopOrder) || null;
    },
    originLabel() {
      if (!this.origin) return '';
      return this.origin.source === 'GPS' ? 'Ubicación actual del técnico (GPS móvil)' : (this.origin.address || 'Base Central');
    },
    isBaseCentralFallback() {
      return Boolean(this.origin && this.origin.source !== 'GPS');
    },
    showBaseCentralNotice() {
      return this.isBaseCentralFallback && this.gpsPermission !== 'unknown' && !this.isLoading;
    }
  },
  watch: {
    modelValue(open) {
      if (open) {
        this.openMap();
      }
    }
  },
  methods: {
    // ---------------------------------------------------------------------
    // Zoom & pan controller hooks and delegation (utils/MapZoomPan.js)
    // ---------------------------------------------------------------------
    ...MapZoomPanMethods,
    getBaseWindow() {
      return this.mapWindow || this.computeTileWindow();
    },
    getMinScale() {
      return MAP_ZOOM_PAN_DEFAULTS.MIN_SCALE;
    },
    getMaxScale() {
      return MAP_ZOOM_PAN_DEFAULTS.MAX_SCALE;
    },
    /**
     * Pixel-aware tile choice: reports the rendered canvas width so the shared
     * controller keeps every 256px tile near its native size while zooming.
     */
    getRenderWidthPx() {
      if (typeof document === 'undefined') {
        return 0;
      }
      const canvas = document.querySelector('[data-testid="route-map-canvas"]');
      if (!canvas || !canvas.getBoundingClientRect) {
        return 0;
      }
      const width = Math.round(canvas.getBoundingClientRect().width);
      return width > 0 ? width : 0;
    },
    close() {
      this.$emit('update:modelValue', false);
    },
    handleVisibilityChange(visible) {
      if (visible === false) {
        this.close();
      }
    },
    async openMap() {
      this.errorMessage = '';
      this.selectedStopOrder = null;
      this.gpsNotice = '';
      await this.resolveDevicePosition();
      await this.loadRouteMap();
    },
    /**
     * Requests the device GPS position once (RF-MAP-06). A denial, missing sensor or
     * read error transparently falls back to Base Central inside the API.
     */
    resolveDevicePosition() {
      this.deviceCoordinates = null;
      this.gpsPermission = 'unknown';
      if (typeof navigator === 'undefined' || !navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== 'function') {
        this.gpsPermission = 'unavailable';
        return Promise.resolve();
      }
      return new Promise(resolve => {
        let settled = false;
        const watchdog = setTimeout(() => {
          if (!settled) {
            settled = true;
            this.gpsPermission = 'unavailable';
            resolve();
          }
        }, this.gpsWatchdogMs);
        navigator.geolocation.getCurrentPosition(
          position => {
            if (settled) return;
            settled = true;
            clearTimeout(watchdog);
            this.deviceCoordinates = {
              origin_lat: position.coords.latitude,
              origin_lng: position.coords.longitude
            };
            this.gpsPermission = 'granted';
            resolve();
          },
          () => {
            if (settled) return;
            settled = true;
            clearTimeout(watchdog);
            this.gpsPermission = 'denied';
            resolve();
          },
          { timeout: 8000, maximumAge: 60000 }
        );
      });
    },
    /**
     * Loads the ordered route from the backend with the device origin when available.
     */
    async loadRouteMap() {
      this.isLoading = true;
      this.errorMessage = '';
      try {
        const response = await api.technician.getRouteMap(this.deviceCoordinates || {});
        const payload = response && response.data ? response.data : response;
        this.routeData = payload || { origin: null, stops: [], full_route_navigation_url: '', waypoints_truncated: false, summary: {} };
        this.mapWindow = this.computeTileWindow();
        // The base window is recomputed, so any previous zoom/pan view is invalid.
        this.resetView();
        if (this.isBaseCentralFallback && (this.gpsPermission === 'denied' || this.gpsPermission === 'unavailable')) {
          this.gpsNotice = 'Ruta calculada desde Base Central (GPS móvil no disponible).';
        }
      } catch (err) {
        this.routeData = { origin: null, stops: [], full_route_navigation_url: '', waypoints_truncated: false, summary: {} };
        this.mapWindow = null;
        this.errorMessage = (err && err.message) || 'No se pudo cargar el mapa de la ruta. Comprueba tu conexión.';
      } finally {
        this.isLoading = false;
      }
    },
    /**
     * Collects the finite geographic points (origin + stops) of the current route.
     */
    routePoints() {
      const points = [];
      if (this.origin && Number.isFinite(Number(this.origin.latitude)) && Number.isFinite(Number(this.origin.longitude))) {
        points.push({ lat: Number(this.origin.latitude), lng: Number(this.origin.longitude) });
      }
      for (const stop of this.stops) {
        const lat = Number(stop.location.latitude);
        const lng = Number(stop.location.longitude);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          points.push({ lat, lng });
        }
      }
      return points;
    },
    /**
     * Computes the square Web Mercator window (in tile units) that frames the route with
     * a fixed padding. Deterministic: same coordinates always yield the same zoom and view.
     */
    computeTileWindow() {
      return computeTileWindow(this.routePoints());
    },
    /**
     * Builds the list of standard public tiles covering the effective (zoomed/panned)
     * viewport. Percentages are relative to the square canvas; edge tiles may overflow
     * and are clipped by CSS.
     */
    buildMapTiles() {
      return buildMapTiles(this.effectiveWindow() || this.computeTileWindow());
    },
    /**
     * Hides a broken tile image without touching the marker overlay (RNF-MAP-04).
     */
    hideTile(event) {
      if (event && event.target && event.target.style) {
        event.target.style.display = 'none';
      }
    },
    /**
     * Semantic institutional color for each stop (RF-MAP-07).
     */
    stopColor(stop) {
      if (stop.status === 'IN_PROGRESS') {
        return stopColorFromTokens('inProgress');
      }
      if (stop.status === 'COMPLETED') {
        return stopColorFromTokens('completed');
      }
      if (stop.is_critical) {
        return stopColorFromTokens('critical');
      }
      if (stop.is_preventive_only) {
        return stopColorFromTokens('preventive');
      }
      return stopColorFromTokens('ordinary');
    },
    stopStatusLabel(stop) {
      const labels = {
        IN_PROGRESS: 'En Curso',
        COMPLETED: 'Completada',
        PENDING: 'Pendiente'
      };
      return labels[stop.status] || 'Pendiente';
    },
    progressLabel(stop) {
      return `${stop.completed_tasks || 0} de ${stop.total_tasks || 0} completadas`;
    },
    /** Contrato SLA de la parada o tarea (Módulo 30, RF-07.4). */
    stopSlaContract(stop) {
      return describeStopSlaContract(stop);
    },
    taskSlaContract(task) {
      return describeStopSlaContract(task);
    },
    /** Clase visual del motivo crítico: sanitario rojo, contractual ámbar. */
    slaReasonClass(contract) {
      return contract?.critical_reason === 'COLD_CHAIN'
        ? 'vg-sla-reason-badge--cold'
        : 'vg-sla-reason-badge--contractual';
    },
    /** Hora límite efectiva en formato corto de ruta móvil. */
    formatSlaDeadline(value) {
      const date = new Date(String(value ?? ''));
      if (Number.isNaN(date.getTime())) {
        return '';
      }
      return date.toLocaleString('es-ES', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    },
    /**
     * Returns marker canvas coordinates (percent of the effective zoomed/panned canvas).
     */
    markerFor(stop) {
      const mapWindow = this.effectiveWindow() || this.computeTileWindow();
      return projectToWindow(Number(stop.location.latitude), Number(stop.location.longitude), mapWindow);
    },
    originPoint() {
      if (!this.origin) {
        return { x: 50, y: 50 };
      }
      const mapWindow = this.effectiveWindow() || this.computeTileWindow();
      return projectToWindow(Number(this.origin.latitude), Number(this.origin.longitude), mapWindow);
    },
    /**
     * Selects a stop: highlights the marker and opens the summary sheet (RF-MAP-07).
     * Clicks fired right after a drag gesture are ignored so panning never opens the
     * sheet accidentally.
     */
    selectStop(stop) {
      if (this.suppressNextClick) {
        this.suppressNextClick = false;
        return;
      }
      this.selectedStopOrder = stop.order;
      this.focusOnStop(stop);
    },
    /**
     * Centers the stop marker on the canvas and zooms in up to x2 the fitted scale,
     * so both EARS criteria of RF-MAP-07 hold from the map marker and from the
     * textual stop list (contracts 7.1).
     */
    focusOnStop(stop) {
      const point = this.markerFor(stop);
      this.focusOn(point.x / 100, point.y / 100);
    },
    clearSelection() {
      this.selectedStopOrder = null;
    },
    stopNavigationUrl(stop) {
      if (stop.navigation_url) {
        return stop.navigation_url;
      }
      const lat = Number(stop.location.latitude);
      const lng = Number(stop.location.longitude);
      return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
    },
    openNavigation(url) {
      if (!url) return;
      if (typeof window !== 'undefined' && window.open) {
        window.open(url, '_blank', 'noopener');
      }
    },
    navigateToStop(stop) {
      this.openNavigation(this.stopNavigationUrl(stop));
    },
    navigateFullRoute() {
      this.openNavigation(this.fullRouteUrl);
    }
  },
  template: `
  <ModalDialog
    :model-value="modelValue"
    :mobile-sheet="true"
    title="Mi Ruta de Hoy"
    size="md"
    @update:model-value="handleVisibilityChange"
  >
        <div v-if="isLoading" class="text-center py-5">
          <div class="spinner-border text-primary" role="status"></div>
          <p class="mt-3 mb-0 small">Calculando la secuencia óptima de paradas…</p>
        </div>

        <div v-else-if="errorMessage" class="alert alert-danger py-2 small mb-0">
          {{ errorMessage }}
        </div>

        <template v-else>
          <div v-if="showBaseCentralNotice" class="alert alert-info py-2 small mb-2">
            <VgIcon name="map-pin" size="sm" /> <span>{{ gpsNotice }}</span>
          </div>

          <div v-if="!hasStops" class="empty-route text-center py-5">
            <p class="fw-bold mb-1">No tienes paradas asignadas para la ruta de hoy.</p>
            <p class="text-muted small mb-0">Disfruta de tu jornada; aquí verás tu mapa cuando se te asignen intervenciones.</p>
          </div>

          <template v-else>
            <!-- Standard public map tiles (OpenStreetMap) with the interactive SVG overlay:
                 light, keyless, zero external libraries (Art. IV, plan.md §5) -->
            <div class="route-map-canvas-wrapper">
              <div
                class="route-map-canvas territorial-map-interactive"
                data-testid="route-map-canvas"
                @wheel.prevent="handleWheel"
                @dblclick.prevent="handleDblClick"
                @pointerdown="handlePointerDown"
                @pointermove="handlePointerMove"
                @pointerup="handlePointerUp"
                @pointercancel="handlePointerUp"
                @pointerleave="handlePointerLeave"
              >
                <div class="route-tile-layer" aria-hidden="true">
                  <img
                    v-for="tile in mapTiles"
                    :key="tile.key"
                    class="route-tile"
                    :src="tile.url"
                    alt=""
                    draggable="false"
                    :style="{ left: tile.leftPct + '%', top: tile.topPct + '%', width: tile.widthPct + '%', height: tile.heightPct + '%' }"
                    @error="hideTile"
                    @dragstart.prevent
                  />
                </div>
                <svg class="route-map-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Mapa de ruta del día con paradas numeradas">
                  <polyline
                    v-if="stops.length > 1"
                    :points="[
                      originPoint(),
                      ...stops.map(stop => markerFor(stop))
                    ].map(point => point.x + ',' + point.y).join(' ')"
                    class="route-map-line"
                  />
                  <g
                    class="route-map-origin"
                    :transform="'translate(' + originPoint().x + ', ' + originPoint().y + ')'"
                  >
                    <circle r="3.4" class="route-origin-dot" />
                    <polygon points="-1.4,-2 -1.4,2 2.2,0" class="route-origin-triangle" />
                  </g>
                  <g
                    v-for="stop in stops"
                    :key="'marker-' + stop.order"
                    class="route-map-marker"
                    :class="{ 'is-selected': selectedStopOrder === stop.order }"
                    :transform="'translate(' + markerFor(stop).x + ', ' + markerFor(stop).y + ')'"
                    role="button"
                    tabindex="0"
                    :aria-label="'Parada ' + stop.order + ': ' + stop.location.name"
                    @click="selectStop(stop)"
                    @keydown.enter.prevent="selectStop(stop)"
                  >
                    <circle r="10" fill="transparent" class="route-marker-hit" />
                    <circle r="4.6" :fill="stopColor(stop)" class="route-marker-circle" />
                    <text v-if="stop.status !== 'COMPLETED'" y="1.6" text-anchor="middle" class="route-marker-text">{{ stop.order }}</text>
                    <path
                      v-else
                      d="M -1.9 0.1 L -0.6 1.4 L 2 -1.4"
                      class="route-marker-check"
                      style="fill: none; stroke: var(--color-success); stroke-width: 0.9; stroke-linecap: round; stroke-linejoin: round;"
                    />
                  </g>
                </svg>
                <div class="route-map-attribution">&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors</div>
                <div class="territorial-map-controls">
                  <button type="button" class="territorial-map-btn" data-testid="btn-zoom-in" :disabled="view.scale >= zoomMaxScale" @click="zoomIn" aria-label="Acercar el mapa">+</button>
                  <button type="button" class="territorial-map-btn" data-testid="btn-zoom-out" :disabled="view.scale <= zoomMinScale" @click="zoomOut" aria-label="Alejar el mapa">−</button>
                  <button type="button" class="territorial-map-btn" data-testid="btn-fit-route" :disabled="view.scale <= zoomMinScale" @click="resetView" aria-label="Ver la ruta completa">⤢</button>
                </div>
              </div>
              <div class="route-map-legend small">
                <span style="display: inline-flex; align-items: center; gap: 4px;"><VgIcon name="clock" size="sm" style="color: var(--color-chart-ochre)" /> En curso</span>
                <span style="display: inline-flex; align-items: center; gap: 4px;"><VgIcon name="alert-triangle" size="sm" style="color: var(--color-chart-crimson)" /> Crítica</span>
                <span style="display: inline-flex; align-items: center; gap: 4px;"><VgIcon name="map-pin" size="sm" style="color: var(--color-chart-slate)" /> Ordinaria</span>
                <span style="display: inline-flex; align-items: center; gap: 4px;"><VgIcon name="refresh-cw" size="sm" style="color: var(--color-chart-sage)" /> Preventiva</span>
                <span style="display: inline-flex; align-items: center; gap: 4px;"><VgIcon name="check" size="sm" style="color: var(--color-chart-neutral)" /> Completada</span>
              </div>
            </div>

            <!-- Full-day navigation with waypoints (RF-MAP-08) -->
            <div class="d-grid mb-3">
              <button type="button" class="vg-btn vg-btn-primary" style="min-height: 48px;" @click="navigateFullRoute">
                <VgIcon name="navigation" size="sm" />
                <span>Abrir ruta completa en Google Maps</span>
              </button>
            </div>
            <div v-if="waypointsTruncated" class="alert alert-warning py-2 small mb-3">
              Mostrando las primeras {{ summary.total_stops }} paradas priorizadas en el navegador; use el botón individual para las paradas siguientes.
            </div>

            <!-- Ordered stop list synced with the map (RF-MAP-07) -->
            <ol class="route-stop-list list-unstyled">
              <li
                v-for="stop in stops"
                :key="'list-' + stop.order"
                class="route-stop-card"
                :class="{ 'is-selected': selectedStopOrder === stop.order }"
                @click="selectStop(stop)"
              >
                <span class="route-stop-badge" :style="{ background: stopColor(stop) }">
                  <VgIcon v-if="stop.status === 'COMPLETED'" name="check" size="sm" />
                  <template v-else>{{ stop.order }}</template>
                </span>
                <span class="route-stop-main">
                  <strong>{{ stop.location.name }}</strong>
                  <small class="text-muted d-block">{{ stop.location.address }}</small>
                  <small class="d-block">{{ progressLabel(stop) }} · {{ stopStatusLabel(stop) }}</small>
                  <small class="d-block route-stop-sla" data-testid="route-map-stop-sla">
                    <span class="vg-sla-contract-badge">{{ stopSlaContract(stop).tier_label || 'Sin contrato' }}</span>
                    <span v-if="stopSlaContract(stop).due_at"> · Vence {{ formatSlaDeadline(stopSlaContract(stop).due_at) }}</span>
                    <span
                      v-if="stopSlaContract(stop).critical_reason"
                      class="vg-sla-reason-badge"
                      :class="slaReasonClass(stopSlaContract(stop))"
                    >
                      {{ stopSlaContract(stop).critical_reason_label }}
                    </span>
                  </small>
                </span>
                <span class="route-stop-distance text-muted small" v-if="stop.distance_from_previous_km !== null && stop.distance_from_previous_km !== undefined">
                  {{ stop.distance_from_previous_km }} km
                </span>
              </li>
            </ol>

            <!-- Stop summary sheet (RF-MAP-07) -->
            <div v-if="selectedStop" class="route-stop-sheet">
              <div class="d-flex justify-content-between align-items-start">
                <div>
                  <h6 class="fw-bold mb-1">
                    Parada {{ selectedStop.order }} · {{ selectedStop.location.name }}
                  </h6>
                  <p class="small text-muted mb-1">{{ selectedStop.location.address }}</p>
                  <p class="small mb-1">
                    <span class="badge route-urgency-badge" :style="{ background: stopColor(selectedStop) }">
                      {{ stopStatusLabel(selectedStop) }}
                    </span>
                    <span class="ms-2">{{ progressLabel(selectedStop) }}</span>
                  </p>
                  <p class="small mb-1" data-testid="route-map-selected-sla">
                    <span class="vg-sla-contract-badge">{{ stopSlaContract(selectedStop).tier_label || 'Sin contrato' }}</span>
                    <span v-if="stopSlaContract(selectedStop).due_at" class="ms-2">
                      Vence: <strong>{{ formatSlaDeadline(stopSlaContract(selectedStop).due_at) }}</strong>
                    </span>
                    <span
                      v-if="stopSlaContract(selectedStop).critical_reason"
                      class="vg-sla-reason-badge ms-2"
                      :class="slaReasonClass(stopSlaContract(selectedStop))"
                    >
                      {{ stopSlaContract(selectedStop).critical_reason_label }}
                    </span>
                  </p>
                </div>
                <button type="button" class="vg-btn vg-btn-ghost vg-btn-icon vg-btn-close" aria-label="Cerrar ficha" @click="clearSelection"></button>
              </div>
              <ul class="small text-muted ps-3 mb-2">
                <li v-for="task in selectedStop.tasks" :key="task.type + '-' + task.id">
                  {{ task.type === 'PREVENTIVE' ? 'Preventivo' : 'Avería' }} · {{ task.machine_code }} · {{ task.floor_location || selectedStop.location.name }}
                  <span class="vg-sla-contract-badge" data-testid="route-map-task-sla">{{ taskSlaContract(task).tier_label || 'Sin contrato' }}</span>
                  <span
                    v-if="taskSlaContract(task).critical_reason"
                    class="vg-sla-reason-badge"
                    :class="slaReasonClass(taskSlaContract(task))"
                  >
                    {{ taskSlaContract(task).critical_reason_label }}
                  </span>
                </li>
              </ul>
              <button type="button" class="vg-btn vg-btn-primary w-100" style="min-height: 48px;" @click="navigateToStop(selectedStop)">
                <VgIcon name="navigation" size="sm" />
                <span>Navegar con GPS</span>
              </button>
            </div>
          </template>
        </template>
  </ModalDialog>
  `
};
