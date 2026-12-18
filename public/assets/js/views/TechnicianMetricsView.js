/**
 * VendGuard - TechnicianMetricsView Component (TechnicianMetricsView.js)
 *
 * Panel Móvil de Rendimiento Individual para el Técnico de Ruta (RF-04, EARS 4.1, 4.3).
 * Da cumplimiento estricto al principio constitucional de Mínimo Privilegio (Art. V.4):
 * - Visualización exclusiva de las métricas propias del técnico autenticado.
 * - Sin acceso a datos globales ni comparativas con otros técnicos.
 *
 * Características:
 * 1. MTTR promedio personal en el período seleccionado.
 * 2. Total de incidencias resueltas por el técnico.
 * 3. Incidencias actualmente en curso asignadas.
 * 4. Tiempo promedio de primera respuesta técnica (minutos desde reporte a inicio).
 * 5. KPIs con cifras tabulares, tokens «Estudio Cálido» y refresco no destructivo (Q2).
 *
 * Dogma Vanilla: Vue 3 Options API vía ES Modules (cero dependencias de npm).
 */

import { api } from '../api.js';
import { store } from '../store.js';
import { VgIcon } from '../components/VgIcon.js';

export const TechnicianMetricsView = {
  name: 'TechnicianMetricsView',
  components: {
    VgIcon
  },
  data() {
    return {
      selectedPeriod: 'last_30_days',
      metricsData: null,
      csatData: null,
      csatError: '',
      isLoading: false,
      errorMessage: ''
    };
  },
  computed: {
    currentUser() {
      return store.state.user || { name: 'Técnico de Ruta', role: 'TECHNICIAN' };
    },
    metrics() {
      return this.metricsData?.metrics || {};
    },
    period() {
      return this.metricsData?.period || {};
    },
    /**
     * Carga inicial solo cuando todavía no hay métricas visibles (Q2).
     * Durante un refresco con datos previos el contenido permanece en pantalla.
     */
    isInitialLoading() {
      return Boolean(this.isLoading && !this.metricsData);
    },
    /**
     * Media CSAT propia ya formateada, o `null` cuando no se puede publicar:
     * sin respuestas o por debajo del umbral de muestra (RF-20.1.3, RF-20.1.4).
     */
    csatAverage() {
      const average = this.csatData?.summary?.average;
      if (!this.csatData?.threshold_met || average === null || average === undefined) {
        return null;
      }

      return Number(average).toFixed(2);
    },
    /** Distribución 1–5 lista para pintar, de cinco estrellas a una. */
    csatDistribution() {
      const distribution = this.csatData?.summary?.distribution || {};
      const total = Object.values(distribution).reduce((sum, count) => sum + Number(count || 0), 0);

      return [5, 4, 3, 2, 1].map((stars) => {
        const count = Number(distribution[String(stars)] ?? distribution[stars] ?? 0);

        return { stars, count, percent: total > 0 ? Math.round((count / total) * 100) : 0 };
      });
    },
    csatMonthlyTrend() {
      return Array.isArray(this.csatData?.monthly_trend) ? this.csatData.monthly_trend : [];
    },
    /** Sin ninguna valoración en el periodo: el mensaje es de vacío, nunca un 0. */
    csatEmpty() {
      return Number(this.csatData?.summary?.responses || 0) === 0;
    }
  },
  mounted() {
    this.reload();
  },
  methods: {
    reload() {
      this.loadMyMetrics();
      this.loadMyCsat();
    },
    async loadMyCsat() {
      this.csatError = '';

      try {
        const res = await api.metrics.getMyCsat({ period: this.selectedPeriod });
        const data = res?.data !== undefined ? res.data : res;
        this.csatData = data && typeof data === 'object' ? data : null;
      } catch (err) {
        // Dominio de fallo propio: la tarjeta CSAT cae sola, el resto del panel vive.
        this.csatData = null;
        this.csatError = err.message || 'No se pudieron consultar tus valoraciones.';
      }
    },
    async loadMyMetrics() {
      this.isLoading = true;
      this.errorMessage = '';

      try {
        const res = await api.metrics.getMyMetrics({ period: this.selectedPeriod });
        const data = res?.data !== undefined ? res.data : res;
        if (data && (data.metrics || data.technician)) {
          this.metricsData = data;
        } else {
          this.metricsData = null;
        }
      } catch (err) {
        this.errorMessage = err.message || 'Error al consultar tus métricas personales.';
      } finally {
        this.isLoading = false;
      }
    }
  },
  template: `
    <div class="vg-technician-metrics-view" style="display: flex; flex-direction: column; gap: 14px;">
      
      <!-- Cabecera de Sección y Selector de Período -->
      <div class="vg-modal-section" style="padding: 14px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 8px;">
          <div>
            <h3 style="margin: 0; font-family: var(--font-display); font-size: 16px; font-weight: 600; color: var(--color-ink); display: flex; align-items: center; gap: 6px;">
              <VgIcon name="bar-chart" size="md" />
              <span>Mis Métricas de Rendimiento</span>
            </h3>
            <span style="font-size: 11px; color: var(--color-ink-muted);">Autoconsulta individual protegida (Art. V.4)</span>
          </div>
          <button
            type="button"
            class="vg-btn vg-btn-secondary vg-btn-icon"
            :aria-label="isLoading ? 'Actualizando métricas' : 'Actualizar métricas'"
            @click="reload"
            :disabled="isLoading"
            style="min-width: 44px; min-height: 44px; padding: 0 10px;"
            data-testid="btn-refresh-metrics"
          >
            <span :style="{ display: 'inline-flex', transform: isLoading ? 'rotate(180deg)' : 'none', transition: 'transform 0.3s' }">
              <VgIcon name="refresh-cw" size="sm" />
            </span>
          </button>
        </div>

        <!-- Selector de Período -->
        <div style="display: flex; gap: 6px;">
          <button
            type="button"
            class="vg-btn"
            :class="selectedPeriod === 'last_7_days' ? 'vg-btn-primary' : 'vg-btn-secondary'"
            :aria-pressed="selectedPeriod === 'last_7_days'"
            @click="selectedPeriod = 'last_7_days'; reload();"
            :style="{ flex: 1, minHeight: '44px', padding: '6px 8px', fontSize: '12px', fontWeight: '600', borderRadius: 'var(--radius-interactive)', cursor: 'pointer' }"
          >
            7 Días
          </button>
          <button
            type="button"
            class="vg-btn"
            :class="selectedPeriod === 'last_30_days' ? 'vg-btn-primary' : 'vg-btn-secondary'"
            :aria-pressed="selectedPeriod === 'last_30_days'"
            @click="selectedPeriod = 'last_30_days'; reload();"
            :style="{ flex: 1, minHeight: '44px', padding: '6px 8px', fontSize: '12px', fontWeight: '600', borderRadius: 'var(--radius-interactive)', cursor: 'pointer' }"
          >
            30 Días
          </button>
          <button
            type="button"
            class="vg-btn"
            :class="selectedPeriod === 'current_month' ? 'vg-btn-primary' : 'vg-btn-secondary'"
            :aria-pressed="selectedPeriod === 'current_month'"
            @click="selectedPeriod = 'current_month'; reload();"
            :style="{ flex: 1, minHeight: '44px', padding: '6px 8px', fontSize: '12px', fontWeight: '600', borderRadius: 'var(--radius-interactive)', cursor: 'pointer' }"
          >
            Mes Actual
          </button>
        </div>
      </div>

      <!-- Mensaje de Error (no destructivo: no borra métricas ya cargadas) -->
      <div
        v-if="errorMessage"
        role="alert"
        data-testid="technician-metrics-error"
        style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; background: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 12px; border-radius: var(--radius-card); font-size: 13px;"
      >
        <span style="display: inline-flex; align-items: center; gap: 6px; min-width: 0;">
          <VgIcon name="alert-triangle" size="sm" />
          <span>{{ errorMessage }}</span>
        </span>
        <button
          type="button"
          class="vg-btn vg-btn-secondary"
          data-testid="btn-retry-metrics"
          style="min-height: 44px;"
          :disabled="isLoading"
          @click="reload"
        >
          Reintentar
        </button>
      </div>

      <!-- Estado de Carga Inicial (solo sin datos previos, Q2) -->
      <div v-if="isInitialLoading" role="status" style="display: flex; align-items: center; justify-content: center; gap: 8px; text-align: center; padding: 30px; color: var(--color-primary); font-weight: 600;">
        <VgIcon name="clock" size="sm" />
        <span>Calculando tus métricas individuales...</span>
      </div>

      <!-- Cuadrícula de Métricas Individuales Móvil (permanece visible en refrescos, Q2) -->
      <div v-else-if="metricsData" style="display: flex; flex-direction: column; gap: 12px;">
        
        <!-- 1. Mi MTTR Individual -->
        <div class="vg-modal-section" style="padding: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <span style="font-size: 12px; font-weight: 700; color: var(--color-ink-secondary); text-transform: uppercase;">Mi MTTR Promedio</span>
            <span style="color: var(--color-ink-muted);"><VgIcon name="clock" size="md" /></span>
          </div>
          <div class="vg-num" style="font-family: var(--font-display); font-size: 26px; font-weight: 700; color: var(--color-primary); line-height: 1.1; font-variant-numeric: tabular-nums;">
            {{ metrics.my_mttr_formatted || 'N/A' }}
          </div>
          <div style="font-size: 11px; color: var(--color-ink-muted); margin-top: 4px;">
            {{ metrics.my_mttr_hours !== null && metrics.my_mttr_hours !== undefined ? metrics.my_mttr_hours + ' horas por avería' : 'Sin tiempo computable' }}
          </div>
        </div>

        <!-- 2. Averías Resueltas y En Curso (Grid 2 columnas) -->
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
          
          <div class="vg-modal-section" style="padding: 14px;">
            <div style="font-size: 11px; font-weight: 700; color: var(--color-ink-secondary); text-transform: uppercase; margin-bottom: 4px;">
              Resueltas
            </div>
            <div class="vg-num" style="font-family: var(--font-display); font-size: 24px; font-weight: 700; color: var(--color-success-text); font-variant-numeric: tabular-nums;">
              {{ metrics.total_resolved_tickets || 0 }}
            </div>
            <div style="font-size: 11px; color: var(--color-ink-muted); margin-top: 2px;">
              En el período
            </div>
          </div>

          <div class="vg-modal-section" style="padding: 14px;">
            <div style="font-size: 11px; font-weight: 700; color: var(--color-ink-secondary); text-transform: uppercase; margin-bottom: 4px;">
              En Curso
            </div>
            <div class="vg-num" style="font-family: var(--font-display); font-size: 24px; font-weight: 700; color: var(--color-warning-text); font-variant-numeric: tabular-nums;">
              {{ metrics.current_in_progress_tickets || 0 }}
            </div>
            <div style="font-size: 11px; color: var(--color-ink-muted); margin-top: 2px;">
              Actualmente
            </div>
          </div>

        </div>

        <!-- 3. Tiempo Medio de Primera Respuesta -->
        <div class="vg-modal-section" style="padding: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <span style="font-size: 12px; font-weight: 700; color: var(--color-ink-secondary); text-transform: uppercase;">Primera Respuesta Media</span>
            <span style="color: var(--color-ink-muted);"><VgIcon name="zap" size="md" /></span>
          </div>
          <div class="vg-num" style="font-family: var(--font-display); font-size: 24px; font-weight: 700; color: var(--color-ink); line-height: 1.1; font-variant-numeric: tabular-nums;">
            {{ metrics.avg_first_response_formatted || 'N/A' }}
          </div>
          <div style="font-size: 11px; color: var(--color-ink-muted); margin-top: 4px;">
            Tiempo medio desde el reporte ciudadano hasta tu inicio de intervención
          </div>
        </div>

        <!-- 4. Mi Valoración CSAT propia (incremento 20.1, RF-20.1.1) -->
        <div
          v-if="csatData || csatError"
          class="vg-modal-section"
          style="padding: 16px;"
        >
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <span style="font-size: 12px; font-weight: 700; color: var(--color-ink-secondary); text-transform: uppercase;">Mi Valoración CSAT</span>
            <span style="color: var(--color-warning-text);"><VgIcon name="star" size="md" /></span>
          </div>

          <div v-if="csatError" role="alert" style="font-size: 12px; color: var(--color-error-text); background: var(--color-error-bg); border: 1px solid var(--color-error-border); border-radius: var(--radius-interactive); padding: 8px;">
            {{ csatError }}
          </div>

          <div v-else-if="csatEmpty" style="font-size: 12px; color: var(--color-ink-muted);">
            Aún no hay valoraciones en el periodo
          </div>

          <div v-else-if="!csatData.threshold_met" style="font-size: 12px; color: var(--color-ink-muted);">
            Aún no hay valoraciones suficientes para mostrar una media
          </div>

          <template v-else>
            <div style="display: flex; align-items: baseline; gap: 8px;">
              <span class="vg-num" style="font-family: var(--font-display); font-size: 26px; font-weight: 700; color: var(--color-primary); line-height: 1.1; font-variant-numeric: tabular-nums;">{{ csatAverage }}</span>
              <span class="vg-num" style="font-size: 12px; color: var(--color-ink-muted);">/ 5 · {{ csatData.summary.responses }} valoraciones</span>
            </div>

            <div style="display: flex; flex-direction: column; gap: 4px; margin-top: 10px;">
              <div
                v-for="row in csatDistribution"
                :key="row.stars"
                style="display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--color-ink-muted);"
              >
                <span style="width: 34px; display: inline-flex; align-items: center; gap: 2px;">
                  <span class="vg-num">{{ row.stars }}</span>
                  <VgIcon name="star" size="sm" />
                </span>
                <span style="flex: 1; height: 6px; background: var(--color-surface-1); border-radius: 3px; overflow: hidden;">
                  <span :style="{ display: 'block', height: '100%', width: row.percent + '%', background: 'var(--color-warning)' }"></span>
                </span>
                <span class="vg-num" style="width: 28px; text-align: right;">{{ row.count }}</span>
              </div>
            </div>

            <div v-if="csatMonthlyTrend.length" class="vg-num" style="margin-top: 10px; font-size: 11px; color: var(--color-ink-muted);">
              <span v-for="month in csatMonthlyTrend" :key="month.month" style="margin-right: 8px;">
                {{ month.month }}: {{ month.average }} ({{ month.responses }})
              </span>
            </div>
          </template>
        </div>

        <!-- Garantía Constitucional de Privacidad (Art. V.4) -->
        <div style="background: var(--color-surface-1); border: 1px dashed var(--color-hairline); border-radius: var(--radius-card); padding: 10px; font-size: 11px; color: var(--color-ink-muted); line-height: 1.4; display: flex; align-items: flex-start; gap: 6px;">
          <VgIcon name="lock" size="sm" />
          <span>
            <strong>Privacidad garantizada (Art. V.4):</strong> Estas métricas son estrictamente confidenciales y personales. Ningún otro técnico puede visualizar tu rendimiento individual.
          </span>
        </div>

      </div>

    </div>
  `
};

export default TechnicianMetricsView;
