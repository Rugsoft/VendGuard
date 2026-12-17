/**
 * VendGuard - SiteMonthlySlaReportModal (SiteMonthlySlaReportModal.js)
 *
 * Informe mensual A4 de SLA de la sede (Módulo 43: RF-04.2, D5, Q3, Q6, QA-3,
 * QA-4, Art. II, Art. V.4, docs/design.md).
 *
 * Qué pinta:
 * 1. Cabecera postal de la sede y periodo.
 * 2. El resumen mensual con el mismo cálculo neto que el panel.
 * 3. Las máquinas ordenadas por prevalencia sanitaria (`QA-3`).
 * 4. Las intervenciones, con tope de 200 y aviso de truncado (`Q6`).
 * 5. Aviso cuando el mes mezcla niveles contractuales (`QA-4`).
 *
 * No pide datos por su cuenta: recibe el informe ya proyectado por el servidor.
 * No contiene costes, piezas internas, causa raíz, custodia ni PII (Art. V.4).
 * La impresión la ejecuta el navegador con `window.print()` y las reglas
 * `@media print` de `service-sheet.css`.
 *
 * Dogma Vanilla: Vue 3 Options API vía ES Modules nativos, sin dependencias.
 * Dualismo Lingüístico: código en inglés, interfaz y mensajes en castellano.
 */

import { ModalDialog } from './ModalDialog.js';
import { VgIcon } from './VgIcon.js';

const STATUS_LABELS = Object.freeze({
  RESOLVED: 'Resuelta',
  CLOSED: 'Cerrada',
  CANCELLED: 'Cancelada'
});

const SLA_LABELS = Object.freeze({
  COMPLIANT: 'Cumplido',
  BREACHED: 'Incumplido',
  NOT_APPLICABLE: 'No aplica'
});

