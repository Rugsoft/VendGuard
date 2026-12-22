/**
 * VendGuard - CoordinatorFleetTab Component (CoordinatorFleetTab.js)
 * 
 * Pestaña de Gestión y Catálogo del Parque de Sedes y Máquinas para Coordinación (RF-FLEET-01, RF-FLEET-02, RF-FLEET-03).
 * 
 * Características:
 * 1. Selector y buscador de sedes clientes con conteo de máquinas instaladas.
 * 2. Visualización integral de todas las máquinas físicas de la sede (operativas y averiadas).
 * 3. Botón directo "Imprimir QR" en cada máquina para abrir el modal individual (RF-01).
 * 4. Botón "Etiquetas de Sede (A4)" contextualizado a la sede activa (RF-02).
 * 5. Señalización sanitaria de máquinas de alimentos perecederos (Art. II Constitución).
 * 
 * Dogma Vanilla: Vue 3 Options API vía ES Modules (cero dependencias de npm).
 */

import { api } from '../api.js';
import { VgIcon } from './VgIcon.js';

export const CoordinatorFleetTab = {
  name: 'CoordinatorFleetTab',
  components: { VgIcon },
  emits: ['open-qr', 'open-batch-print'],
  data() {
    return {
      locations: [],
      selectedLocationId: null,
      selectedLocation: null,
      machines: [],
      isLoadingLocations: false,
      isLoadingMachines: false,
      errorMessage: '',
      searchQuery: '',
      filterStatus: 'ALL' // 'ALL' | 'OPERATIONAL' | 'INCIDENT' | 'PERISHABLE'
    };
  },
  computed: {
    filteredMachines() {
      return this.machines.filter(m => {
        // Filtro por texto de búsqueda (código, modelo o planta)
        if (this.searchQuery.trim()) {
          const q = this.searchQuery.trim().toLowerCase();
          const matchCode = (m.code || '').toLowerCase().includes(q);
          const matchModel = (m.model || '').toLowerCase().includes(q);
          const matchFloor = (m.floor_wing || '').toLowerCase().includes(q);
          if (!matchCode && !matchModel && !matchFloor) {
            return false;
          }
        }

        // Filtro por estado operativo o tipo perecedero
        if (this.filterStatus === 'OPERATIONAL') {
          return m.operational_status === 'OPERATIONAL';
        }
        if (this.filterStatus === 'INCIDENT') {
          return m.operational_status === 'ACTIVE_INCIDENT' || m.operational_status === 'IN_WARRANTY';
        }
        if (this.filterStatus === 'PERISHABLE') {
          return m.is_perishable === true;
        }

        return true;
      });
    },
    metrics() {
      const total = this.machines.length;
      const operational = this.machines.filter(m => m.operational_status === 'OPERATIONAL').length;
      const incidents = this.machines.filter(m => m.operational_status === 'ACTIVE_INCIDENT').length;
      const perishables = this.machines.filter(m => m.is_perishable === true).length;
      return { total, operational, incidents, perishables };
    }
  },
  mounted() {
    this.loadLocations();
  },
  methods: {
    /**
     * Carga el catálogo de sedes activas (RF-FLEET-02)
     */
    async loadLocations() {
      this.isLoadingLocations = true;
      this.errorMessage = '';

      try {
        const res = await api.coordinator.getLocations();
        this.locations = res.data || res || [];
        if (this.locations.length > 0 && !this.selectedLocationId) {
          this.selectLocation(this.locations[0].id);
        }
      } catch (err) {
        this.errorMessage = err.message || 'Error al cargar el catálogo de sedes.';
      } finally {
        this.isLoadingLocations = false;
      }
    },

    /**
     * Selecciona una sede activa y carga su parque de máquinas
     */
    async selectLocation(locationId) {
      this.selectedLocationId = Number(locationId);
      this.selectedLocation = this.locations.find(l => l.id === this.selectedLocationId) || null;
      await this.loadMachines(this.selectedLocationId);
    },

    /**
     * Carga las máquinas de la sede seleccionada (RF-FLEET-03)
     */
    async loadMachines(locationId) {
      if (!locationId) return;

      this.isLoadingMachines = true;
      this.errorMessage = '';

      try {
        const res = await api.coordinator.getLocationMachines(locationId);
        const data = res.data || res || {};
        this.machines = data.machines || [];
        if (data.location) {
          this.selectedLocation = data.location;
        }
      } catch (err) {
        this.errorMessage = err.message || 'Error al cargar las máquinas de la sede.';
      } finally {
        this.isLoadingMachines = false;
      }
    },

    /** Singular/plural label for a location machine count (H-47-UI-11). */
    machineCountLabel(count) {
      const total = Number(count) || 0;
      return total === 1 ? '1 máquina' : `${total} máquinas`;
    },

    /** Singular/plural label for the installed machines summary (H-47-UI-11). */
    installedMachinesLabel(count) {
      const total = Number(count) || 0;
      return total === 1 ? '1 máquina instalada' : `${total} máquinas instaladas`;
    },

    /**
     * Emite el evento para abrir el modal individual de etiqueta QR
     */
    handleOpenQr(machine) {
      this.$emit('open-qr', {
        id: machine.id,
        code: machine.code,
        model: machine.model,
        machine_type: machine.machine_type,
        floor_wing: machine.floor_wing,
        location: this.selectedLocation
      });
    },

    /**
     * Emite el evento para abrir la vista de impresión en lote A4
     */
    handleOpenBatchPrint() {
      if (!this.selectedLocation) return;
      this.$emit('open-batch-print', {
        locationId: this.selectedLocation.id,
        locationName: this.selectedLocation.name || this.selectedLocation.site_code
      });
    }
  },
  template: `
    <div class="coordinator-fleet-tab" style="padding-top: 8px;">
      <!-- Mensaje de error general -->
      <div
        v-if="errorMessage"
        class="vg-inline-note"
        style="background-color: var(--color-error-bg); border-color: var(--color-error-border); color: var(--color-error-text); margin-bottom: 16px; display: flex; align-items: center; gap: 6px;"
      >
        <VgIcon name="alert-triangle" size="sm" />
        <span>{{ errorMessage }}</span>
      </div>

      <!-- Barra Superior: Selector de Sedes y Acciones de Lote -->
      <div
        class="vg-card"
        style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 20px; margin-bottom: 20px;"
      >
        <div class="vg-subtab-header" style="margin-bottom: 0;">
          <!-- Selector de Sede -->
          <div style="display: flex; align-items: center; gap: 12px; flex: 1 1 320px;">
            <label for="fleet-location-select" style="font-weight: 600; font-size: 13px; color: var(--color-ink); white-space: nowrap; display: inline-flex; align-items: center; gap: 6px;">
              <VgIcon name="building" size="sm" />
              <span>Sede Cliente:</span>
            </label>
            <select
              id="fleet-location-select"
              class="vg-input"
              style="height: 38px; font-size: 14px; font-weight: 500;"
              :value="selectedLocationId"
              @change="selectLocation($event.target.value)"
              :disabled="isLoadingLocations"
            >
              <option v-for="loc in locations" :key="loc.id" :value="loc.id">
                {{ loc.site_code }} · {{ loc.name }} ({{ machineCountLabel(loc.machine_count ?? 0) }})
              </option>
            </select>
          </div>

          <!-- Botón de Lote A4 de la sede -->
          <div class="vg-subtab-actions">
            <button
              type="button"
              class="vg-btn vg-btn-primary"
              @click="handleOpenBatchPrint"
              :disabled="!selectedLocation || machines.length === 0"
              title="Emitir hoja A4 con todos los códigos QR de esta sede"
              data-testid="fleet-btn-batch-print"
            >
              <VgIcon name="file-text" size="sm" />
              <span>Etiquetas de Sede (A4)</span>
            </button>
          </div>
        </div>

        <!-- Ficha de detalles de la sede activa -->
        <div
          v-if="selectedLocation"
          style="margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--color-hairline); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; font-size: 13px; color: var(--color-ink-muted);"
        >
          <div style="display: inline-flex; align-items: center; gap: 4px;">
            <VgIcon name="map-pin" size="sm" />
            <span style="color: var(--color-ink); font-weight: 600;">Dirección:</span>
            {{ selectedLocation.address || 'Sin dirección registrada' }}
          </div>
          <div style="display: inline-flex; align-items: center; gap: 4px;">
            <VgIcon name="phone" size="sm" />
            <span style="color: var(--color-ink); font-weight: 600;">Teléfono Maestro:</span>
            {{ selectedLocation.contact_phone || 'No configurado' }}
          </div>
          <div class="vg-num" style="font-weight: 600; color: var(--color-primary); display: inline-flex; align-items: center; gap: 4px;">
            <VgIcon name="layout-grid" size="sm" />
            Total: {{ installedMachinesLabel(metrics.total) }}
          </div>
        </div>
      </div>

      <!-- Barra de Filtros Rápidos de Máquinas -->
      <div
        class="vg-subtab-header"
        style="align-items: center; margin-bottom: 16px;"
      >
        <!-- Buscador por texto -->
        <div style="flex: 1 1 320px; max-width: 420px;">
          <input
            v-model="searchQuery"
            type="text"
            class="vg-input"
            placeholder="Buscar código, modelo o planta..."
            aria-label="Buscar máquina por código, modelo o planta"
            style="height: 34px; font-size: 13px;"
          />
        </div>

        <!-- Botones de filtro rápido -->
        <div class="vg-action-group">
          <button
            type="button"
            class="vg-btn vg-btn-sm"
            :class="filterStatus === 'ALL' ? 'vg-btn-primary' : 'vg-btn-secondary'"
            @click="filterStatus = 'ALL'"
          >
            Todas ({{ metrics.total }})
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-sm"
            :class="filterStatus === 'OPERATIONAL' ? 'vg-btn-primary' : 'vg-btn-secondary'"
            @click="filterStatus = 'OPERATIONAL'"
          >
            <VgIcon name="check-circle" size="sm" />
            Operativas ({{ metrics.operational }})
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-sm"
            :class="filterStatus === 'INCIDENT' ? 'vg-btn-primary' : 'vg-btn-secondary'"
            @click="filterStatus = 'INCIDENT'"
          >
            <VgIcon name="alert-triangle" size="sm" />
            Con Avería ({{ metrics.incidents }})
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-sm"
            :class="filterStatus === 'PERISHABLE' ? 'vg-btn-primary' : 'vg-btn-secondary'"
            @click="filterStatus = 'PERISHABLE'"
          >
            <VgIcon name="snowflake" size="sm" />
            Alimentos Frescos ({{ metrics.perishables }})
          </button>
        </div>
      </div>

      <!-- Estado de carga -->
      <div v-if="isLoadingMachines" style="text-align: center; padding: 40px; color: var(--color-ink-muted);">
        <p>Cargando máquinas de la sede...</p>
      </div>

      <!-- Mensaje si no hay máquinas -->
      <div
        v-else-if="filteredMachines.length === 0"
        class="vg-card vg-empty-state"
      >
        <span class="vg-empty-state__icon"><VgIcon name="search" size="lg" /></span>
        <p class="vg-empty-state__title">Sin resultados</p>
        <p class="vg-empty-state__desc">No se encontraron máquinas que coincidan con los filtros seleccionados.</p>
      </div>

      <!-- Cuadrícula de Máquinas del Parque -->
      <div
        v-else
        style="display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 16px;"
      >
        <div
          v-for="mach in filteredMachines"
          :key="mach.id"
          class="vg-card"
          style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px; display: flex; flex-direction: column; justify-content: space-between; box-shadow: var(--shadow-card);"
          :data-machine-code="mach.code"
        >
          <!-- Parte Superior de la Tarjeta -->
          <div>
            <!-- Código y Badge de Estado -->
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; gap: 8px;">
              <strong class="font-monospace" style="font-size: 16px; color: var(--color-ink); display: inline-flex; align-items: center; gap: 4px;">
                <VgIcon name="qr-code" size="sm" />
                {{ mach.code }}
              </strong>
              
              <!-- Badges de estado operativo -->
              <span
                v-if="mach.operational_status === 'OPERATIONAL'"
                style="background-color: var(--color-success-bg); color: var(--color-success-text); font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: var(--radius-badge); display: inline-flex; align-items: center; gap: 4px;"
              >
                <VgIcon name="check-circle" size="sm" />
                En Servicio
              </span>
              <span
                v-else-if="mach.operational_status === 'ACTIVE_INCIDENT'"
                style="background-color: var(--color-error-bg); color: var(--color-error-text); font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: var(--radius-badge); display: inline-flex; align-items: center; gap: 4px;"
              >
                <VgIcon name="alert-triangle" size="sm" />
                Avería #{{ mach.active_incident?.ticket_code || 'ACTIVA' }}
              </span>
              <span
                v-else-if="mach.operational_status === 'IN_WARRANTY'"
                style="background-color: var(--color-warning-bg); color: var(--color-warning-text); font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: var(--radius-badge); display: inline-flex; align-items: center; gap: 4px;"
              >
                <VgIcon name="clock" size="sm" />
                En Garantía (48h)
              </span>
            </div>

            <!-- Modelo y Tipo -->
            <div style="font-size: 14px; font-weight: 600; color: var(--color-ink-secondary); margin-bottom: 4px;">
              {{ mach.model }}
            </div>
            
            <!-- Ubicación en el edificio -->
            <div style="font-size: 12px; color: var(--color-ink-muted); margin-bottom: 10px; display: inline-flex; align-items: center; gap: 4px;">
              <VgIcon name="map-pin" size="sm" />
              {{ mach.floor_wing || 'Ubicación no detallada' }}
            </div>

            <!-- Alerta Sanitaria de Alimentos Perecederos (Art. II) -->
            <div
              v-if="mach.is_perishable"
              style="background-color: var(--color-info-bg); border: 1px solid var(--color-info-border); color: var(--color-info-text); border-radius: var(--radius-interactive); padding: 4px 8px; font-size: 11px; font-weight: 600; margin-bottom: 12px; display: inline-flex; align-items: center; gap: 4px;"
            >
              <VgIcon name="snowflake" size="sm" />
              Alimentos Frescos / Cadena de Frío
            </div>
          </div>

          <!-- Pie de la Tarjeta con Botón de Acción QR -->
          <div style="margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--color-hairline); display: flex; align-items: center; justify-content: flex-end;">
            <button
              type="button"
              class="vg-btn vg-btn-sm vg-btn-secondary"
              @click="handleOpenQr(mach)"
              :title="'Previsualizar, personalizar e imprimir etiqueta de la máquina ' + mach.code"
              :data-testid="'btn-qr-' + mach.code"
            >
              <VgIcon name="printer" size="sm" />
              <span>Imprimir QR</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  `
};
