/**
 * VendGuard - MetricBreakdownTable Component (MetricBreakdownTable.js)
 * 
 * Tabla analítica reactiva para el desglose multidimensional de MTTR y volúmenes (RF-02, EARS 2.2 - 2.6).
 * 
 * Características:
 * 1. Pestañas de dimensión: Sedes Clientes, Técnicos de Ruta, Tipos de Máquina y Tipologías de Avería.
 * 2. Señalización sanitaria de Alimentos Perecederos (Art. II): distintivo prioritario y advertencia visual si supera 4h.
 * 3. Identificación visual de entidades inactivas con el distintivo "(Inactivo)" (EARS 2.6).
 * 4. Buscador reactivo por texto para filtrar rápidamente las filas de la tabla activa.
 * 5. Indicadores claros de cumplimiento de acuerdos de nivel de servicio (SLA).
 * 
 * Dogma Vanilla: Vue 3 Options API vía ES Modules (cero dependencias de npm).
 */

import { VgIcon } from './VgIcon.js';

export const MetricBreakdownTable = {
  name: 'MetricBreakdownTable',
  components: { VgIcon },
  props: {
    breakdown: {
      type: Object,
      default: () => ({})
    },
    isLoading: {
      type: Boolean,
      default: false
    }
  },
  data() {
    return {
      activeTab: 'location', // 'location' | 'technician' | 'machine_type' | 'category'
      searchQuery: ''
    };
  },
  computed: {
    locations() {
      return this.breakdown?.by_location || [];
    },
    technicians() {
      return this.breakdown?.by_technician || [];
    },
    machineTypes() {
      return this.breakdown?.by_machine_type || [];
    },
    categories() {
      return this.breakdown?.by_category || [];
    },
    filteredItems() {
      const q = this.searchQuery.trim().toLowerCase();

      if (this.activeTab === 'location') {
        return this.locations.filter(item => {
          if (!q) return true;
          const name = (item.location_name || '').toLowerCase();
          const code = (item.site_code || '').toLowerCase();
          return name.includes(q) || code.includes(q);
        });
      }

      if (this.activeTab === 'technician') {
        return this.technicians.filter(item => {
          if (!q) return true;
          const name = (item.technician_name || item.display_name || '').toLowerCase();
          return name.includes(q);
        });
      }

      if (this.activeTab === 'machine_type') {
        return this.machineTypes.filter(item => {
          if (!q) return true;
          const name = (item.display_name || item.machine_type || '').toLowerCase();
          return name.includes(q);
        });
      }

      if (this.activeTab === 'category') {
        return this.categories.filter(item => {
          if (!q) return true;
          const raw = (item.category || '').toLowerCase();
          const label = (this.formatCategoryName(item.category) || '').toLowerCase();
          return raw.includes(q) || label.includes(q);
        });
      }

      return [];
    }
  },
  methods: {
    formatCategoryName(category) {
      const map = {
        'TEMPERATURE_COLD': 'Refrigeración y Frío (Sanitario)',
        'PAYMENT_SYSTEM': 'Sistema de Pago y Billetero',
        'PRODUCT_JAM': 'Atasco Mecánico de Producto',
        'DISPLAY_KEYPAD': 'Pantalla, Teclado y Botonera',
        'POWER_ELECTRICAL': 'Alimentación Eléctrica / Apagada',
        'OTHER': 'Otras Incidencias'
      };
      return map[category] || category || 'General';
    },
    getSlaBadge(status, hours, target) {
      if (status === 'BREACHED') {
        return {
          label: 'Incumple',
          bg: 'var(--color-error-bg)',
          color: 'var(--color-error-text)',
          border: 'var(--color-error-border)'
        };
      }
      if (status === 'COMPLIANT') {
        return {
          label: 'Cumple',
          bg: 'var(--color-success-bg)',
          color: 'var(--color-success-text)',
          border: 'var(--color-success-border)'
        };
      }
      return {
        label: 'Sin datos',
        bg: 'var(--color-neutral-bg)',
        color: 'var(--color-ink-muted)',
        border: 'var(--color-neutral-border)'
      };
    }
  },
  template: `
    <div class="vg-breakdown-card vg-card" style="background: var(--color-surface-card); border-radius: var(--radius-card); border: 1px solid var(--color-hairline); box-shadow: var(--shadow-card); overflow: hidden;">
      
      <!-- Barra Superior: Selector de Dimensión y Buscador -->
      <div class="vg-subtab-header" style="padding: 16px 20px; border-bottom: 1px solid var(--color-hairline); display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; background: var(--color-canvas);">
        
        <!-- Pestañas de Dimensión -->
        <div class="vg-action-group vg-subtabs-scroll" role="group" aria-label="Dimensiones de análisis" style="display: flex; gap: 4px; background: var(--color-info-bg); padding: 3px; border-radius: var(--radius-interactive);">
          <button
            type="button"
            class="vg-btn vg-btn-sm"
            :class="activeTab === 'location' ? 'vg-btn-primary' : 'vg-btn-secondary'"
            @click="activeTab = 'location'"
          >
            <VgIcon name="building" size="sm" />
            Por Sede ({{ locations.length }})
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-sm"
            :class="activeTab === 'technician' ? 'vg-btn-primary' : 'vg-btn-secondary'"
            @click="activeTab = 'technician'"
          >
            <VgIcon name="wrench" size="sm" />
            Por Técnico ({{ technicians.length }})
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-sm"
            :class="activeTab === 'machine_type' ? 'vg-btn-primary' : 'vg-btn-secondary'"
            @click="activeTab = 'machine_type'"
          >
            <VgIcon name="snowflake" size="sm" />
            Tipos de Máquina ({{ machineTypes.length }})
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-sm"
            :class="activeTab === 'category' ? 'vg-btn-primary' : 'vg-btn-secondary'"
            @click="activeTab = 'category'"
          >
            <VgIcon name="alert-triangle" size="sm" />
            Por Avería ({{ categories.length }})
          </button>
        </div>

        <!-- Buscador Reactivo -->
        <div style="position: relative; min-width: 220px;">
          <input
            type="text"
            v-model="searchQuery"
            placeholder="Filtrar resultados..."
            class="vg-input"
            style="width: 100%; padding: 7px 12px 7px 30px; font-size: 13px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); outline: none;"
          />
          <span style="position: absolute; left: 10px; top: 8px; font-size: 13px; color: var(--color-ink-muted);" aria-hidden="true">
            <VgIcon name="search" size="sm" />
          </span>
        </div>

      </div>

      <!-- Estado de Carga -->
      <div v-if="isLoading" class="vg-empty-state" style="padding: 40px; text-align: center; color: var(--color-primary); font-weight: 600;">
        Cargando desglose analítico...
      </div>

      <!-- Tabla de Datos -->
      <div v-else class="vg-table-wrap metric-breakdown-wrap">
        <p class="vg-table-scroll-hint" data-testid="breakdown-scroll-hint">Desliza horizontalmente para ver más columnas →</p>
        
        <table class="vg-table metric-breakdown-table" style="width: 100%; border-collapse: collapse; font-size: 13px; text-align: left;">
          
          <!-- Encabezados de Columna -->
          <thead>
            <tr style="background: var(--color-surface-card); border-bottom: 2px solid var(--color-hairline); color: var(--color-ink-secondary);">
              <th style="padding: 12px 16px; font-weight: 700;">
                <span v-if="activeTab === 'location'">Sede Cliente</span>
                <span v-else-if="activeTab === 'technician'">Técnico Asignado</span>
                <span v-else-if="activeTab === 'machine_type'">Tipo de Máquina</span>
                <span v-else>Tipología de Avería</span>
              </th>
              <th style="padding: 12px 16px; font-weight: 700; text-align: center;">Incidencias Resueltas</th>
              <th v-if="activeTab === 'technician'" style="padding: 12px 16px; font-weight: 700; text-align: center;" title="Reintervenciones por garantía (Art. V.6): averías reabiertas dentro de las 48h posteriores a la resolución del técnico. Indicador de reincidencia: no es carga pendiente ni afecta al MTTR.">
                Reinterv. 48h
              </th>
              <th style="padding: 12px 16px; font-weight: 700;">MTTR Formateado</th>
              <th style="padding: 12px 16px; font-weight: 700;">MTTR (Horas)</th>
              <th v-if="activeTab === 'location'" style="padding: 12px 16px; font-weight: 700;">Nivel SLA</th>
              <th v-if="activeTab !== 'category' && activeTab !== 'technician'" style="padding: 12px 16px; font-weight: 700;">Objetivo Nominal</th>
              <th v-if="activeTab === 'location'" style="padding: 12px 16px; font-weight: 700; text-align: center;">Brechas SLA</th>
              <th v-if="activeTab !== 'category' && activeTab !== 'technician'" style="padding: 12px 16px; font-weight: 700;">Estado SLA</th>
            </tr>
          </thead>

          <!-- Cuerpo de la Tabla -->
          <tbody>
            
            <tr v-if="filteredItems.length === 0">
              <td :colspan="activeTab === 'location' ? 8 : (activeTab === 'technician' ? 5 : (activeTab === 'category' ? 4 : 6))" style="padding: 32px; text-align: center;">
                <div class="vg-empty-state">No se encontraron registros para el filtro seleccionado.</div>
              </td>
            </tr>

            <!-- 1. Filas de Sedes -->
            <template v-if="activeTab === 'location'">
              <tr
                v-for="item in filteredItems"
                :key="item.location_id"
                style="border-bottom: 1px solid var(--color-hairline-soft); transition: background 0.15s ease;"
                :style="{ backgroundColor: !item.is_active ? 'var(--color-surface-1)' : 'var(--color-surface-card)' }"
              >
                <td style="padding: 12px 16px;">
                  <div style="font-weight: 600; color: var(--color-ink);">
                    {{ item.location_name }}
                    <span v-if="!item.is_active" class="vg-chip" style="display: inline-block; margin-left: 6px; padding: 2px 6px; font-size: 11px; background: var(--color-neutral-bg); color: var(--color-ink-secondary); border-radius: var(--radius-interactive); font-weight: 500;">(Inactivo)</span>
                  </div>
                  <div style="font-size: 11px; color: var(--color-ink-muted); margin-top: 2px;">
                    Código: {{ item.site_code }}
                  </div>
                </td>
                <td style="padding: 12px 16px; text-align: center; font-weight: 600;">
                  {{ item.tickets_resolved }}
                </td>
                <td style="padding: 12px 16px; font-weight: 600; color: var(--color-primary);">
                  {{ item.mttr_formatted }}
                </td>
                <td style="padding: 12px 16px; color: var(--color-ink-secondary);">
                  {{ item.mttr_hours !== null && item.mttr_hours !== undefined ? item.mttr_hours + 'h' : 'N/A' }}
                </td>
                <td style="padding: 12px 16px;">
                  <span class="vg-chip" data-testid="breakdown-sla-tier">{{ item.sla_tier_label || item.sla_tier || 'Sin contrato' }}</span>
                </td>
                <td style="padding: 12px 16px; color: var(--color-ink-muted);">
                  {{ item.sla_target_hours || 24.0 }}h
                </td>
                <td style="padding: 12px 16px; text-align: center; font-weight: 700;" :style="{ color: Number(item.sla_breaches || 0) > 0 ? 'var(--color-error-text)' : 'var(--color-ink-muted)' }" data-testid="breakdown-sla-breaches">
                  {{ item.sla_breaches ?? 0 }}
                </td>
                <td style="padding: 12px 16px;">
                  <span
                    :style="{ display: 'inline-block', padding: '3px 8px', borderRadius: 'var(--radius-interactive)', fontSize: '11px', fontWeight: '700', backgroundColor: getSlaBadge(item.sla_status, item.mttr_hours, item.sla_target_hours || 24.0).bg, color: getSlaBadge(item.sla_status, item.mttr_hours, item.sla_target_hours || 24.0).color, border: '1px solid ' + getSlaBadge(item.sla_status, item.mttr_hours, item.sla_target_hours || 24.0).border }"
                  >
                    {{ getSlaBadge(item.sla_status, item.mttr_hours, item.sla_target_hours || 24.0).label }}
                  </span>
                </td>
              </tr>
            </template>

            <!-- 2. Filas de Técnicos -->
            <template v-else-if="activeTab === 'technician'">
              <tr
                v-for="item in filteredItems"
                :key="item.technician_id"
                style="border-bottom: 1px solid var(--color-hairline-soft);"
                :style="{ backgroundColor: !item.is_active ? 'var(--color-surface-1)' : 'var(--color-surface-card)' }"
              >
                <td style="padding: 12px 16px;">
                  <div style="font-weight: 600; color: var(--color-ink);">
                    {{ item.technician_name }}
                    <span v-if="!item.is_active" class="vg-chip" style="display: inline-block; margin-left: 6px; padding: 2px 6px; font-size: 11px; background: var(--color-neutral-bg); color: var(--color-ink-secondary); border-radius: var(--radius-interactive); font-weight: 500;">(Inactivo)</span>
                  </div>
                  <div style="font-size: 11px; color: var(--color-ink-muted); margin-top: 2px;">
                    ID Técnico: #{{ item.technician_id }}
                  </div>
                </td>
                <td style="padding: 12px 16px; text-align: center; font-weight: 600;">
                  {{ item.tickets_resolved }}
                </td>
                <td style="padding: 12px 16px; text-align: center;">
                  <span
                    v-if="Number(item.warranty_reopens || 0) > 0"
                    class="vg-chip"
                    style="display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: var(--radius-interactive); font-size: 11px; font-weight: 700; background: var(--color-warning-bg); color: var(--color-warning-text); border: 1px solid var(--color-warning-border);"
                    title="Reintervenciones por garantía: averías reabiertas dentro de las 48h posteriores a la resolución. Indicador de reincidencia del fallo: no es carga pendiente ni afecta al MTTR."
                  >
                    <VgIcon name="shield-check" size="sm" />
                    {{ item.warranty_reopens }}
                  </span>
                  <span v-else style="color: var(--color-ink-muted);">0</span>
                </td>
                <td style="padding: 12px 16px; font-weight: 600; color: var(--color-primary);">
                  {{ item.mttr_formatted }}
                </td>
                <td style="padding: 12px 16px; color: var(--color-ink-secondary);">
                  {{ item.mttr_hours !== null && item.mttr_hours !== undefined ? item.mttr_hours + 'h' : 'N/A' }}
                </td>
              </tr>
            </template>

            <!-- 3. Filas de Tipos de Máquina (con Marcado Especial Alimentos Perecederos) -->
            <template v-else-if="activeTab === 'machine_type'">
              <tr
                v-for="item in filteredItems"
                :key="item.machine_type"
                style="border-bottom: 1px solid var(--color-hairline-soft);"
                :style="{ backgroundColor: item.is_perishable ? (item.sla_status === 'BREACHED' ? 'var(--color-error-bg)' : 'var(--color-warning-bg)') : 'var(--color-surface-card)' }"
              >
                <td style="padding: 12px 16px;">
                  <div style="font-weight: 600; color: var(--color-ink); display: flex; align-items: center; gap: 6px;">
                    <span>{{ item.display_name }}</span>
                    <span v-if="item.is_perishable" class="vg-chip" style="display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; font-size: 11px; background: var(--color-warning-bg); color: var(--color-warning-text); border: 1px solid var(--color-warning-border); border-radius: var(--radius-interactive); font-weight: 700;">
                      <VgIcon name="snowflake" size="sm" />
                      Perecedero (Art. II)
                    </span>
                  </div>
                  <div style="font-size: 11px; color: var(--color-ink-muted); margin-top: 2px;">
                    Clave: {{ item.machine_type }}
                  </div>
                </td>
                <td style="padding: 12px 16px; text-align: center; font-weight: 600;">
                  {{ item.tickets_resolved }}
                </td>
                <td style="padding: 12px 16px; font-weight: 600;" :style="{ color: item.is_perishable && item.sla_status === 'BREACHED' ? 'var(--color-error-text)' : 'var(--color-primary)' }">
                  {{ item.mttr_formatted }}
                </td>
                <td style="padding: 12px 16px; font-weight: 600;" :style="{ color: item.is_perishable && item.sla_status === 'BREACHED' ? 'var(--color-error-text)' : 'var(--color-ink-secondary)' }">
                  {{ item.mttr_hours !== null && item.mttr_hours !== undefined ? item.mttr_hours + 'h' : 'N/A' }}
                </td>
                <td style="padding: 12px 16px; font-weight: 600;" :style="{ color: item.is_perishable ? 'var(--color-warning-text)' : 'var(--color-ink-muted)' }">
                  {{ item.sla_target_hours || (item.is_perishable ? 4.0 : 24.0) }}h
                </td>
                <td style="padding: 12px 16px;">
                  <span
                    :style="{ display: 'inline-block', padding: '3px 8px', borderRadius: 'var(--radius-interactive)', fontSize: '11px', fontWeight: '700', backgroundColor: getSlaBadge(item.sla_status, item.mttr_hours, item.sla_target_hours || (item.is_perishable ? 4.0 : 24.0)).bg, color: getSlaBadge(item.sla_status, item.mttr_hours, item.sla_target_hours || (item.is_perishable ? 4.0 : 24.0)).color, border: '1px solid ' + getSlaBadge(item.sla_status, item.mttr_hours, item.sla_target_hours || (item.is_perishable ? 4.0 : 24.0)).border }"
                  >
                    {{ getSlaBadge(item.sla_status, item.mttr_hours, item.sla_target_hours || (item.is_perishable ? 4.0 : 24.0)).label }}
                  </span>
                </td>
              </tr>
            </template>

            <!-- 4. Filas de Tipologías de Avería -->
            <template v-else-if="activeTab === 'category'">
              <tr
                v-for="item in filteredItems"
                :key="item.category"
                style="border-bottom: 1px solid var(--color-hairline-soft);"
              >
                <td style="padding: 12px 16px;">
                  <div style="font-weight: 600; color: var(--color-ink);">
                    {{ formatCategoryName(item.category) }}
                  </div>
                  <div style="font-size: 11px; color: var(--color-ink-muted); margin-top: 2px;">
                    Código: {{ item.category }}
                  </div>
                </td>
                <td style="padding: 12px 16px; text-align: center; font-weight: 600;">
                  {{ item.tickets_resolved }}
                </td>
                <td style="padding: 12px 16px; font-weight: 600; color: var(--color-primary);">
                  {{ item.mttr_formatted }}
                </td>
                <td style="padding: 12px 16px; color: var(--color-ink-secondary);">
                  {{ item.mttr_minutes !== null ? (item.mttr_minutes / 60).toFixed(1) + 'h' : 'N/A' }}
                </td>
              </tr>
            </template>

          </tbody>

        </table>

      </div>

    </div>
  `
};

export default MetricBreakdownTable;
