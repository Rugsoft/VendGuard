/**
 * VendGuard - AuditLogViewer Component (AuditLogViewer.js)
 * 
 * Visor cronológico reactivo e interactivo del Registro Inmutable de Auditoría (RF-05, EARS 5.3, 5.5).
 * Da estricto cumplimiento a la inmutabilidad de datos (RNF-03) y trazabilidad obligatoria de averías
 * y repuestos sustituidos (Art. III.3 y Art. V.1).
 * 
 * Características:
 * 1. Consulta cronológica con filtros por tipo de entidad, ID, acción, usuario y rango de fechas.
 * 2. Desglose amigable de transiciones de estado, diagnósticos técnicos y piezas sustituidas.
 * 3. Modal interactivo de inspección JSON para ver el payload íntegro de la auditoría.
 * 4. Paginación reactiva completa (página actual, límite de resultados y páginas totales).
 * 5. Descarga de datos en CSV con aviso del tope de seguridad de 10.000 filas (RF-06, EARS 6.2).
 * 
 * Dogma Vanilla: Vue 3 Options API vía ES Modules (cero dependencias de npm).
 */

import { api } from '../api.js';
import { VgIcon } from './VgIcon.js';
import {
  AUDIT_ENTITY_LABELS,
  getAuditActionBadge,
  getAuditActionGroups,
  getAuditEntityLabel
} from '../utils/AuditActionLabels.js';
import { formatDateTime } from '../utils/DateTimeFormat.js';