export const SiteMonthlySlaReportModal = {
  name: 'SiteMonthlySlaReportModal',
  components: {
    ModalDialog,
    VgIcon
  },
  props: {
    modelValue: {
      type: Boolean,
      default: false
    },
    report: {
      type: Object,
      default: null
    }
  },
  emits: ['update:modelValue'],
  computed: {
    isOpen: {
      get() {
        return this.modelValue;
      },
      set(value) {
        this.$emit('update:modelValue', value);
      }
    },
    summary() {
      return this.report?.summary || this.report || {};
    },
    byMachine() {
      return Array.isArray(this.report?.by_machine) ? this.report.by_machine : [];
    },
    interventions() {
      return Array.isArray(this.report?.interventions) ? this.report.interventions : [];
    },
    /** `QA-4`: el mes mezcla contratos y el A4 debe decirlo. */
    hasMixedTiers() {
      const source = this.report || this;
      const summary = source?.summary || source || {};
      return summary.mixed_sla_tiers_in_month === true;
    },
    /** `Q6`: más de 200 intervenciones se declaran, no se ocultan. */
    isTruncated() {
      const source = this.report || this;
      return source?.interventions_truncated === true;
    }
  },
  methods: {
    print() {
      if (typeof window !== 'undefined' && typeof window.print === 'function') {
        window.print();
      }
    },

    formatInteger(value) {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? new Intl.NumberFormat('es-ES').format(parsed) : '—';
    },

    formatPercent(value) {
      const parsed = Number(value);
      if (value === null || value === undefined || !Number.isFinite(parsed)) {
        return '—';
      }
      return `${parsed.toFixed(2).replace('.', ',')} %`;
    },

    formatDuration(seconds) {
      if (seconds === null || seconds === undefined) {
        return '—';
      }
      const total = Math.max(0, Math.round(Number(seconds)));
      if (!Number.isFinite(total)) {
        return '—';
      }
      const hours = Math.floor(total / 3600);
      const minutes = Math.round((total % 3600) / 60);
      if (hours > 0 && minutes > 0) {
        return `${hours} h ${minutes} min`;
      }
      if (hours > 0) {
        return `${hours} h`;
      }
      return `${minutes} min`;
    },

    formatDateTime(value) {
      if (value === null || value === undefined || value === '') {
        return '—';
      }
      const parsed = new Date(String(value).replace(' ', 'T'));
      if (Number.isNaN(parsed.getTime())) {
        return String(value);
      }
      return parsed.toLocaleString('es-ES', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    },

    statusLabel(row) {
      return row?.status_label || STATUS_LABELS[row?.status] || row?.status || '—';
    },

    slaLabel(outcome) {
      return SLA_LABELS[outcome] || 'No aplica';
    }
  },
  template: `
    <ModalDialog
      v-model="isOpen"
      title="Informe mensual de SLA"
      :subtitle="report ? (report.location?.name || '') + ' · ' + (report.month_label || report.month || '') : ''"
      size="xl"
    >
      <div class="vg-sla-report" data-testid="site-monthly-sla-report-modal">
        <div class="vg-sla-report__toolbar vg-sla-report__no-print">
          <button type="button" class="vg-btn vg-btn-primary" data-testid="report-print" :disabled="!report" @click="print">
            <VgIcon name="printer" size="sm" />
            <span>Imprimir / guardar como PDF</span>
          </button>
        </div>

        <div v-if="hasMixedTiers" class="vg-sla-report__warning vg-inline-note" role="note" data-testid="report-mixed-tier-warning" style="display: flex; align-items: flex-start; gap: var(--spacing-sm); background-color: var(--color-warning-bg); border-color: var(--color-warning); color: var(--color-warning-text);">
          <VgIcon name="alert-triangle" size="sm" />
          <span>Este mes mezcla niveles contractuales. El SLA se calcula con el objetivo vigente de cada expediente.</span>
        </div>
        <div v-if="isTruncated" class="vg-sla-report__warning vg-inline-note" role="note" data-testid="report-truncated-warning" style="display: flex; align-items: flex-start; gap: var(--spacing-sm); background-color: var(--color-warning-bg); border-color: var(--color-warning); color: var(--color-warning-text);">
          <VgIcon name="alert-triangle" size="sm" />
          <span>El informe muestra las primeras {{ formatInteger(report?.interventions_limit || 200) }} intervenciones de {{ formatInteger(report?.interventions_total) }}. El resumen y el desglose por máquina cubren el mes completo.</span>
        </div>

        <article v-if="report" class="vg-sla-report__paper">
          <header class="vg-sla-report__header">
            <div>
              <h1 class="vg-sla-report__title">Informe mensual de SLA</h1>
              <p class="vg-sla-report__site">{{ report.location?.name || '' }}</p>
              <p class="vg-sla-report__muted">{{ report.location?.address || '' }}</p>
            </div>
            <div class="vg-sla-report__meta">
              <p><strong>Periodo:</strong> {{ report.month_label || report.month || '' }}</p>
              <p><strong>Generado:</strong> {{ formatDateTime(report.generated_at) }}</p>
              <p><strong>Contrato:</strong> {{ report.location?.sla_tier_label || '—' }}</p>
            </div>
          </header>

          <section class="vg-sla-report__summary">
            <article class="vg-sla-report__metric">
              <span>Actuaciones</span>
              <strong>{{ formatInteger(summary.resolved_total) }}</strong>
            </article>
            <article class="vg-sla-report__metric">
              <span>Cumplimiento SLA</span>
              <strong>{{ formatPercent(summary.sla_compliance_pct) }}</strong>
            </article>
            <article class="vg-sla-report__metric">
              <span>MTTR neto</span>
              <strong>{{ formatDuration(summary.avg_net_mttr_seconds) }}</strong>
            </article>
            <article class="vg-sla-report__metric">
              <span>Cadena de frío</span>
              <strong>{{ formatPercent(summary.cold_chain_compliance_pct) }}</strong>
            </article>
            <article class="vg-sla-report__metric">
              <span>Albaranes firmados</span>
              <strong>{{ formatInteger(summary.signed_sheets_count) }}</strong>
            </article>
          </section>

          <section class="vg-sla-report__section">
            <h2>Desglose por máquina</h2>
            <table class="vg-sla-report__table" data-testid="report-by-machine-table">
              <thead>
                <tr>
                  <th>Máquina</th>
                  <th class="vg-sla-report__num vg-num">Actuaciones</th>
                  <th class="vg-sla-report__num vg-num">Cumplidas</th>
                  <th class="vg-sla-report__num vg-num">Incumplidas</th>
                  <th class="vg-sla-report__num vg-num">Frío incumplido</th>
                  <th class="vg-sla-report__num vg-num">MTTR neto</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="machine in byMachine" :key="machine.machine_id">
                  <td>
                    {{ machine.machine_code }}
                    <span v-if="machine.machine_is_active === false" class="vg-sla-report__badge">Baja</span>
                  </td>
                  <td class="vg-sla-report__num vg-num">{{ formatInteger(machine.resolved_count) }}</td>
                  <td class="vg-sla-report__num vg-num">{{ formatInteger(machine.compliant_count) }}</td>
                  <td class="vg-sla-report__num vg-num">{{ formatInteger(machine.breached_count) }}</td>
                  <td class="vg-sla-report__num vg-num">{{ formatInteger(machine.cold_chain_breached_count) }}</td>
                  <td class="vg-sla-report__num vg-num">{{ formatDuration(machine.avg_net_mttr_seconds) }}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section class="vg-sla-report__section">
            <h2>Intervenciones</h2>
            <table class="vg-sla-report__table" data-testid="report-interventions-table">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Máquina</th>
                  <th>Estado</th>
                  <th>SLA</th>
                  <th>Actividad</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in interventions" :key="row.incident_id">
                  <td>{{ row.ticket_code }}</td>
                  <td>{{ row.machine_code }}</td>
                  <td>{{ statusLabel(row) }}</td>
                  <td>{{ slaLabel(row.sla_outcome) }}</td>
                  <td>{{ formatDateTime(row.effective_activity_at) }}</td>
                </tr>
              </tbody>
            </table>
          </section>
        </article>
      </div>
    </ModalDialog>
  `
};

export default SiteMonthlySlaReportModal;
