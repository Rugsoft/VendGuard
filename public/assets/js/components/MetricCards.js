/**
 * VendGuard - MetricCards Component (MetricCards.js)
 * 
 * Cuadro de mando reactivo con tarjetas ejecutivas de KPIs y alertas de SLA (RF-03, EARS 3.1, 3.2).
 * Da estricto cumplimiento al Artículo II constitucional (Seguridad Alimentaria en Alimentos Perecederos).
 * 
 * Características:
 * 1. MTTR Promedio Global con indicador de tendencia porcentual (verde si disminuye, rojo si sube).
 * 2. Tarjeta prioritaria de Alimentos Perecederos (Sanitario) con SLA fijo de 4 horas (Art. II).
 * 3. Tasa de Resolución porcentual y volumen total creado vs resuelto.
 * 4. Backlog activo en curso y alertas de desviaciones críticas de SLA.
 * 5. Cumplimiento general del parque (SLA objetivo 24h).
 * 
 * Dogma Vanilla: Vue 3 Options API vía ES Modules (cero dependencias de npm).
 */

import { VgIcon } from './VgIcon.js';

export const MetricCards = {
  name: 'MetricCards',
  components: { VgIcon },
  props: {
    summary: {
      type: Object,
      default: () => ({})
    },
    isLoading: {
      type: Boolean,
      default: false
    }
  },
  computed: {
    kpis() {
      return this.summary?.kpis || {};
    },
    slaAlerts() {
      return this.summary?.sla_alerts || {};
    },
    perishableAlert() {
      return this.slaAlerts?.perishable_food || {};
    },
    generalAlert() {
      return this.slaAlerts?.general || {};
    },

    /**
     * Intervenciones oportunistas in situ (Módulo 16, RF-06.4): desplazamientos
     * adicionales evitados, con el desglose entre altas nuevas y asunciones.
     */
    opportunistic() {
      const block = this.summary?.opportunistic_interventions || {};
      const newCount = Number(block.new_count || 0);
      const assumedCount = Number(block.assumed_count || 0);
      const total = Number(block.total_avoided_dispatches ?? (newCount + assumedCount));

      return {
        total: Number.isFinite(total) ? total : newCount + assumedCount,
        newCount,
        assumedCount,
        byOrigin: block.by_origin_reason || {}
      };
    },
    trend() {
      const p = this.kpis.mttr_trend_percentage;
      if (p === null || p === undefined) {
        return {
          text: 'Sin periodo previo',
          class: 'vg-trend-neutral',
          vgIcon: 'clock',
          color: 'var(--color-ink-muted)'
        };
      }
      if (p < 0) {
        return {
          text: `${Math.abs(p)}% vs anterior (Mejora)`,
          class: 'vg-trend-positive',
          vgIcon: 'check-circle',
          color: 'var(--color-success-text)'
        };
      }
      if (p > 0) {
        return {
          text: `+${p}% vs anterior (Aumento)`,
          class: 'vg-trend-negative',
          vgIcon: 'alert-triangle',
          color: 'var(--color-error-text)'
        };
      }
      return {
        text: '0.0% vs anterior (Estable)',
        class: 'vg-trend-neutral',
        vgIcon: 'clock',
        color: 'var(--color-ink-muted)'
      };
    },
    perishableStatusBadge() {
      const status = this.perishableAlert.status || 'NO_DATA';
      const hours = this.perishableAlert.current_mttr_hours;

      if (status === 'BREACHED') {
        return {
          label: `Incumplimiento SLA (${hours !== null ? hours + 'h' : '> 4h'})`,
          class: 'vg-badge-critical',
          bg: 'var(--color-error-bg)',
          color: 'var(--color-error-text)',
          border: 'var(--color-error-border)'
        };
      }
      if (status === 'COMPLIANT') {
        return {
          label: `Cumple SLA (${hours !== null ? hours + 'h' : '≤ 4h'})`,
          class: 'vg-badge-success',
          bg: 'var(--color-success-bg)',
          color: 'var(--color-success-text)',
          border: 'var(--color-success-border)'
        };
      }
      return {
        label: 'Sin averías resueltas',
        class: 'vg-badge-neutral',
        bg: 'var(--color-neutral-bg)',
        color: 'var(--color-ink-muted)',
        border: 'var(--color-neutral-border)'
      };
    },
    generalStatusBadge() {
      const status = this.generalAlert.status || 'NO_DATA';
      const hours = this.generalAlert.current_mttr_hours;

      if (status === 'BREACHED') {
        return {
          label: `Incumplimiento SLA (${hours !== null ? hours + 'h' : '> 24h'})`,
          class: 'vg-badge-critical',
          bg: 'var(--color-error-bg)',
          color: 'var(--color-error-text)',
          border: 'var(--color-error-border)'
        };
      }
      if (status === 'COMPLIANT') {
        return {
          label: `Cumple SLA (${hours !== null ? hours + 'h' : '≤ 24h'})`,
          class: 'vg-badge-success',
          bg: 'var(--color-success-bg)',
          color: 'var(--color-success-text)',
          border: 'var(--color-success-border)'
        };
      }
      return {
        label: 'Sin datos',
        class: 'vg-badge-neutral',
        bg: 'var(--color-neutral-bg)',
        color: 'var(--color-ink-muted)',
        border: 'var(--color-neutral-border)'
      };
    }
  },
  template: `
    <div class="vg-metric-cards-container" style="display: flex; flex-direction: column; gap: 16px; margin-bottom: 24px;">
      
      <!-- Estado de Carga -->
      <div v-if="isLoading" class="vg-empty-state" style="padding: 24px; text-align: center; background: var(--color-surface-card); border-radius: var(--radius-card); border: 1px solid var(--color-hairline);">
        <span style="color: var(--color-primary); font-weight: 600;">Cargando indicadores clave (KPIs)...</span>
      </div>

      <!-- Cuadrícula de Tarjetas de Rendimiento -->
      <div v-else class="vg-kpi-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px;">
        
        <!-- 1. MTTR Global Promedio -->
        <div class="vg-card vg-kpi-card" style="background: var(--color-surface-card); border-radius: var(--radius-card); border: 1px solid var(--color-hairline); padding: 20px; display: flex; flex-direction: column; justify-content: space-between; box-shadow: var(--shadow-card);">
          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <span style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary); text-transform: uppercase; letter-spacing: 0.5px;">MTTR Global</span>
              <span style="font-size: 18px; color: var(--color-ink-muted);" title="Tiempo Medio de Reparación"><VgIcon name="clock" size="md" /></span>
            </div>
            <div style="font-family: var(--font-display); font-size: 28px; font-weight: 700; color: var(--color-ink); line-height: 1.1;">
              {{ kpis.mttr_global_formatted || 'N/A' }}
            </div>
            <div style="font-size: 12px; color: var(--color-ink-muted); margin-top: 4px;">
              {{ kpis.mttr_global_hours !== null && kpis.mttr_global_hours !== undefined ? kpis.mttr_global_hours + ' horas' : 'Sin tiempo computable' }}
            </div>
          </div>
          <div style="margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--color-hairline-soft); display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600;" :style="{ color: trend.color }">
            <VgIcon :name="trend.vgIcon" size="sm" />
            <span>{{ trend.text }}</span>
          </div>
        </div>

        <!-- 2. Alimentos Perecederos (Art. II Constitución) - Tarjeta Prioritaria Sanitaria -->
        <div class="vg-card vg-kpi-card vg-card-perishable" style="background: var(--color-warning-bg); border-radius: var(--radius-card); border: 2px solid var(--color-warning); padding: 20px; display: flex; flex-direction: column; justify-content: space-between; box-shadow: var(--shadow-card);">
          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <span style="font-size: 13px; font-weight: 700; color: var(--color-warning-text); text-transform: uppercase; letter-spacing: 0.5px;">Perecederos (Art. II)</span>
              <span style="font-size: 18px; color: var(--color-warning-text);" title="Prioridad Sanitaria"><VgIcon name="snowflake" size="md" /></span>
            </div>
            <div style="font-family: var(--font-display); font-size: 28px; font-weight: 700; color: var(--color-warning-text); line-height: 1.1;">
              {{ perishableAlert.current_mttr_hours !== null && perishableAlert.current_mttr_hours !== undefined ? perishableAlert.current_mttr_hours + 'h' : 'N/A' }}
            </div>
            <div style="font-size: 12px; color: var(--color-warning-text); margin-top: 4px;">
              SLA Objetivo Fijo: <strong>4.0 horas</strong>
            </div>
          </div>
          <div style="margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--color-warning-border);">
            <span :class="perishableStatusBadge.class" :style="{ display: 'inline-block', padding: '3px 8px', borderRadius: 'var(--radius-interactive)', fontSize: '11px', fontWeight: '700', backgroundColor: perishableStatusBadge.bg, color: perishableStatusBadge.color, border: '1px solid ' + perishableStatusBadge.border }">
              {{ perishableStatusBadge.label }}
            </span>
          </div>
        </div>

        <!-- 3. Tasa de Resolución de Incidencias -->
        <div class="vg-card vg-kpi-card" style="background: var(--color-surface-card); border-radius: var(--radius-card); border: 1px solid var(--color-hairline); padding: 20px; display: flex; flex-direction: column; justify-content: space-between; box-shadow: var(--shadow-card);">
          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <span style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary); text-transform: uppercase; letter-spacing: 0.5px;">Tasa de Resolución</span>
              <span style="font-size: 18px; color: var(--color-ink-muted);" title="Efectividad del servicio"><VgIcon name="bar-chart" size="md" /></span>
            </div>
            <div style="font-family: var(--font-display); font-size: 28px; font-weight: 700; color: var(--color-ink); line-height: 1.1;">
              {{ kpis.resolution_rate_percentage !== undefined ? kpis.resolution_rate_percentage + '%' : '0%' }}
            </div>
            <div style="font-size: 12px; color: var(--color-ink-muted); margin-top: 4px;">
              {{ kpis.total_tickets_resolved || 0 }} resueltos de {{ kpis.total_tickets_created || 0 }} creados
            </div>
          </div>
          <div style="margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--color-hairline-soft);">
            <!-- Barra de Progreso Visual -->
            <div style="width: 100%; height: 6px; background: var(--color-info-bg); border-radius: var(--radius-interactive); overflow: hidden;">
              <div :style="{ width: Math.min(100, Math.max(0, kpis.resolution_rate_percentage || 0)) + '%', height: '100%', backgroundColor: (kpis.resolution_rate_percentage || 0) >= 80 ? 'var(--color-success-text)' : 'var(--color-warning-text)', transition: 'width 0.3s ease' }"></div>
            </div>
          </div>
        </div>

        <!-- 4. Backlog Activo y Desviaciones Críticas -->
        <div class="vg-card vg-kpi-card" style="background: var(--color-surface-card); border-radius: var(--radius-card); border: 1px solid var(--color-hairline); padding: 20px; display: flex; flex-direction: column; justify-content: space-between; box-shadow: var(--shadow-card);">
          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <span style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary); text-transform: uppercase; letter-spacing: 0.5px;">Backlog Activo</span>
              <span style="font-size: 18px; color: var(--color-ink-muted);" title="Incidencias abiertas"><VgIcon name="clipboard" size="md" /></span>
            </div>
            <div style="font-family: var(--font-display); font-size: 28px; font-weight: 700; color: var(--color-ink); line-height: 1.1;">
              {{ kpis.active_backlog !== undefined ? kpis.active_backlog : 0 }}
            </div>
            <div style="font-size: 12px; color: var(--color-ink-muted); margin-top: 4px;">
              Incidencias abiertas o en curso
            </div>
          </div>
          <div style="margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--color-hairline-soft); display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 4px;" :style="{ color: (kpis.critical_sla_breaches || 0) > 0 ? 'var(--color-error-text)' : 'var(--color-ink-muted)' }">
              <VgIcon name="alert-triangle" size="sm" />
              {{ kpis.critical_sla_breaches || 0 }} fuera de SLA
            </span>
          </div>
        </div>

        <!-- 5. Intervenciones oportunistas in situ (Módulo 16, RF-06.4) -->
        <div
          class="vg-card vg-kpi-card"
          data-testid="kpi-opportunistic-interventions"
          style="background: var(--color-surface-card); border-radius: var(--radius-card); border: 1px solid var(--color-hairline); padding: 20px; display: flex; flex-direction: column; justify-content: space-between; box-shadow: var(--shadow-card);"
        >
          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <span style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary); text-transform: uppercase; letter-spacing: 0.5px;">Desplazamientos Evitados</span>
              <span style="font-size: 18px; color: var(--color-ink-muted);" title="Intervenciones oportunistas in situ"><VgIcon name="building" size="md" /></span>
            </div>
            <div style="font-family: var(--font-display); font-size: 28px; font-weight: 700; color: var(--color-ink); line-height: 1.1;">
              {{ opportunistic.total }}
            </div>
            <div style="font-size: 12px; color: var(--color-ink-muted); margin-top: 4px;">
              {{ opportunistic.newCount }} nuevas · {{ opportunistic.assumedCount }} asumidas
            </div>
          </div>
          <div style="margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--color-hairline-soft); font-size: 11px; color: var(--color-ink-muted);">
            Intervenciones oportunistas in situ (RF-06.4)
          </div>
        </div>

        <!-- 6. SLA Parque General -->
        <div class="vg-card vg-kpi-card" style="background: var(--color-surface-card); border-radius: var(--radius-card); border: 1px solid var(--color-hairline); padding: 20px; display: flex; flex-direction: column; justify-content: space-between; box-shadow: var(--shadow-card);">
          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <span style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary); text-transform: uppercase; letter-spacing: 0.5px;">SLA General (24h)</span>
              <span style="font-size: 18px; color: var(--color-ink-muted);" title="Parque estándar"><VgIcon name="shield-check" size="md" /></span>
            </div>
            <div style="font-family: var(--font-display); font-size: 28px; font-weight: 700; color: var(--color-ink); line-height: 1.1;">
              {{ generalAlert.current_mttr_hours !== null && generalAlert.current_mttr_hours !== undefined ? generalAlert.current_mttr_hours + 'h' : 'N/A' }}
            </div>
            <div style="font-size: 12px; color: var(--color-ink-muted); margin-top: 4px;">
              SLA Objetivo: <strong>24.0 horas</strong>
            </div>
          </div>
          <div style="margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--color-hairline-soft);">
            <span :class="generalStatusBadge.class" :style="{ display: 'inline-block', padding: '3px 8px', borderRadius: 'var(--radius-interactive)', fontSize: '11px', fontWeight: '700', backgroundColor: generalStatusBadge.bg, color: generalStatusBadge.color, border: '1px solid ' + generalStatusBadge.border }">
              {{ generalStatusBadge.label }}
            </span>
          </div>
        </div>

      </div>
    </div>
  `
};

export default MetricCards;
