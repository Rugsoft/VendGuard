/**
 * VendGuard - SiteSanitaryStatusTab (SiteSanitaryStatusTab.js)
 *
 * Pestaña de Estado Sanitario y Semáforos Higiénicos para el Portal de Responsable de Sede (RF-PREV-06, RF-PREV-07, Art. II, Art. V.4).
 * Cumple con:
 * - EARS 6.2: Muestra el semáforo sanitario de cada máquina del edificio, fecha de última desinfección y último registro térmico.
 * - EARS 7.1 y 7.2: Acciones directas para consultar y descargar el Certificado Sanitario Individual y el Certificado Global de Sede.
 * - EARS 7.3: Alerta visual prominente ante certificados en estado SUSPENDIDO o máquinas en CUARENTENA (Art. II).
 * - D3 / M46: primitivas M45 «Estudio Cálido», cero hex/emojis, error inline no destructivo (Q4/E1) y estado vacío accionable (Q8).
 * - Dogma Vanilla: Vue 3 ESM reactivo, sin dependencias externas.
 * - Dualismo Lingüístico: Lógica y nombres de métodos en inglés; textos, semáforos y mensajes en español.
 */

import { api } from '../api.js';
import { VgIcon } from './VgIcon.js';

export const SiteSanitaryStatusTab = {
  name: 'SiteSanitaryStatusTab',
  components: { VgIcon },
  emits: ['view-certificate', 'view-global-certificate'],
  data() {
    return {
      loading: false,
      error: '',
      statusData: null,
      activeFilter: 'all', // 'all' | 'quarantine_expired' | 'valid'
      searchQuery: ''
    };
  },
  computed: {
    location() {
      return this.statusData?.location || {};
    },
    globalStatus() {
      return this.statusData?.global_status || 'CONFORME';
    },
    hasQuarantineOrExpired() {
      return Boolean(this.statusData?.has_quarantine_or_expired);
    },
    isConformeConObservaciones() {
      return this.globalStatus === 'CONFORME_CON_OBSERVACIONES' && !this.hasQuarantineOrExpired;
    },
    machines() {
      return this.statusData?.machines || [];
    },
    counts() {
      const list = this.machines;
      return {
        total: list.length,
        green: list.filter(m => m.semaphore === 'GREEN').length,
        yellow: list.filter(m => m.semaphore === 'YELLOW').length,
        red: list.filter(m => m.semaphore === 'RED').length,
        quarantine: list.filter(m => m.semaphore === 'QUARANTINE').length,
        pause: list.filter(m => m.semaphore === 'SEASONAL_PAUSE').length
      };
    },
    filteredMachines() {
      let result = this.machines;

      // Filter by status
      if (this.activeFilter === 'quarantine_expired') {
        result = result.filter(m => m.semaphore === 'QUARANTINE' || m.semaphore === 'RED');
      } else if (this.activeFilter === 'valid') {
        result = result.filter(m => m.semaphore === 'GREEN' || m.semaphore === 'YELLOW');
      }

      // Filter by search query
      if (this.searchQuery.trim()) {
        const q = this.searchQuery.toLowerCase().trim();
        result = result.filter(m =>
          (m.code && m.code.toLowerCase().includes(q)) ||
          (m.model && m.model.toLowerCase().includes(q)) ||
          (m.floor_wing && m.floor_wing.toLowerCase().includes(q)) ||
          (m.machine_type && m.machine_type.toLowerCase().includes(q))
        );
      }

      return result;
    }
  },
  mounted() {
    this.loadStatus();
  },
  methods: {
    async loadStatus() {
      this.loading = true;
      this.error = '';
      try {
        const data = await api.site.getSanitaryStatus();
        this.statusData = data;
      } catch (err) {
        this.error = err.message || 'No se pudo cargar el estado higiénico-sanitario de la sede.';
      } finally {
        this.loading = false;
      }
    },

    setFilter(filter) {
      this.activeFilter = filter;
    },

    clearFilters() {
      this.activeFilter = 'all';
      this.searchQuery = '';
    },

    getSemaphoreMeta(semaphore, machine = null) {
      switch (semaphore) {
        case 'GREEN':
          return {
            label: 'VIGENTE',
            vgIcon: 'check-circle',
            color: 'var(--color-success-text)',
            bg: 'var(--color-success-bg)',
            border: 'var(--color-success-border)'
          };
        case 'YELLOW': {
          const pendingInitialInspection = machine !== null
            && typeof machine === 'object'
            && (machine.certificate_status === null
              || machine.certificate_status === undefined
              || machine.certificate_status === '');
          return {
            label: pendingInitialInspection ? 'INSPECCIÓN PENDIENTE' : 'PRÓXIMA A VENCER',
            vgIcon: 'clock',
            color: 'var(--color-warning-text)',
            bg: 'var(--color-warning-bg)',
            border: 'var(--color-warning-border)'
          };
        }
        case 'RED':
          return {
            label: 'VENCIDA',
            vgIcon: 'alert-triangle',
            color: 'var(--color-error-text)',
            bg: 'var(--color-error-bg)',
            border: 'var(--color-error-border)'
          };
        case 'QUARANTINE':
          return {
            label: 'CUARENTENA SANITARIA',
            vgIcon: 'ban',
            color: 'var(--color-error-text)',
            bg: 'var(--color-error-bg)',
            border: 'var(--color-error-border)'
          };
        case 'SEASONAL_PAUSE':
          return {
            label: 'PAUSA ESTACIONAL',
            vgIcon: 'pause-circle',
            color: 'var(--color-ink-secondary)',
            bg: 'var(--color-surface-1)',
            border: 'var(--color-hairline-soft)'
          };
        default:
          return {
            label: semaphore || 'DESCONOCIDO',
            vgIcon: 'info',
            color: 'var(--color-ink-secondary)',
            bg: 'var(--color-surface-1)',
            border: 'var(--color-hairline-soft)'
          };
      }
    },

    getSemaphoreBadge(semaphore, machine = null) {
      return this.getSemaphoreMeta(semaphore, machine);
    },

    formatDate(dateStr) {
      if (!dateStr) return 'N/D';
      try {
        const d = new Date(dateStr);
        return d.toLocaleDateString('es-ES', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric'
        });
      } catch (e) {
        return dateStr;
      }
    },

    /**
     * True only when the machine has an issued certificate (valid, expiring,
     * suspended or expired). A pending initial inspection has no certificate
     * yet, so the table must not offer a button that opens an error dialog
     * (H-47-UI-08).
     */
    hasOfficialCertificate(machine) {
      if (!machine || typeof machine !== 'object') return false;
      return Boolean(machine.certificate_status || machine.valid_until);
    },

    onViewCertificate(machine) {
      this.$emit('view-certificate', machine.code);
    },

    onViewGlobalCertificate() {
      this.$emit('view-global-certificate');
    }
  },
  template: `
    <div class="vg-site-sanitary-tab">
      <!-- Header & Actions (M45 primitives) -->
      <div class="vg-subtab-header">
        <div>
          <h2 class="vg-subtab-title">
            <VgIcon name="shield-check" size="md" />
            <span>Control Higiénico-Sanitario y Certificados</span>
          </h2>
          <p class="vg-subtab-subtitle">
            Supervisión periódica oficial de desinfección, control térmico de alimentos (Art. II) y certificados vigentes.
          </p>
        </div>

        <div class="vg-subtab-actions">
          <button
            type="button"
            class="vg-btn vg-btn-primary vg-btn-sm"
            :disabled="loading"
            @click="onViewGlobalCertificate"
          >
            <VgIcon name="file-text" size="sm" />
            <span>Certificado Global de Sede</span>
          </button>

          <button
            type="button"
            class="vg-btn vg-btn-secondary vg-btn-sm"
            :disabled="loading"
            @click="loadStatus"
          >
            <VgIcon name="refresh-cw" size="sm" />
            <span v-if="!loading">Actualizar</span>
            <span v-else>Cargando...</span>
          </button>
        </div>
      </div>

      <!-- Global Verdict Conditioned Alert (Art. II / RF-PREV-07) -->
      <div
        v-if="hasQuarantineOrExpired"
        role="alert"
        style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: var(--spacing-base); border-radius: var(--radius-card); margin-bottom: var(--spacing-base); display: flex; align-items: flex-start; gap: var(--spacing-md);"
      >
        <VgIcon name="alert-triangle" size="lg" />
        <div>
          <div style="font-family: var(--font-display); font-size: var(--font-size-body-md); font-weight: 700;">
            Dictamen general de sede: condicionado
          </div>
          <p style="margin: var(--spacing-xs) 0 0; font-family: var(--font-body); font-size: var(--font-size-body-sm); line-height: 1.5;">
            Se ha detectado al menos una máquina en <strong>cuarentena sanitaria</strong> o con inspección reglamentaria <strong>vencida</strong>.
            La aptitud higiénica global del edificio se encuentra condicionada hasta la completa subsanación de las incidencias técnicas.
          </p>
        </div>
      </div>

      <div
        v-else-if="statusData && isConformeConObservaciones"
        role="status"
        data-testid="site-sanitary-observations-banner"
        style="background-color: var(--color-warning-bg); border: 1px solid var(--color-warning-border); color: var(--color-warning-text); padding: var(--spacing-md); border-radius: var(--radius-card); margin-bottom: var(--spacing-base); display: flex; align-items: center; gap: var(--spacing-sm);"
      >
        <VgIcon name="clock" size="md" />
        <div style="font-family: var(--font-body); font-size: var(--font-size-body-sm); font-weight: 600;">
          Dictamen general de sede: conforme con observaciones. No se detectan incidencias críticas; existen inspecciones pendientes u observaciones secundarias de seguimiento.
        </div>
      </div>

      <div
        v-else-if="statusData && !hasQuarantineOrExpired"
        role="status"
        style="background-color: var(--color-success-bg); border: 1px solid var(--color-success-border); color: var(--color-success-text); padding: var(--spacing-md); border-radius: var(--radius-card); margin-bottom: var(--spacing-base); display: flex; align-items: center; gap: var(--spacing-sm);"
      >
        <VgIcon name="check-circle" size="md" />
        <div style="font-family: var(--font-body); font-size: var(--font-size-body-sm); font-weight: 600;">
          Dictamen general de sede: conforme. Todas las máquinas cumplen con el protocolo higiénico-sanitario vigente.
        </div>
      </div>

      <!-- KPI Summary Cards (hairline + tabular-nums) -->
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: var(--spacing-sm); margin-bottom: var(--spacing-base);">
        <div class="vg-card" style="padding: var(--spacing-sm) var(--spacing-md); text-align: center; border: 1px solid var(--color-hairline);">
          <div style="display: flex; align-items: center; justify-content: center; gap: 4px; font-size: var(--font-size-caption); text-transform: uppercase; font-weight: 700; color: var(--color-ink-muted);">
            <VgIcon name="layout-grid" size="sm" />
            <span>Total Máquinas</span>
          </div>
          <div class="vg-num" style="font-size: var(--font-size-heading-lg); font-weight: 700; color: var(--color-ink);">{{ counts.total }}</div>
        </div>

        <div class="vg-card" style="padding: var(--spacing-sm) var(--spacing-md); text-align: center; border: 1px solid var(--color-hairline);">
          <div style="display: flex; align-items: center; justify-content: center; gap: 4px; font-size: var(--font-size-caption); text-transform: uppercase; font-weight: 700; color: var(--color-success-text);">
            <VgIcon name="check-circle" size="sm" />
            <span>Vigentes</span>
          </div>
          <div class="vg-num" style="font-size: var(--font-size-heading-lg); font-weight: 700; color: var(--color-success-text);">{{ counts.green }}</div>
        </div>

        <div class="vg-card" style="padding: var(--spacing-sm) var(--spacing-md); text-align: center; border: 1px solid var(--color-hairline);">
          <div style="display: flex; align-items: center; justify-content: center; gap: 4px; font-size: var(--font-size-caption); text-transform: uppercase; font-weight: 700; color: var(--color-warning-text);">
            <VgIcon name="clock" size="sm" />
            <span>Próximas</span>
          </div>
          <div class="vg-num" style="font-size: var(--font-size-heading-lg); font-weight: 700; color: var(--color-warning-text);">{{ counts.yellow }}</div>
        </div>

        <div class="vg-card" style="padding: var(--spacing-sm) var(--spacing-md); text-align: center; border: 1px solid var(--color-hairline);">
          <div style="display: flex; align-items: center; justify-content: center; gap: 4px; font-size: var(--font-size-caption); text-transform: uppercase; font-weight: 700; color: var(--color-error-text);">
            <VgIcon name="alert-triangle" size="sm" />
            <span>Vencidas</span>
          </div>
          <div class="vg-num" style="font-size: var(--font-size-heading-lg); font-weight: 700; color: var(--color-error-text);">{{ counts.red }}</div>
        </div>

        <div class="vg-card" style="padding: var(--spacing-sm) var(--spacing-md); text-align: center; border: 1px solid var(--color-error-border); background-color: var(--color-error-bg);">
          <div style="display: flex; align-items: center; justify-content: center; gap: 4px; font-size: var(--font-size-caption); text-transform: uppercase; font-weight: 700; color: var(--color-error-text);">
            <VgIcon name="ban" size="sm" />
            <span>Cuarentenas</span>
          </div>
          <div class="vg-num" style="font-size: var(--font-size-heading-lg); font-weight: 700; color: var(--color-error-text);">{{ counts.quarantine }}</div>
        </div>

        <div v-if="counts.pause > 0" class="vg-card" style="padding: var(--spacing-sm) var(--spacing-md); text-align: center; border: 1px solid var(--color-hairline-soft); background-color: var(--color-surface-1);">
          <div style="display: flex; align-items: center; justify-content: center; gap: 4px; font-size: var(--font-size-caption); text-transform: uppercase; font-weight: 700; color: var(--color-ink-secondary);">
            <VgIcon name="pause-circle" size="sm" />
            <span>En Pausa</span>
          </div>
          <div class="vg-num" style="font-size: var(--font-size-heading-lg); font-weight: 700; color: var(--color-ink-secondary);">{{ counts.pause }}</div>
        </div>
      </div>

      <!-- Filters & Search Toolbar -->
      <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: var(--spacing-sm); margin-bottom: var(--spacing-base);">
        <div style="display: flex; flex-wrap: wrap; gap: var(--spacing-xs); background-color: var(--color-surface-1); padding: var(--spacing-xs); border-radius: var(--radius-badge);">
          <button
            type="button"
            class="vg-btn vg-btn-sm"
            data-testid="sanitary-filter-all"
            :class="activeFilter === 'all' ? 'vg-btn-primary' : 'vg-btn-secondary'"
            @click="setFilter('all')"
          >
            Todas ({{ counts.total }})
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-sm"
            data-testid="sanitary-filter-quarantine-expired"
            :class="activeFilter === 'quarantine_expired' ? 'vg-btn-primary' : 'vg-btn-secondary'"
            @click="setFilter('quarantine_expired')"
          >
            Cuarentena / Vencidas ({{ counts.quarantine + counts.red }})
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-sm"
            data-testid="sanitary-filter-valid"
            :class="activeFilter === 'valid' ? 'vg-btn-primary' : 'vg-btn-secondary'"
            @click="setFilter('valid')"
          >
            Vigentes o próximas ({{ counts.green + counts.yellow }})
          </button>
        </div>

        <div style="flex: 1; max-width: 280px;">
          <input
            v-model="searchQuery"
            type="text"
            class="vg-input"
            placeholder="Buscar por código o modelo..."
            aria-label="Buscar máquinas por código o modelo"
          />
        </div>
      </div>

      <!-- Inline Refresh Error Banner (Q4 / E1, preserves loaded list and filters) -->
      <div
        v-if="error && machines.length > 0"
        data-testid="site-sanitary-inline-error"
        role="alert"
        style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); border-radius: var(--radius-card); padding: var(--spacing-sm) var(--spacing-md); margin-bottom: var(--spacing-base); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--spacing-sm);"
      >
        <div style="display: flex; align-items: center; gap: var(--spacing-sm);">
          <VgIcon name="alert-triangle" size="sm" />
          <span>{{ error }}</span>
        </div>
        <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" @click="loadStatus">
          <VgIcon name="refresh-cw" size="sm" />
          <span>Reintentar</span>
        </button>
      </div>

      <!-- Loading / Error / Empty States -->
      <div v-if="loading && machines.length === 0" style="text-align: center; padding: var(--spacing-3xl) var(--spacing-base);">
        <VgIcon name="refresh-cw" size="md" />
        <p style="font-family: var(--font-body); font-size: var(--font-size-body-sm); color: var(--color-ink-secondary); margin-top: var(--spacing-sm);">
          Cargando estado higiénico y semáforos sanitarios...
        </p>
      </div>

      <div
        v-else-if="error && machines.length === 0"
        role="alert"
        style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: var(--spacing-base); border-radius: var(--radius-card); margin-bottom: var(--spacing-lg); text-align: center;"
      >
        <VgIcon name="alert-triangle" size="lg" />
        <p style="margin: var(--spacing-sm) 0;">{{ error }}</p>
        <button type="button" class="vg-btn vg-btn-secondary" @click="loadStatus">
          <VgIcon name="refresh-cw" size="sm" />
          <span>Reintentar</span>
        </button>
      </div>

      <div
        v-else-if="filteredMachines.length === 0"
        class="vg-empty-state"
        data-testid="site-sanitary-empty-state"
      >
        <div class="vg-empty-state__icon">
          <VgIcon name="search" size="md" />
        </div>
        <p class="vg-empty-state__title">
          {{ counts.total > 0 ? 'No se encontraron máquinas con el filtro seleccionado.' : 'Sin máquinas registradas' }}
        </p>
        <p class="vg-empty-state__description">
          {{ counts.total > 0 ? 'Prueba otro filtro o limpia la búsqueda para ver todos los equipos de la sede.' : 'Esta sede todavía no tiene máquinas dadas de alta en el sistema.' }}
        </p>
        <button
          v-if="counts.total > 0"
          type="button"
          class="vg-btn vg-btn-primary"
          data-testid="btn-clear-sanitary-filter"
          @click="clearFilters"
        >
          <VgIcon name="refresh-cw" size="sm" />
          <span>Limpiar filtros</span>
        </button>
      </div>

      <!-- Sanitary Table (7 columns inside contained horizontal scroll wrap) -->
      <div v-else class="vg-table-wrap" data-testid="site-sanitary-table-wrap">
        <table class="vg-table" style="min-width: 820px;">
          <thead>
            <tr>
              <th>Máquina</th>
              <th>Ubicación</th>
              <th style="text-align: center;">Semáforo Sanitario</th>
              <th>Última Desinfección</th>
              <th>Temperatura Sonda</th>
              <th>Vigencia</th>
              <th style="text-align: right;">Certificado Oficial</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="mach in filteredMachines"
              :key="mach.code"
              :style="{ backgroundColor: mach.semaphore === 'QUARANTINE' ? 'var(--color-error-bg)' : 'transparent' }"
            >
              <!-- Machine Code & Model -->
              <td>
                <div style="font-family: monospace; font-weight: 700; color: var(--color-ink); font-size: var(--font-size-body-sm);">
                  {{ mach.code }}
                </div>
                <div style="font-size: var(--font-size-caption); color: var(--color-ink-muted);">
                  {{ mach.model || 'Vending' }}
                </div>
              </td>

              <!-- Location -->
              <td style="color: var(--color-ink-secondary);">
                {{ mach.floor_wing || 'Planta General' }}
              </td>

              <!-- Semaphore Badge -->
              <td style="text-align: center;">
                <span
                  :style="{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    borderRadius: 'var(--radius-badge)',
                    fontSize: 'var(--font-size-caption)',
                    fontWeight: '700',
                    letterSpacing: '0.03em',
                    backgroundColor: getSemaphoreMeta(mach.semaphore, mach).bg,
                    color: getSemaphoreMeta(mach.semaphore, mach).color,
                    border: '1px solid ' + getSemaphoreMeta(mach.semaphore, mach).border
                  }"
                >
                  <VgIcon :name="getSemaphoreMeta(mach.semaphore, mach).vgIcon" size="sm" />
                  <span>{{ getSemaphoreMeta(mach.semaphore, mach).label }}</span>
                </span>
                <div v-if="mach.notice" style="font-size: var(--font-size-caption); color: var(--color-error-text); margin-top: 4px; font-weight: 600;">
                  {{ mach.notice }}
                </div>
              </td>

              <!-- Last Inspection / Disinfection -->
              <td class="vg-num" style="color: var(--color-ink-secondary);">
                {{ formatDate(mach.last_inspection_date) }}
              </td>

              <!-- Probe Temperature -->
              <td>
                <span
                  v-if="mach.last_temperature_celsius !== null && mach.last_temperature_celsius !== undefined"
                  class="vg-num"
                  :style="{
                    fontWeight: '700',
                    color: mach.last_temperature_celsius > 4.0 ? 'var(--color-error-text)' : 'var(--color-success-text)'
                  }"
                >
                  {{ mach.last_temperature_celsius }} °C
                </span>
                <span v-else style="color: var(--color-ink-muted);">N/A</span>
              </td>

              <!-- Valid Until -->
              <td class="vg-num">
                <span v-if="mach.valid_until">
                  {{ formatDate(mach.valid_until) }}
                </span>
                <span v-else-if="mach.semaphore === 'QUARANTINE'" style="color: var(--color-error-text); font-weight: 700;">
                  Bloqueada
                </span>
                <span v-else style="color: var(--color-ink-muted);">-</span>
              </td>

              <!-- Certificate Action Button -->
              <td style="text-align: right;">
                <button
                  v-if="hasOfficialCertificate(mach)"
                  type="button"
                  class="vg-btn vg-btn-secondary vg-btn-sm"
                  @click="onViewCertificate(mach)"
                >
                  <VgIcon name="file-text" size="sm" />
                  <span>Ver Certificado</span>
                </button>
                <span
                  v-else
                  class="vg-inline-note"
                  style="display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;"
                  data-testid="sanitary-certificate-pending"
                >
                  <VgIcon name="clock" size="sm" /> Sin certificado
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  `
};

export default SiteSanitaryStatusTab;
