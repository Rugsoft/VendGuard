/**
 * VendGuard - BatchRecallReportModal Component (BatchRecallReportModal.js)
 *
 * Informe Consolidado de Retirada Sanitaria de Lote en formato A4 imprimible
 * (Módulo 41, RF-08, QA-6, Art. V.4).
 *
 * Qué resuelve:
 * 1. Carga el documento normalizado del servidor (`campaign`, `summary`,
 *    `machines`, `vans`) y lo presenta como una hoja A4 lista para
 *    `window.print()`.
 * 2. No contiene ningún importe: ni coste unitario, ni pérdida estimada, ni
 *    referencias de proveedor. El servidor tampoco los envía.
 * 3. Reglas de impresión inyectadas por el componente: la hoja sale limpia
 *    sin depender de una hoja de estilos global.
 *
 * Dogma Vanilla: Vue 3 ESM puro, sin dependencias externas.
 */

import { api } from '../api.js';
import { ModalDialog } from './ModalDialog.js';

const PRINT_STYLE_ID = 'vg-batch-recall-report-print-styles';

const PRINT_STYLES = `
@media print {
  body * { visibility: hidden !important; }
  .vg-batch-recall-print-area,
  .vg-batch-recall-print-area * { visibility: visible !important; }
  .vg-batch-recall-print-area {
    position: absolute !important;
    inset: 0 auto auto 0 !important;
    width: 100% !important;
    margin: 0 !important;
    padding: 0 !important;
    background: var(--color-surface-card) !important;
  }
  .vg-batch-recall-sheet { box-shadow: none !important; border: none !important; }
}
.vg-batch-recall-print-area { display: block; }
.vg-batch-recall-sheet {
  background-color: var(--color-surface-card);
  color: var(--color-ink);
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  max-width: 180mm;
  margin: 0 auto;
  padding: 8mm;
  font-family: Inter, Arial, sans-serif;
  font-size: 12px;
  line-height: 1.45;
}
.vg-batch-recall-sheet__eyebrow {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-primary);
  margin-bottom: 4px;
}
.vg-batch-recall-sheet__title {
  font-size: 17px;
  font-weight: 700;
  margin: 0 0 4px 0;
  color: var(--color-ink);
}
.vg-batch-recall-sheet__subtitle {
  font-size: 12px;
  color: var(--color-ink-secondary);
  margin: 0 0 12px 0;
}
.vg-batch-recall-sheet__meta {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  border: 1px solid var(--color-hairline);
  border-radius: 4px;
  padding: 8px 10px;
  margin-bottom: 12px;
}
.vg-batch-recall-sheet__meta-label {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-ink-muted);
}
.vg-batch-recall-sheet__meta-value {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-ink);
  word-break: break-word;
}
.vg-batch-recall-table {
  width: 100%;
  border-collapse: collapse;
  margin-bottom: 12px;
  font-size: 11px;
}
.vg-batch-recall-table-scroll {
  max-width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  margin-bottom: 12px;
}
.vg-batch-recall-table-scroll > .vg-batch-recall-table {
  min-width: 520px;
  margin-bottom: 0;
}
.vg-batch-recall-table-scroll > .vg-batch-recall-table--summary {
  min-width: 0;
}
.vg-batch-recall-scroll-hint {
  display: none;
  margin: 0 0 6px 0;
  font-size: 10px;
  color: var(--color-ink-muted);
}
.vg-batch-recall-code {
  white-space: nowrap;
}
@media (max-width: 560px) {
  .vg-batch-recall-sheet { padding: 4mm; }
  .vg-batch-recall-sheet__meta { grid-template-columns: 1fr; }
}
.vg-batch-recall-table th,
.vg-batch-recall-table td {
  border: 1px solid var(--color-hairline);
  padding: 4px 6px;
  text-align: left;
  vertical-align: top;
}
.vg-batch-recall-table th {
  background-color: var(--color-surface-muted);
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}
.vg-batch-recall-sheet h3 {
  font-size: 12px;
  margin: 12px 0 6px 0;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-ink-secondary);
}
.vg-batch-recall-note {
  border-left: 3px solid var(--color-primary);
  padding: 6px 10px;
  background-color: var(--color-surface-muted);
  margin-bottom: 10px;
}
.vg-batch-recall-empty {
  font-size: 11px;
  color: var(--color-ink-muted);
  font-style: italic;
}
@media (max-width: 560px) {
  .vg-batch-recall-scroll-hint { display: block; }
  .vg-batch-recall-table--summary,
  .vg-batch-recall-table--summary tbody { display: block; width: 100%; }
  .vg-batch-recall-table--summary thead { display: none; }
  .vg-batch-recall-table--summary tr {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
  .vg-batch-recall-table--summary td {
    display: flex;
    flex-direction: column;
    gap: 2px;
    border: 1px solid var(--color-hairline);
    border-radius: 4px;
    padding: 6px 8px;
  }
  .vg-batch-recall-table--summary td::before {
    content: attr(data-label);
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--color-ink-muted);
  }
}
`;

function ensurePrintStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(PRINT_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = PRINT_STYLE_ID;
  style.textContent = PRINT_STYLES;
  document.head.appendChild(style);
}

export const BatchRecallReportModal = {
  name: 'BatchRecallReportModal',
  components: { ModalDialog },
  props: {
    modelValue: { type: Boolean, default: false },
    campaignId: { type: [Number, String], default: null },
    /** Permite precargar el informe ya obtenido por la vista. */
    report: { type: Object, default: null }
  },
  emits: ['update:modelValue', 'close'],
  data() {
    return {
      reportData: null,
      isLoading: false,
      loadError: ''
    };
  },
  computed: {
    campaign() {
      return this.reportData?.campaign ?? {};
    },
    summary() {
      return this.reportData?.summary ?? {};
    },
    machines() {
      return Array.isArray(this.reportData?.machines) ? this.reportData.machines : [];
    },
    vans() {
      return Array.isArray(this.reportData?.vans) ? this.reportData.vans : [];
    },
    documentTitle() {
      return this.campaign.document_title || 'INFORME CONSOLIDADO DE RETIRADA SANITARIA DE LOTE';
    },
    generatedAtLabel() {
      const raw = this.reportData?.generated_at;
      if (!raw) return '—';
      const date = new Date(raw);
      return Number.isNaN(date.getTime()) ? String(raw) : date.toLocaleString('es-ES');
    },
    hasReport() {
      return this.reportData !== null;
    }
  },
  mounted() {
    ensurePrintStyles();
  },
  watch: {
    modelValue(open) {
      if (open) this.load();
    },
    report: {
      immediate: true,
      handler(value) {
        if (value && typeof value === 'object') {
          this.reportData = value;
        }
      }
    }
  },
  methods: {
    async load() {
      if (this.report && typeof this.report === 'object') {
        this.reportData = this.report;
        return;
      }
      if (this.campaignId === null || this.campaignId === undefined || this.campaignId === '') {
        this.loadError = 'No se ha indicado la campaña del informe.';
        return;
      }
      this.isLoading = true;
      this.loadError = '';
      try {
        const response = await api.coordinator.getBatchRecallReport(this.campaignId);
        this.reportData = response?.data ?? response ?? null;
        if (!this.reportData) {
          this.loadError = 'El servidor no devolvió el informe consolidado.';
        }
      } catch (error) {
        this.loadError = error?.data?.error?.message
          || error?.data?.message
          || error?.message
          || 'No se pudo cargar el Informe Consolidado.';
      } finally {
        this.isLoading = false;
      }
    },
    print() {
      ensurePrintStyles();
      if (typeof window !== 'undefined' && typeof window.print === 'function') {
        window.print();
      }
    },
    close() {
      this.$emit('update:modelValue', false);
      this.$emit('close');
    },
    formatNumber(value) {
      return new Intl.NumberFormat('es-ES').format(Number(value) || 0);
    },
    formatDate(value) {
      if (!value) return '—';
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('es-ES');
    }
  },
  template: `
    <ModalDialog
      :model-value="modelValue"
      title="Informe Consolidado A4"
      subtitle="Expediente sanitario sin importes (Art. V.4)"
      size="xl"
      @update:model-value="close"
    >
      <p v-if="isLoading" class="vg-batch-recall-empty">Cargando informe consolidado…</p>
      <p v-else-if="loadError" class="vg-batch-recall-empty" role="alert">{{ loadError }}</p>

      <div v-else-if="hasReport" class="vg-batch-recall-print-area">
        <article class="vg-batch-recall-sheet" data-testid="batch-recall-report-sheet">
          <p class="vg-batch-recall-sheet__eyebrow">VendGuard · Expediente APPCC</p>
          <h2 class="vg-batch-recall-sheet__title">{{ documentTitle }}</h2>
          <p class="vg-batch-recall-sheet__subtitle">
            {{ campaign.recall_code }} · {{ campaign.status_label || campaign.status }} ·
            Generado el {{ generatedAtLabel }}
          </p>

          <div class="vg-batch-recall-sheet__meta">
            <div>
              <div class="vg-batch-recall-sheet__meta-label">Producto</div>
              <div class="vg-batch-recall-sheet__meta-value">
                {{ campaign.product?.name || '—' }} ({{ campaign.product?.sku || '—' }})
              </div>
            </div>
            <div>
              <div class="vg-batch-recall-sheet__meta-label">Lote afectado</div>
              <div class="vg-batch-recall-sheet__meta-value">{{ campaign.batch_code || '—' }}</div>
            </div>
            <div>
              <div class="vg-batch-recall-sheet__meta-label">Motivo de la alerta</div>
              <div class="vg-batch-recall-sheet__meta-value">{{ campaign.alert_reason || '—' }}</div>
            </div>
          </div>

          <h3>Resumen consolidado</h3>
          <div class="vg-batch-recall-table-scroll">
          <table class="vg-batch-recall-table vg-batch-recall-table--summary" data-testid="batch-recall-report-summary">
            <thead>
              <tr>
                <th>Máquinas</th>
                <th>Furgonetas / órdenes</th>
                <th>Unidades afectadas</th>
                <th>Unidades destruidas</th>
                <th>Unidades retiradas</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td data-label="Máquinas">{{ formatNumber(summary.machines_total) }}</td>
                <td data-label="Furgonetas / órdenes">{{ formatNumber(summary.van_targets_total) }}</td>
                <td data-label="Unidades afectadas">{{ formatNumber(summary.estimated_affected_units) }}</td>
                <td data-label="Unidades destruidas">{{ formatNumber(summary.discarded_units) }}</td>
                <td data-label="Unidades retiradas">{{ formatNumber(summary.withdrawn_units) }}</td>
              </tr>
            </tbody>
          </table>
          </div>

          <h3>Máquinas afectadas</h3>
          <p v-if="machines.length === 0" class="vg-batch-recall-empty">Sin máquinas en esta campaña.</p>
          <template v-else>
          <p class="vg-batch-recall-scroll-hint" aria-hidden="true">Desliza la tabla para ver todas las columnas →</p>
          <div class="vg-batch-recall-table-scroll">
          <table class="vg-batch-recall-table">
            <thead>
              <tr>
                <th>Máquina</th>
                <th>Sede</th>
                <th>Origen</th>
                <th>Unidades estimadas</th>
                <th>Unidades destruidas</th>
                <th>Estado</th>
                <th>Resuelta</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, index) in machines" :key="'machine-' + index">
                <td class="vg-batch-recall-code">{{ row.machine_code || '—' }}</td>
                <td>{{ row.location_name || '—' }}</td>
                <td>{{ row.target_origin_label || row.target_origin || '—' }}</td>
                <td>{{ formatNumber(row.estimated_affected_units) }}</td>
                <td>{{ formatNumber(row.discarded_units_count) }}</td>
                <td>{{ row.status_label || row.status || '—' }}</td>
                <td>{{ formatDate(row.resolved_at) }}</td>
              </tr>
            </tbody>
          </table>
          </div>
          </template>

          <h3>Furgonetas y órdenes afectadas</h3>
          <p v-if="vans.length === 0" class="vg-batch-recall-empty">Sin furgonetas ni órdenes en esta campaña.</p>
          <template v-else>
          <p class="vg-batch-recall-scroll-hint" aria-hidden="true">Desliza la tabla para ver todas las columnas →</p>
          <div class="vg-batch-recall-table-scroll">
          <table class="vg-batch-recall-table">
            <thead>
              <tr>
                <th>Tipo</th>
                <th>Reponedor</th>
                <th>Orden de carga</th>
                <th>Detectadas</th>
                <th>Retiradas</th>
                <th>Destino</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, index) in vans" :key="'van-' + index">
                <td>{{ row.target_type_label || row.target_type || '—' }}</td>
                <td>{{ row.restocker_name || '—' }}</td>
                <td>{{ row.loading_order_code || '—' }}</td>
                <td>{{ formatNumber(row.detected_qty) }}</td>
                <td>{{ formatNumber(row.withdrawn_units_count) }}</td>
                <td>{{ row.disposal_method_label || row.disposal_method || '—' }}</td>
                <td>{{ row.status_label || row.status || '—' }}</td>
              </tr>
            </tbody>
          </table>
          </div>
          </template>

          <div v-if="campaign.closure_notes" class="vg-batch-recall-note">
            <strong>Cierre:</strong> {{ campaign.closure_notes }}
          </div>
          <div v-if="campaign.cancel_reason" class="vg-batch-recall-note">
            <strong>Anulación:</strong> {{ campaign.cancel_reason }}
          </div>

          <p class="vg-batch-recall-empty">
            Documento sanitario sin importes económicos. Las notas internas de coste no forman
            parte de este expediente (Art. V.4).
          </p>
        </article>
      </div>

      <template #footer>
        <button type="button" class="vg-btn vg-btn--ghost" @click="close">Cerrar</button>
        <button
          type="button"
          class="vg-btn vg-btn--primary"
          :disabled="!hasReport || isLoading"
          data-testid="batch-recall-report-print"
          @click="print"
        >
          Imprimir Informe A4
        </button>
      </template>
    </ModalDialog>
  `
};

export default BatchRecallReportModal;