export const AuditLogViewer = {
  name: 'AuditLogViewer',
  components: { VgIcon },
  data() {
    return {
      events: [],
      isLoading: false,
      errorMessage: '',
      // Filtros
      filterEntityType: '',
      filterEntityId: '',
      filterAction: '',
      filterUserId: '',
      filterFrom: '',
      filterTo: '',
      // Paginación
      currentPage: 1,
      limit: 25,
      totalRecords: 0,
      totalPages: 1,
      // Inspección de evento
      selectedEvent: null,
      showDetailModal: false
    };
  },
  mounted() {
    this.fetchAuditEvents();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('keydown', this.handleKeydown);
    }
  },
  beforeUnmount() {
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('keydown', this.handleKeydown);
    }
  },
  computed: {
    /** Grouped catalogue of real audit actions (utils/AuditActionLabels.js). */
    actionFilterGroups() {
      return getAuditActionGroups();
    },
    /** Entity types of the audit_log enum, with their Spanish labels. */
    entityOptions() {
      return AUDIT_ENTITY_LABELS;
    },
    hasActiveFilters() {
      return Boolean(
        this.filterEntityType ||
        this.filterEntityId ||
        this.filterAction ||
        this.filterUserId ||
        this.filterFrom ||
        this.filterTo
      );
    }
  },
  methods: {
    async fetchAuditEvents(page = 1) {
      this.isLoading = true;
      this.errorMessage = '';
      this.currentPage = page;

      try {
        const params = {
          page: this.currentPage,
          limit: this.limit
        };

        if (this.filterEntityType) params.entity_type = this.filterEntityType;
        if (this.filterEntityId) params.entity_id = this.filterEntityId;
        if (this.filterAction) params.action = this.filterAction;
        if (this.filterUserId) params.user_id = this.filterUserId;
        if (this.filterFrom) params.from = this.filterFrom;
        if (this.filterTo) params.to = this.filterTo;

        const res = await api.auditLog.getEvents(params);
        const data = res?.data !== undefined ? res.data : res;
        if (data && (data.items || data.total_records !== undefined)) {
          this.events = data.items || [];
          this.totalRecords = data.total_records || 0;
          this.totalPages = data.total_pages || 1;
        } else {
          this.events = [];
          this.totalRecords = 0;
          this.totalPages = 1;
        }
      } catch (err) {
        this.errorMessage = err.message || 'Error al cargar el registro de auditoría.';
        this.events = [];
      } finally {
        this.isLoading = false;
      }
    },
    applyFilters() {
      this.fetchAuditEvents(1);
    },
    resetFilters() {
      this.filterEntityType = '';
      this.filterEntityId = '';
      this.filterAction = '';
      this.filterUserId = '';
      this.filterFrom = '';
      this.filterTo = '';
      this.fetchAuditEvents(1);
    },
    openEventDetail(event) {
      this.selectedEvent = event;
      this.showDetailModal = true;
    },
    closeEventDetail() {
      this.selectedEvent = null;
      this.showDetailModal = false;
    },
    handleKeydown(event) {
      if (event?.key === 'Escape' && this.showDetailModal) {
        this.closeEventDetail();
      }
    },
    /**
     * Badge of an action. Delegates to the shared catalogue so a row badge and the
     * filter option of the same action can never disagree (RF-05, EARS 5.5).
     */
    formatActionBadge(action) {
      return getAuditActionBadge(action);
    },
    /**
     * Formats the immutable audit timestamp for display (H-47-UI-09).
     * PostgreSQL TIMESTAMPTZ values with short offsets or microsecond
     * precision are normalised by the shared formatter.
     */
    formatTimestamp(value) {
      return formatDateTime(value);
    },
    formatEntityName(type, id) {
      if (type === 'TICKET') return `Avería #${id}`;
      if (type === 'MACHINE') return `Máquina #${id}`;
      if (type === 'LOCATION') return `Sede #${id}`;
      return `${getAuditEntityLabel(type)} #${id}`;
    },
    async downloadAuditCsv() {
      const params = {};
      if (this.filterEntityType) params.entity_type = this.filterEntityType;
      if (this.filterEntityId) params.entity_id = this.filterEntityId;
      if (this.filterAction) params.action = this.filterAction;
      if (this.filterUserId) params.user_id = this.filterUserId;
      if (this.filterFrom) params.from = this.filterFrom;
      if (this.filterTo) params.to = this.filterTo;

      try {
        if (typeof api.auditLog.downloadCsv === 'function') {
          await api.auditLog.downloadCsv(params);
        } else {
          const url = api.auditLog.exportCsvUrl(params);
          window.open(url, '_blank');
        }
      } catch (err) {
        const url = api.auditLog.exportCsvUrl(params);
        window.open(url, '_blank');
      }
    }
  },
  template: `
    <div class="vg-audit-viewer-card vg-card" style="background: var(--color-surface-card); border-radius: var(--radius-card); border: 1px solid var(--color-hairline); box-shadow: var(--shadow-card); overflow: hidden;">
      
      <!-- Cabecera de la Sección y Botón CSV -->
      <div class="vg-subtab-header" style="padding: 16px 20px; border-bottom: 1px solid var(--color-hairline); display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; background: var(--color-surface-card);">
        <div>
          <h3 style="margin: 0; font-size: 16px; font-weight: 700; color: var(--color-ink); display: flex; align-items: center; gap: 8px;">
            <VgIcon name="shield-check" size="sm" />
            <span>Registro Inmutable de Auditoría</span>
            <span class="vg-chip" style="font-size: 11px; padding: 2px 6px; background: var(--color-neutral-bg); color: var(--color-ink-secondary); border-radius: var(--radius-interactive); border: 1px solid var(--color-neutral-border); font-weight: 600;">Append-Only (Art. III.3)</span>
          </h3>
          <p class="vg-audit-subtitle" style="margin: 4px 0 0 0; font-size: 12px; color: var(--color-ink-muted);">
            Trazabilidad permanente de todas las intervenciones técnicas, cambios de estado y modificaciones del parque.
          </p>
        </div>

        <div class="vg-action-group" style="display: flex; gap: 8px; align-items: center;">
          <button
            type="button"
            class="vg-btn vg-btn-secondary"
            @click="downloadAuditCsv"
            title="Exportar archivo CSV con codificación UTF-8 BOM"
          >
            <VgIcon name="download" size="sm" />
            <span>Exportar CSV</span>
            <span v-if="totalRecords > 10000" style="font-size: 10px; color: var(--color-error-text); font-weight: 700;" title="Tope de seguridad alcanzado">(Tope 10k)</span>
          </button>
        </div>
      </div>

      <!-- Barra de Filtros de Auditoría -->
      <div class="audit-log-filters" style="padding: 14px 20px; border-bottom: 1px solid var(--color-hairline); background: var(--color-canvas); display: flex; flex-wrap: wrap; gap: 10px; align-items: center;">
        
        <!-- Filtro Entidad -->
        <select
          v-model="filterEntityType"
          @change="applyFilters"
          class="vg-input audit-filter-control"
          style="padding: 6px 10px; font-size: 13px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background: var(--color-surface-card); color: var(--color-ink);"
        >
          <option value="">Todas las Entidades</option>
          <option
            v-for="(entityLabel, entityCode) in entityOptions"
            :key="entityCode"
            :value="entityCode"
          >{{ entityLabel }}</option>
        </select>

        <!-- Filtro Acción -->
        <select
          v-model="filterAction"
          @change="applyFilters"
          class="vg-input audit-filter-control"
          style="padding: 6px 10px; font-size: 13px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background: var(--color-surface-card); color: var(--color-ink);"
        >
          <option value="">Todas las Acciones</option>
          <optgroup
            v-for="group in actionFilterGroups"
            :key="group.key"
            :label="group.label"
          >
            <option
              v-for="entry in group.actions"
              :key="entry.code"
              :value="entry.code"
            >{{ entry.label }}</option>
          </optgroup>
        </select>

        <!-- Filtro ID Entidad -->
        <input
          type="number"
          v-model="filterEntityId"
          placeholder="ID Entidad..."
          @keyup.enter="applyFilters"
          class="vg-input audit-filter-id"
          style="padding: 6px 10px; font-size: 13px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background: var(--color-surface-card);"
        />

        <!-- Filtro Rango de Fechas (agrupado para no partir la «a» en móvil) -->
        <div class="audit-date-range">
          <input
            type="date"
            v-model="filterFrom"
            @change="applyFilters"
            title="Fecha Desde"
            class="vg-input audit-filter-control"
            style="padding: 5px 8px; font-size: 12px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background: var(--color-surface-card);"
          />
          <span style="font-size: 12px; color: var(--color-ink-muted);">a</span>
          <input
            type="date"
            v-model="filterTo"
            @change="applyFilters"
            title="Fecha Hasta"
            class="vg-input audit-filter-control"
            style="padding: 5px 8px; font-size: 12px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background: var(--color-surface-card);"
          />
        </div>

        <button
          type="button"
          class="vg-btn vg-btn-primary"
          @click="applyFilters"
        >
          Filtrar
        </button>

        <button
          v-if="hasActiveFilters"
          type="button"
          class="vg-btn vg-btn-secondary"
          @click="resetFilters"
        >
          Limpiar
        </button>
      </div>

      <!-- Alerta si supera los 10.000 registros -->
      <div v-if="totalRecords > 10000" class="vg-alert vg-alert-warning vg-inline-note" style="padding: 8px 20px; border-bottom: 1px solid var(--color-warning-border); color: var(--color-warning-text); font-size: 12px; display: flex; align-items: center; gap: 8px;">
        <VgIcon name="alert-triangle" size="sm" />
        <span>El registro supera los 10.000 eventos ({{ totalRecords }} totales). La exportación CSV descargará los 10.000 más recientes. Por favor acote sus filtros de fecha para mayor precisión.</span>
      </div>

      <!-- Mensaje de Error -->
      <div v-if="errorMessage" class="vg-alert vg-alert-error vg-inline-note" style="padding: 16px 20px; font-size: 13px; border-bottom: 1px solid var(--color-error-border);">
        {{ errorMessage }}
      </div>

      <!-- Estado de Carga -->
      <div v-if="isLoading" class="vg-empty-state" style="padding: 40px; text-align: center; color: var(--color-primary); font-weight: 600;">
        Cargando eventos de auditoría inmutable...
      </div>

      <!-- Tabla de Eventos -->
      <div v-else class="vg-table-wrap">
        <table class="vg-table" style="width: 100%; border-collapse: collapse; font-size: 13px; text-align: left;">
          <thead>
            <tr style="background: var(--color-surface-card); border-bottom: 2px solid var(--color-hairline); color: var(--color-ink-secondary);">
              <th style="padding: 12px 16px; font-weight: 700; width: 80px;">Evento #</th>
              <th style="padding: 12px 16px; font-weight: 700; width: 150px;">Fecha y Hora</th>
              <th style="padding: 12px 16px; font-weight: 700; width: 140px;">Entidad</th>
              <th style="padding: 12px 16px; font-weight: 700;">Acción Registrada</th>
              <th style="padding: 12px 16px; font-weight: 700;">Usuario / Actor</th>
              <th style="padding: 12px 16px; font-weight: 700; text-align: right; width: 110px;">Detalles</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="events.length === 0">
              <td colspan="6" style="padding: 32px; text-align: center;">
                <div class="vg-empty-state">No se encontraron eventos de auditoría para los criterios seleccionados.</div>
              </td>
            </tr>

            <tr
              v-for="ev in events"
              :key="ev.id"
              style="border-bottom: 1px solid var(--color-hairline-soft); transition: background 0.15s ease;"
            >
              <td style="padding: 12px 16px; font-family: monospace; color: var(--color-ink-muted);">
                #{{ ev.id }}
              </td>
              <td style="padding: 12px 16px; font-size: 12px; color: var(--color-ink); white-space: nowrap;">
                {{ formatTimestamp(ev.timestamp) }}
              </td>
              <td style="padding: 12px 16px; font-weight: 600; color: var(--color-ink);">
                {{ formatEntityName(ev.entity_type, ev.entity_id) }}
              </td>
              <td style="padding: 12px 16px;">
                <span
                  :style="{ display: 'inline-block', padding: '3px 8px', borderRadius: 'var(--radius-interactive)', fontSize: '11px', fontWeight: '700', backgroundColor: formatActionBadge(ev.action).bg, color: formatActionBadge(ev.action).color, border: '1px solid ' + formatActionBadge(ev.action).border }"
                >
                  {{ formatActionBadge(ev.action).label }}
                </span>
                
                <!-- Resumen de diagnóstico rápido si es resolución -->
                <div v-if="ev.details && ev.details.diagnosis" style="font-size: 11px; color: var(--color-ink-secondary); margin-top: 4px; display: flex; align-items: center; gap: 4px;">
                  <VgIcon name="clipboard" size="sm" />
                  <em>{{ ev.details.diagnosis }}</em>
                </div>
              </td>
              <td style="padding: 12px 16px;">
                <div style="font-weight: 600; color: var(--color-ink);">
                  {{ ev.user?.name || 'Sistema / QR Público' }}
                </div>
                <div style="font-size: 11px; color: var(--color-ink-muted); margin-top: 2px;">
                  Rol: {{ ev.user?.role || 'SYSTEM' }}
                </div>
              </td>
              <td style="padding: 12px 16px; text-align: right;">
                <button
                  type="button"
                  class="vg-btn vg-btn-sm vg-btn-primary-outline audit-json-button"
                  @click="openEventDetail(ev)"
                >
                  <VgIcon name="search" size="sm" />
                  Ver JSON
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Paginación Reactiva -->
      <div style="padding: 14px 20px; border-top: 1px solid var(--color-hairline); background: var(--color-canvas); display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px;">
        <div style="font-size: 12px; color: var(--color-ink-muted);">
          Mostrando página <strong>{{ currentPage }}</strong> de <strong>{{ totalPages }}</strong> (Total: <strong>{{ totalRecords }}</strong> eventos registrados)
        </div>

        <div class="vg-action-group" style="display: flex; gap: 6px; align-items: center;">
          <button
            type="button"
            class="vg-btn vg-btn-sm vg-btn-secondary"
            :disabled="currentPage <= 1 || isLoading"
            @click="fetchAuditEvents(currentPage - 1)"
          >
            Anterior
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-sm vg-btn-secondary"
            :disabled="currentPage >= totalPages || isLoading"
            @click="fetchAuditEvents(currentPage + 1)"
          >
            Siguiente
          </button>
        </div>
      </div>

      <!-- Modal de Inspección de Evento y Payload JSON -->
      <div
        v-if="showDetailModal && selectedEvent"
        class="vg-modal-backdrop"
        style="position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); display: flex; justify-content: center; align-items: center; z-index: 1000; padding: 20px;"
      >
        <div class="vg-modal" style="background: var(--color-surface-card); border-radius: var(--radius-card); max-width: 650px; width: 100%; max-height: 85vh; display: flex; flex-direction: column; box-shadow: var(--shadow-modal); overflow: hidden;">
          
          <!-- Encabezado Modal -->
          <div class="vg-subtab-header" style="padding: 16px 20px; border-bottom: 1px solid var(--color-hairline); display: flex; justify-content: space-between; align-items: center; background: var(--color-canvas);">
            <h4 style="margin: 0; font-size: 15px; font-weight: 700; color: var(--color-ink); display: flex; align-items: center; gap: 8px;">
              <VgIcon name="search" size="sm" />
              Evento de Auditoría #{{ selectedEvent.id }}
            </h4>
            <button
              type="button"
              class="vg-btn vg-btn-icon vg-btn-ghost vg-btn-close"
              @click="closeEventDetail"
              aria-label="Cerrar"
            ></button>
          </div>

          <!-- Contenido Modal -->
          <div style="padding: 20px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; font-size: 13px;">
            
            <div class="vg-modal-section" style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; background: var(--color-neutral-bg); padding: 12px; border-radius: var(--radius-interactive);">
              <div><strong>Marca de Tiempo:</strong> {{ formatTimestamp(selectedEvent.timestamp) }}</div>
              <div><strong>Entidad:</strong> {{ formatEntityName(selectedEvent.entity_type, selectedEvent.entity_id) }}</div>
              <div><strong>Acción:</strong> {{ selectedEvent.action }}</div>
              <div><strong>Actor:</strong> {{ selectedEvent.user?.name || 'Sistema' }} ({{ selectedEvent.user?.role || 'SYSTEM' }})</div>
            </div>

            <!-- Resumen Técnico de Intervención (Constitución Art. V.1) -->
            <div v-if="selectedEvent.details && (selectedEvent.details.diagnosis || selectedEvent.details.solution)" class="vg-alert vg-alert-warning vg-inline-note" style="border-radius: var(--radius-interactive); padding: 12px;">
              <div style="font-weight: 700; color: var(--color-warning-text); margin-bottom: 6px; display: flex; align-items: center; gap: 6px;">
                <VgIcon name="clipboard" size="sm" />
                Datos Técnicos de Resolución Obligatorios (Art. III.3 / Art. V.1)
              </div>
              <div v-if="selectedEvent.details.diagnosis" style="margin-bottom: 4px;">
                <strong>Diagnóstico:</strong> {{ selectedEvent.details.diagnosis }}
              </div>
              <div v-if="selectedEvent.details.solution" style="margin-bottom: 4px;">
                <strong>Solución:</strong> {{ selectedEvent.details.solution }}
              </div>
              <div v-if="selectedEvent.details.parts_replaced && selectedEvent.details.parts_replaced.length">
                <strong>Piezas Sustituidas:</strong>
                <ul style="margin: 4px 0 0 16px; padding: 0;">
                  <li v-for="(p, idx) in selectedEvent.details.parts_replaced" :key="idx">{{ p }}</li>
                </ul>
              </div>
            </div>

            <!-- Payload JSON Íntegro -->
            <div>
              <div style="font-weight: 700; color: var(--color-ink-secondary); margin-bottom: 6px;">
                Payload JSON Inmutable:
              </div>
              <pre style="background: var(--color-ink); color: var(--color-surface-card); padding: 12px; border-radius: var(--radius-interactive); font-size: 11px; overflow-x: auto; max-height: 250px; font-family: monospace;">{{ JSON.stringify(selectedEvent, null, 2) }}</pre>
            </div>

          </div>

          <!-- Pie del Modal -->
          <div style="padding: 12px 20px; border-top: 1px solid var(--color-hairline); background: var(--color-canvas); text-align: right;">
            <button
              type="button"
              class="vg-btn vg-btn-primary"
              @click="closeEventDetail"
            >
              Cerrar
            </button>
          </div>

        </div>
      </div>

    </div>
  `
};

export default AuditLogViewer;
