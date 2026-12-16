/**
 * VendGuard - CoordinatorPreventiveDashboard (CoordinatorPreventiveDashboard.js)
 * 
 * Componente Vue 3 ESM para el Panel de Mando de Mantenimiento Preventivo y Checklists Sanitarios (M1).
 * Requisitos: RF-PREV-02, RF-PREV-06, Constitución Art. II.
 * 
 * Características:
 * 1. KPIs de semáforos de parque (Verde/Vigente, Amarillo/Próxima, Rojo/Vencida, Cuarentena, Pausa).
 * 2. Tasa de cumplimiento normativo global en porcentaje.
 * 3. Banner prioritario de Alerta Sanitaria ante máquinas en Cuarentena con tickets correctivos vinculados.
 * 4. Botón "Generar Preventivos Inminentes" (ventana anticipada de 5 días) con feedback en tiempo real.
 * 5. Navegación directa hacia el listado de órdenes filtrado.
 * 
 * Dogma Vanilla: Cero dependencias externas (Vue 3 ESM nativo).
 * Dualismo Lingüístico: Código en inglés, interfaz y mensajes en español.
 */

import { api } from '../api.js';
import { VgIcon } from './VgIcon.js';

export const CoordinatorPreventiveDashboard = {
  name: 'CoordinatorPreventiveDashboard',
  components: { VgIcon },
  emits: ['view-orders', 'open-settings', 'refresh'],
  data() {
    return {
      summary: {
        total_machines: 0,
        status_green: 0,
        status_yellow: 0,
        status_red: 0,
        status_quarantine: 0,
        status_seasonal_pause: 0,
        compliance_rate_percent: 100.0
      },
      urgentActions: {
        quarantine_machines: [],
        expired_orders_count: 0,
        due_soon_orders_count: 0
      },
      isLoading: false,
      isGenerating: false,
      errorMessage: '',
      successMessage: '',
      horizonDays: 5
    };
  },
  computed: {
    hasQuarantines() {
      return (this.summary.status_quarantine > 0) || 
             (this.urgentActions.quarantine_machines && this.urgentActions.quarantine_machines.length > 0);
    },
    hasUrgentAlerts() {
      return this.hasQuarantines || (this.urgentActions.expired_orders_count > 0);
    }
  },
  mounted() {
    this.loadDashboard();
  },
  methods: {
    /**
     * Carga el resumen de KPIs y acciones urgentes desde la API
     */
    async loadDashboard() {
      this.isLoading = true;
      this.errorMessage = '';

      try {
        const res = await api.coordinator.getPreventiveDashboard();
        const data = res?.data || res || {};

        if (data.summary) {
          this.summary = { ...this.summary, ...data.summary };
        }
        if (data.urgent_actions) {
          this.urgentActions = { ...this.urgentActions, ...data.urgent_actions };
        }
      } catch (err) {
        this.errorMessage = err.message || 'Error al cargar los indicadores de mantenimiento preventivo.';
      } finally {
        this.isLoading = false;
      }
    },

    /**
     * Dispara la generación automática anticipada de órdenes preventivas (RF-PREV-02, EARS 2.1)
     */
    async handleGenerateDue() {
      this.isGenerating = true;
      this.errorMessage = '';
      this.successMessage = '';

      try {
        const res = await api.coordinator.generateDuePreventiveOrders(this.horizonDays);
        const count = res?.data?.orders_generated_count ?? res?.orders_generated_count ?? 0;
        const msg = res?.message || `Se han generado ${count} órdenes de inspección preventiva para máquinas próximas a vencer.`;
        
        this.successMessage = msg;
        await this.loadDashboard();
        this.$emit('refresh');
      } catch (err) {
        this.errorMessage = err.message || 'No fue posible ejecutar la generación de órdenes preventivas.';
      } finally {
        this.isGenerating = false;
      }
    },

    /**
     * Emite evento para navegar a la pestaña de órdenes con un filtro específico
     * @param {string} statusFilter
     */
    navigateToOrders(statusFilter = '') {
      this.$emit('view-orders', { status: statusFilter });
    },

    /**
     * Emite evento para abrir modal de configuración preventiva
     */
    openSettingsModal() {
      this.$emit('open-settings');
    }
  },
  template: `
    <div class="vg-preventive-dashboard" style="display: flex; flex-direction: column; gap: 20px;">
      <!-- 1. Cabecera y Barra de Acciones Principales -->
      <div class="vg-card vg-subtab-header" style="padding: 20px; background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); box-shadow: var(--shadow-card);">
        <div>
          <h2 class="vg-subtab-title">
            <VgIcon name="shield-check" size="lg" />
            <span>Panel de Mando Preventivo y Sanitario</span>
          </h2>
          <p class="vg-subtab-subtitle">
            Supervisión higiénico-sanitaria del parque de máquinas y cumplimiento de periodicidades (RF-PREV-06, Art. II).
          </p>
        </div>

        <div class="vg-subtab-actions">
          <button
            type="button"
            class="vg-btn vg-btn-primary"
            :disabled="isGenerating"
            @click="handleGenerateDue"
            data-testid="btn-generate-due"
          >
            <VgIcon v-if="isGenerating" name="clock" size="sm" />
            <VgIcon name="zap" v-else size="sm" />
            <span v-if="isGenerating">Generando...</span>
            <span v-else>Generar Preventivos Inminentes</span>
          </button>

          <button
            type="button"
            class="vg-btn vg-btn-secondary"
            @click="openSettingsModal"
            data-testid="btn-preventive-settings"
          >
            <VgIcon name="settings" size="sm" />
            <span>Frecuencias Normativas</span>
          </button>

          <button
            type="button"
            class="vg-btn vg-btn-neutral"
            :disabled="isLoading"
            @click="loadDashboard"
            title="Actualizar datos"
            data-testid="btn-refresh-dashboard"
          >
            <VgIcon name="refresh-cw" size="sm" />
          </button>
        </div>
      </div>

      <!-- Alertas de estado / retroalimentación -->
      <div v-if="successMessage" class="vg-inline-note" style="background-color: var(--color-success-bg); border-color: var(--color-success-border); color: var(--color-success-text); display: flex; justify-content: space-between; align-items: center; gap: 12px;">
        <span style="display: inline-flex; align-items: center; gap: 6px;">
          <VgIcon name="check-circle" size="sm" />
          {{ successMessage }}
        </span>
        <button
          type="button"
          class="vg-btn vg-btn-icon vg-btn-ghost vg-btn-ghost-success"
          @click="successMessage = ''"
          title="Cerrar el aviso"
        ><VgIcon name="x" size="sm" /></button>
      </div>

      <div v-if="errorMessage" class="vg-inline-note" style="background-color: var(--color-error-bg); border-color: var(--color-error-border); color: var(--color-error-text); display: flex; justify-content: space-between; align-items: center; gap: 12px;">
        <span style="display: inline-flex; align-items: center; gap: 6px;">
          <VgIcon name="alert-triangle" size="sm" />
          {{ errorMessage }}
        </span>
        <button
          type="button"
          class="vg-btn vg-btn-icon vg-btn-ghost vg-btn-ghost-danger"
          @click="errorMessage = ''"
          title="Cerrar el aviso"
        ><VgIcon name="x" size="sm" /></button>
      </div>

      <!-- 2. BANNER PRIORITARIO: Cuarentena Sanitaria Activa (Art. II / RF-PREV-04) -->
      <div
        v-if="hasQuarantines"
        class="vg-quarantine-alert-banner"
        style="background: var(--color-error-bg); border: 2px solid var(--color-error); border-radius: var(--radius-card); padding: 18px 20px; box-shadow: var(--shadow-card); display: flex; flex-direction: column; gap: 14px;"
        data-testid="quarantine-alert-banner"
      >
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
          <div style="display: flex; align-items: center; gap: 12px;">
            <span style="color: var(--color-error);" aria-hidden="true"><VgIcon name="alert-triangle" size="lg" /></span>
            <div>
              <strong style="color: var(--color-error-text); font-size: 16px; font-family: var(--font-display); display: block;">
                ALERTA DE SEGURIDAD ALIMENTARIA (Art. II Constitución): {{ summary.status_quarantine || urgentActions.quarantine_machines.length }} MÁQUINA(S) EN CUARENTENA
              </strong>
              <span style="color: var(--color-error-text); font-size: 13px;">
                Estas unidades se encuentran bloqueadas para venta y reportes públicos por fallo crítico o rotura de frío.
              </span>
            </div>
          </div>

          <button
            type="button"
            class="vg-btn vg-btn-danger"
            @click="navigateToOrders('EXPIRED')"
          >
            Ver órdenes prioritarias
          </button>
        </div>

        <!-- Lista detallada de máquinas en cuarentena -->
        <div v-if="urgentActions.quarantine_machines && urgentActions.quarantine_machines.length > 0" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; margin-top: 4px;">
          <div
            v-for="mach in urgentActions.quarantine_machines"
            :key="mach.machine_id"
            style="background: var(--color-surface-card); border: 1px solid var(--color-error-border); border-radius: var(--radius-interactive); padding: 12px; display: flex; flex-direction: column; gap: 6px;"
          >
            <div style="display: flex; justify-content: space-between; align-items: baseline;">
              <strong style="color: var(--color-error-text); font-size: 14px;">{{ mach.machine_code }}</strong>
              <span style="background: var(--color-error-bg); color: var(--color-error-text); font-size: 11px; font-weight: bold; padding: 2px 6px; border-radius: var(--radius-interactive);">
                CUARENTENA
              </span>
            </div>
            <div style="font-size: 12px; color: var(--color-ink-secondary); display: inline-flex; align-items: center; gap: 4px;">
              <VgIcon name="map-pin" size="sm" />
              {{ mach.location_name }} — {{ mach.floor_wing || 'Planta general' }}
            </div>
            <div style="font-size: 12px; color: var(--color-error-text); background: var(--color-error-bg); padding: 6px; border-radius: var(--radius-interactive); border-left: 3px solid var(--color-error); display: inline-flex; align-items: center; gap: 4px;">
              <VgIcon name="alert-triangle" size="sm" />
              {{ mach.quarantine_reason || 'Riesgo higiénico / rotura térmica' }}
            </div>
            <div v-if="mach.active_incident_code" style="font-size: 11px; color: var(--color-ink-muted); display: flex; justify-content: space-between;">
              <span>Ticket Correctivo: <strong>{{ mach.active_incident_code }}</strong></span>
            </div>
          </div>
        </div>
      </div>

      <!-- 3. Tarjetas de Semáforos Sanitarios de Parque (RF-PREV-06, EARS 6.1) -->
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 16px;">
        <!-- Total de Máquinas -->
        <div class="vg-card" style="background: var(--color-surface-card); padding: 16px; border-radius: var(--radius-card); border: 1px solid var(--color-hairline); display: flex; flex-direction: column; gap: 6px;">
          <span style="font-size: 12px; font-weight: 700; color: var(--color-ink-muted); text-transform: uppercase;">Parque Total</span>
          <div class="vg-num" style="font-size: 28px; font-weight: 800; color: var(--color-ink); font-family: var(--font-display);">
            {{ summary.total_machines }}
          </div>
          <span style="font-size: 12px; color: var(--color-ink-muted);">Máquinas activas</span>
        </div>

        <!-- Semáforo Verde (Vigentes) -->
        <div
          class="vg-card"
          style="background: var(--color-success-bg); padding: 16px; border-radius: var(--radius-card); border: 1px solid var(--color-success-border); cursor: pointer; transition: transform 0.15s ease;"
          @click="navigateToOrders('COMPLETED')"
          title="Ver inspecciones conformes"
        >
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 12px; font-weight: 700; color: var(--color-success-text); text-transform: uppercase;">Vigente / OK</span>
            <span style="color: var(--color-success-text);"><VgIcon name="check-circle" size="lg" /></span>
          </div>
          <div class="vg-num" style="font-size: 28px; font-weight: 800; color: var(--color-success-text); font-family: var(--font-display); margin-top: 6px;">
            {{ summary.status_green }}
          </div>
          <span style="font-size: 12px; color: var(--color-success-text);">Inspección al día (&gt; 5d)</span>
        </div>

        <!-- Semáforo Amarillo (Próximas a vencer) -->
        <div
          class="vg-card"
          style="background: var(--color-warning-bg); padding: 16px; border-radius: var(--radius-card); border: 1px solid var(--color-warning-border); cursor: pointer; transition: transform 0.15s ease;"
          @click="navigateToOrders('PENDING_ASSIGNMENT')"
          title="Ver máquinas próximas a vencer"
        >
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 12px; font-weight: 700; color: var(--color-warning-text); text-transform: uppercase;">Próximas (≤ 5d)</span>
            <span style="color: var(--color-warning-text);"><VgIcon name="clock" size="lg" /></span>
          </div>
          <div class="vg-num" style="font-size: 28px; font-weight: 800; color: var(--color-warning-text); font-family: var(--font-display); margin-top: 6px;">
            {{ summary.status_yellow }}
          </div>
          <span style="font-size: 12px; color: var(--color-warning-text);">Requieren orden preventiva</span>
        </div>

        <!-- Semáforo Rojo (Vencidas) -->
        <div
          class="vg-card"
          style="background: var(--color-error-bg); padding: 16px; border-radius: var(--radius-card); border: 1px solid var(--color-error-border); cursor: pointer; transition: transform 0.15s ease;"
          @click="navigateToOrders('EXPIRED')"
          title="Ver inspecciones vencidas"
        >
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 12px; font-weight: 700; color: var(--color-error-text); text-transform: uppercase;">Vencidas</span>
            <span style="color: var(--color-error-text);"><VgIcon name="alert-triangle" size="lg" /></span>
          </div>
          <div class="vg-num" style="font-size: 28px; font-weight: 800; color: var(--color-error-text); font-family: var(--font-display); margin-top: 6px;">
            {{ summary.status_red }}
          </div>
          <span style="font-size: 12px; color: var(--color-error-text);">Plazo legal expirado</span>
        </div>

        <!-- Semáforo Cuarentena -->
        <div
          class="vg-card"
          style="background: var(--color-error-bg); padding: 16px; border-radius: var(--radius-card); border: 1px solid var(--color-error-border); cursor: pointer; transition: transform 0.15s ease;"
          @click="navigateToOrders('')"
          title="Ver máquinas en cuarentena"
        >
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 12px; font-weight: 700; color: var(--color-error-text); text-transform: uppercase;">Cuarentena</span>
            <span style="color: var(--color-error-text);"><VgIcon name="lock" size="lg" /></span>
          </div>
          <div class="vg-num" style="font-size: 28px; font-weight: 800; color: var(--color-error-text); font-family: var(--font-display); margin-top: 6px;">
            {{ summary.status_quarantine }}
          </div>
          <span style="font-size: 12px; color: var(--color-error-text);">Bloqueo sanitario Art. II</span>
        </div>

        <!-- Pausa Estacional -->
        <div class="vg-card" style="background: var(--color-surface-1); padding: 16px; border-radius: var(--radius-card); border: 1px solid var(--color-hairline); display: flex; flex-direction: column; gap: 6px;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 12px; font-weight: 700; color: var(--color-ink-secondary); text-transform: uppercase;">Pausa Estacional</span>
            <span style="color: var(--color-ink-muted);"><VgIcon name="pause-circle" size="lg" /></span>
          </div>
          <div class="vg-num" style="font-size: 28px; font-weight: 800; color: var(--color-ink); font-family: var(--font-display); margin-top: 6px;">
            {{ summary.status_seasonal_pause }}
          </div>
          <span style="font-size: 12px; color: var(--color-ink-muted);">Vacaciones justificadas</span>
        </div>
      </div>

      <!-- 4. Barra de Progreso y Tasa de Cumplimiento -->
      <div class="vg-modal-section" style="padding: 20px; display: flex; flex-direction: column; gap: 12px;">
        <div style="display: flex; justify-content: space-between; align-items: baseline;">
          <div>
            <strong style="font-size: 15px; color: var(--color-ink);">Tasa Global de Cumplimiento Sanitario</strong>
            <span style="font-size: 13px; color: var(--color-ink-muted); margin-left: 8px;">(Máquinas operativas con inspección vigente al día)</span>
          </div>
          <span class="vg-num" style="font-size: 20px; font-weight: 800; color: var(--color-primary); font-family: var(--font-display);">
            {{ Number(summary.compliance_rate_percent || 0).toFixed(1) }}%
          </span>
        </div>

        <!-- Barra visual -->
        <div style="height: 10px; width: 100%; background: var(--color-hairline); border-radius: var(--radius-badge); overflow: hidden;">
          <div
            :style="{
              width: Math.min(100, Math.max(0, summary.compliance_rate_percent || 0)) + '%',
              height: '100%',
              background: (summary.compliance_rate_percent >= 90) ? 'var(--color-success-text)' : (summary.compliance_rate_percent >= 75) ? 'var(--color-warning-text)' : 'var(--color-error-text)',
              transition: 'width 0.5s ease'
            }"
          ></div>
        </div>

        <!-- Enlaces rápidos a listado de órdenes -->
        <div style="display: flex; flex-wrap: wrap; gap: 16px; margin-top: 4px; font-size: 13px;">
          <a href="javascript:void(0)" @click="navigateToOrders('')" style="color: var(--color-primary); text-decoration: none; font-weight: 600; display: inline-flex; align-items: center; gap: 4px;">
            <VgIcon name="clipboard" size="sm" /> Ver todas las órdenes preventivas →
          </a>
          <a href="javascript:void(0)" @click="navigateToOrders('PENDING_ASSIGNMENT')" style="color: var(--color-warning-text); text-decoration: none; font-weight: 600; display: inline-flex; align-items: center; gap: 4px;">
            <VgIcon name="clock" size="sm" /> Órdenes pendientes de asignar ({{ urgentActions.due_soon_orders_count || 0 }}) →
          </a>
          <a href="javascript:void(0)" @click="navigateToOrders('EXPIRED')" style="color: var(--color-error-text); text-decoration: none; font-weight: 600; display: inline-flex; align-items: center; gap: 4px;">
            <VgIcon name="alert-triangle" size="sm" /> Órdenes vencidas ({{ urgentActions.expired_orders_count || 0 }}) →
          </a>
        </div>
      </div>
    </div>
  `
};
export default CoordinatorPreventiveDashboard;
