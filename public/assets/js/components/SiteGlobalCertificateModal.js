/**
 * VendGuard - SiteGlobalCertificateModal (SiteGlobalCertificateModal.js)
 *
 * Componente modal para visualización e impresión del Certificado Global Consolidado de Sede (RF-PREV-07, EARS 7.2).
 * Cumple con:
 * - Dictamen global transparente: CONFORME, CONFORME_CON_OBSERVACIONES o CONDICIONADO ante incidencias de parque.
 * - Desglose de cada una de las unidades instaladas en el edificio del cliente.
 * - RNF-03: Hoja de estilo para impresión nativa en A4 (@media print).
 * - Art. II: Prioridad sanitaria absoluta ante riesgos alimentarios y cuarentenas activas.
 * - M46 / Q7 / E2: cierre con Escape (listener limpiado al cerrar/desmontar), botón Reintentar y guarda ante
 *   doble petición o respuestas tardías si el modal se cierra durante loading.
 * - C3 / QA-11: acciones en pantalla con primitivas M45 y tokens; contenedor imprimible A4 preservado.
 * - Dogma Vanilla: Vue 3 ESM puro, sin compiladores externos.
 * - Dualismo Lingüístico: Código y lógica en inglés; interfaz gráfica y dictamen en español.
 */

import { api } from '../api.js';
import { VgIcon } from './VgIcon.js';
import { MACHINE_TYPE_LABELS } from '../utils/IncidentStatusPermissions.js';

const MACHINE_VERDICT_LABELS = Object.freeze({
  CONFORME: 'CONFORME',
  CONFORME_CON_OBSERVACIONES: 'CONFORME CON OBSERVACIONES',
  NO_CONFORME: 'NO CONFORME',
  CONDICIONADO: 'CONDICIONADO',
  VENCIDO: 'VENCIDO',
  SUSPENDIDO: 'SUSPENDIDO',
  PENDIENTE_INSPECCION: 'INSPECCIÓN PENDIENTE',
  PAUSA_ESTACIONAL: 'PAUSA ESTACIONAL'
});

export const SiteGlobalCertificateModal = {
  name: 'SiteGlobalCertificateModal',
  components: { VgIcon },
  props: {
    modelValue: {
      type: Boolean,
      default: false
    },
    globalData: {
      type: Object,
      default: null
    }
  },
  emits: ['update:modelValue', 'close'],
  data() {
    return {
      loading: false,
      error: '',
      report: null,
      requestSeq: 0
    };
  },
  computed: {
    globalVerdict() {
      return this.report?.global_verdict || this.report?.verdict || 'CONFORME';
    },
    isCondicionado() {
      return this.globalVerdict === 'CONDICIONADO' || this.report?.has_quarantine_or_expired === true;
    },
    verdictBadgeInfo() {
      if (this.isCondicionado) {
        return {
          label: 'DICTAMEN GLOBAL: CONDICIONADO',
          color: 'var(--color-error-text)',
          bg: 'var(--color-error-bg)',
          border: 'var(--color-error-border)',
          vgIcon: 'alert-triangle'
        };
      }
      if (this.globalVerdict === 'CONFORME_CON_OBSERVACIONES') {
        return {
          label: 'DICTAMEN GLOBAL: CONFORME CON OBSERVACIONES',
          color: 'var(--color-warning-text)',
          bg: 'var(--color-warning-bg)',
          border: 'var(--color-warning-border)',
          vgIcon: 'info'
        };
      }
      return {
        label: 'DICTAMEN GLOBAL: CONFORME',
        color: 'var(--color-success-text)',
        bg: 'var(--color-success-bg)',
        border: 'var(--color-success-border)',
        vgIcon: 'check-circle'
      };
    },
    machinesBreakdown() {
      return this.report?.machines_breakdown || [];
    },
    formattedIssueDate() {
      const dStr = this.report?.issue_date;
      if (!dStr) return 'N/D';
      try {
        const d = new Date(dStr);
        return d.toLocaleDateString('es-ES', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        });
      } catch (e) {
        return dStr;
      }
    }
  },
  watch: {
    modelValue(newVal) {
      if (newVal) {
        this.attachEscapeListener();
        this.initReport();
      } else {
        this.detachEscapeListener();
        this.cancelPendingRequest();
      }
    },
    globalData: {
      immediate: true,
      handler(val) {
        if (val) {
          this.report = val;
        }
      }
    }
  },
  mounted() {
    if (this.modelValue) {
      this.attachEscapeListener();
    }
  },
  beforeUnmount() {
    this.detachEscapeListener();
    this.cancelPendingRequest();
  },
  methods: {
    machineTypeLabel(type) {
      return MACHINE_TYPE_LABELS[type] || type || 'N/D';
    },

    machineVerdictMeta(verdict, quarantine = false) {
      const normalized = String(verdict || '').toUpperCase();
      const label = MACHINE_VERDICT_LABELS[normalized] || normalized.replace(/_/g, ' ') || 'PENDIENTE';
      if (quarantine || ['NO_CONFORME', 'CONDICIONADO', 'VENCIDO', 'SUSPENDIDO'].includes(normalized)) {
        return {
          label: quarantine && normalized === 'CONFORME' ? 'NO CONFORME' : label,
          color: 'var(--color-error-text)',
          bg: 'var(--color-error-bg)',
          border: 'var(--color-error-border)',
          vgIcon: 'ban'
        };
      }
      if (normalized === 'CONFORME') {
        return {
          label,
          color: 'var(--color-success-text)',
          bg: 'var(--color-success-bg)',
          border: 'var(--color-success-border)',
          vgIcon: 'check-circle'
        };
      }
      if (normalized === 'CONFORME_CON_OBSERVACIONES' || normalized === 'PENDIENTE_INSPECCION') {
        return {
          label,
          color: 'var(--color-warning-text)',
          bg: 'var(--color-warning-bg)',
          border: 'var(--color-warning-border)',
          vgIcon: 'clock'
        };
      }
      return {
        label,
        color: 'var(--color-ink-secondary)',
        bg: 'var(--color-surface-1)',
        border: 'var(--color-hairline-soft)',
        vgIcon: 'info'
      };
    },

    attachEscapeListener() {
      if (typeof document === 'undefined') return;
      if (!this._escapeHandler) {
        this._escapeHandler = (event) => this.onKeydown(event);
      }
      document.addEventListener('keydown', this._escapeHandler);
    },

    detachEscapeListener() {
      if (typeof document === 'undefined') return;
      if (this._escapeHandler) {
        document.removeEventListener('keydown', this._escapeHandler);
        this._escapeHandler = null;
      }
    },

    onKeydown(event) {
      if (event && event.key === 'Escape') {
        if (typeof event.preventDefault === 'function') {
          event.preventDefault();
        }
        this.close();
      }
    },

    cancelPendingRequest() {
      this.requestSeq = (this.requestSeq || 0) + 1;
      this.loading = false;
    },

    async initReport() {
      this.error = '';
      if (this.globalData) {
        this.report = this.globalData;
        return;
      }

      if (this.loading) return;

      const requestId = (this.requestSeq || 0) + 1;
      this.requestSeq = requestId;
      this.loading = true;
      try {
        const data = await api.site.getGlobalCertificate();
        if (requestId !== this.requestSeq) return;
        this.report = data;
      } catch (err) {
        if (requestId !== this.requestSeq) return;
        this.error = err.message || 'No se pudo obtener el certificado global consolidado de la sede.';
      } finally {
        if (requestId === this.requestSeq) {
          this.loading = false;
        }
      }
    },

    retryLoad() {
      return this.initReport();
    },

    printCertificate() {
      window.print();
    },

    close() {
      this.detachEscapeListener();
      this.cancelPendingRequest();
      this.$emit('update:modelValue', false);
      this.$emit('close');
    }
  },
  template: `
    <div
      v-if="modelValue"
      class="vg-modal-backdrop vg-cert-backdrop"
      @click.self="close"
    >
      <div
        class="vg-card vg-cert-printable-container vg-cert-modal"
        id="printable-global-cert"
        style="width: 100%; max-width: 900px; margin: auto;"
      >
        <!-- Modal Top Actions Bar (No print) -->
        <div
          class="no-print"
          style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--spacing-sm); padding: var(--spacing-sm) var(--spacing-md); background-color: var(--color-surface-1); border-bottom: 1px solid var(--color-hairline);"
        >
          <div style="font-family: var(--font-body); font-size: var(--font-size-body-sm); font-weight: 600; color: var(--color-ink-secondary);">
            Certificado Global Consolidado de Sede (A4)
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: var(--spacing-sm);">
            <button
              v-if="report && !error"
              type="button"
              class="vg-btn vg-btn-primary vg-btn-sm"
              @click="printCertificate"
            >
              <VgIcon name="printer" size="sm" />
              <span>Imprimir Certificado Consolidado (A4)</span>
            </button>
            <button
              type="button"
              class="vg-btn vg-btn-secondary vg-btn-sm"
              @click="close"
            >
              <VgIcon name="x-circle" size="sm" />
              <span>Cerrar</span>
            </button>
          </div>
        </div>

        <!-- Scrollable Document Body -->
        <div class="vg-cert-modal__body">
          <!-- Loading State -->
          <div v-if="loading" style="text-align: center; padding: var(--spacing-3xl) var(--spacing-base);">
            <VgIcon name="refresh-cw" size="lg" />
            <p style="font-family: var(--font-body); color: var(--color-ink-secondary); font-size: var(--font-size-body-sm); margin-top: var(--spacing-sm);">
              Generando certificado global consolidado de sede...
            </p>
          </div>

          <!-- Error Alert -->
          <div
            v-else-if="error"
            role="alert"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: var(--spacing-base); border-radius: var(--radius-card); font-family: var(--font-body); font-size: var(--font-size-body-sm);"
          >
            <div style="display: flex; align-items: center; gap: var(--spacing-sm); font-weight: 700; margin-bottom: var(--spacing-xs);">
              <VgIcon name="alert-triangle" size="md" />
              <span>Error en Emisión de Certificado Global</span>
            </div>
            <div>{{ error }}</div>
            <button
              type="button"
              class="vg-btn vg-btn-secondary vg-btn-sm"
              data-testid="btn-retry-global-cert"
              style="margin-top: var(--spacing-md);"
              @click="retryLoad"
            >
              <VgIcon name="refresh-cw" size="sm" />
              <span>Reintentar</span>
            </button>
          </div>

          <!-- Global Certificate A4 Content -->
          <div
            v-else-if="report"
            class="vg-cert-page"
          >
            <!-- Header -->
            <div style="text-align: center; border-bottom: 2px solid var(--color-primary); padding-bottom: var(--spacing-base); margin-bottom: var(--spacing-base);">
              <div style="display: flex; align-items: center; justify-content: center; gap: var(--spacing-sm); margin-bottom: var(--spacing-xs);">
                <VgIcon name="building" size="lg" />
                <span class="vg-cert-brand" style="font-family: var(--font-display); font-size: var(--font-size-heading-md); font-weight: 700; letter-spacing: 0.05em; color: var(--color-primary);">
                  VENDGUARD · AUDITORÍA SANITARIA CONSOLIDADA
                </span>
              </div>
              <h1 style="margin: 0; color: var(--color-ink); font-size: var(--font-size-heading-lg); font-weight: 700; text-transform: uppercase;">
                Certificado Global de Conformidad Higiénico-Sanitaria de Sede
              </h1>
              <p style="margin: var(--spacing-xs) 0 0; color: var(--color-ink-muted); font-size: var(--font-size-caption);">
                Acreditación general de aptitud higiénica para centros con parque de máquinas expendedoras instaladas
              </p>

              <!-- Certificate Code Badge -->
              <div class="vg-cert-code-badge" style="margin-top: var(--spacing-md); display: inline-flex; align-items: center; gap: var(--spacing-sm); padding: 4px 14px; background-color: var(--color-info-bg); border: 1px solid var(--color-info-border); border-radius: var(--radius-badge); font-size: var(--font-size-body-sm); font-weight: 700; color: var(--color-info-text);">
                <span>EXPEDIENTE CONSOLIDADO:</span>
                <span style="font-family: monospace;">{{ report.global_certificate_code }}</span>
              </div>
            </div>

            <!-- Site Identification & Issue Date -->
            <div style="background-color: var(--color-surface-1); border: 1px solid var(--color-hairline); border-radius: var(--radius-badge); padding: var(--spacing-md) var(--spacing-base); margin-bottom: var(--spacing-base); display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--spacing-md); font-size: var(--font-size-body-sm);">
              <div>
                <div><strong>Edificio / Centro:</strong> {{ report.location?.name }}</div>
                <div style="margin-top: 3px;"><strong>Dirección:</strong> {{ report.location?.address }}</div>
                <div style="margin-top: 3px;"><strong>Código de Sede:</strong> <span style="font-family: monospace; font-weight: 700;">{{ report.location?.site_code }}</span></div>
              </div>
              <div style="text-align: right;">
                <div><strong>Fecha de Emisión:</strong> {{ formattedIssueDate }}</div>
                <div style="margin-top: 3px; color: var(--color-ink-muted);">Parque Total Auditado: <strong>{{ machinesBreakdown.length }}</strong> {{ machinesBreakdown.length === 1 ? 'máquina' : 'máquinas' }}</div>
              </div>
            </div>

            <!-- Global Verdict Prominent Banner -->
            <div
              role="status"
              :style="{
                backgroundColor: verdictBadgeInfo.bg,
                border: '2px solid ' + verdictBadgeInfo.border,
                color: verdictBadgeInfo.color,
                borderRadius: 'var(--radius-badge)',
                padding: 'var(--spacing-base)',
                marginBottom: 'var(--spacing-lg)'
              }"
            >
              <div style="display: flex; align-items: center; gap: var(--spacing-sm); font-size: var(--font-size-body-md); font-weight: 700; letter-spacing: 0.02em;">
                <VgIcon :name="verdictBadgeInfo.vgIcon" size="lg" />
                <span>{{ verdictBadgeInfo.label }}</span>
              </div>
              <p style="margin: var(--spacing-sm) 0 0; font-size: var(--font-size-body-sm); line-height: 1.5; font-weight: 500;">
                {{ report.verdict_explanation || (isCondicionado ? 'El centro dispone de una o más máquinas en cuarentena sanitaria o vencidas que condicionan la aptitud higiénica global hasta su total subsanación técnica.' : (globalVerdict === 'CONFORME_CON_OBSERVACIONES' ? 'Todas las máquinas cumplen los estándares críticos con observaciones secundarias o inspecciones pendientes de seguimiento.' : 'Todas las unidades instaladas en el centro cumplen satisfactoriamente con la normativa higiénico-sanitaria vigente.')) }}
              </p>
            </div>

            <!-- Machines Breakdown Table -->
            <div style="margin-bottom: var(--spacing-lg);">
              <h3 style="margin: 0 0 var(--spacing-sm); font-size: var(--font-size-body-sm); color: var(--color-primary); text-transform: uppercase; font-weight: 700;">
                Desglose Detallado del Parque de Máquinas
              </h3>
              <table class="vg-cert-table vg-cert-table--global">
                <thead>
                  <tr style="background-color: var(--color-surface-1); border-bottom: 2px solid var(--color-hairline);">
                    <th style="padding: var(--spacing-sm) 10px; text-align: left; color: var(--color-ink-secondary); font-weight: 600;">Máquina</th>
                    <th style="padding: var(--spacing-sm) 10px; text-align: left; color: var(--color-ink-secondary); font-weight: 600;">Tipo</th>
                    <th style="padding: var(--spacing-sm) 10px; text-align: left; color: var(--color-ink-secondary); font-weight: 600;">Ubicación</th>
                    <th style="padding: var(--spacing-sm) 10px; text-align: center; color: var(--color-ink-secondary); font-weight: 600;">Dictamen</th>
                    <th style="padding: var(--spacing-sm) 10px; text-align: left; color: var(--color-ink-secondary); font-weight: 600;">Detalle / Observaciones</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="mach in machinesBreakdown"
                    :key="mach.code"
                    :style="{
                      borderBottom: '1px solid var(--color-hairline-soft)',
                      backgroundColor: mach.quarantine ? 'var(--color-error-bg)' : 'transparent'
                    }"
                  >
                    <td data-label="Máquina" style="padding: var(--spacing-sm) 10px; font-family: monospace; font-weight: 700; color: var(--color-ink);">
                      {{ mach.code }}
                    </td>
                    <td data-label="Tipo" style="padding: var(--spacing-sm) 10px; color: var(--color-ink-secondary);">
                      {{ machineTypeLabel(mach.machine_type) }}
                    </td>
                    <td data-label="Ubicación" style="padding: var(--spacing-sm) 10px; color: var(--color-ink-secondary);">
                      {{ mach.floor_wing || 'General' }}
                    </td>
                    <td data-label="Dictamen" style="padding: var(--spacing-sm) 10px; text-align: center;">
                      <span
                        :style="{
                          backgroundColor: machineVerdictMeta(mach.verdict, mach.quarantine).bg,
                          color: machineVerdictMeta(mach.verdict, mach.quarantine).color,
                          border: '1px solid ' + machineVerdictMeta(mach.verdict, mach.quarantine).border,
                          fontWeight: '700',
                          padding: '2px 8px',
                          borderRadius: 'var(--radius-badge)',
                          fontSize: 'var(--font-size-caption)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px'
                        }"
                      >
                        <VgIcon :name="machineVerdictMeta(mach.verdict, mach.quarantine).vgIcon" size="sm" />
                        <span>{{ machineVerdictMeta(mach.verdict, mach.quarantine).label }}</span>
                      </span>
                    </td>
                    <td data-label="Detalle / Observaciones" style="padding: var(--spacing-sm) 10px; color: mach.quarantine ? 'var(--color-error-text)' : 'var(--color-ink-secondary)'; font-size: var(--font-size-caption);">
                      {{ mach.detail || '-' }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- Legal Sanitary Sign-off Footer -->
            <div style="border-top: 2px solid var(--color-primary); padding-top: var(--spacing-md); display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: var(--spacing-md); font-size: var(--font-size-caption); color: var(--color-ink-muted);">
              <div>
                <strong>Aviso Legal de Responsabilidad:</strong> Este certificado refleja el estado técnico e higiénico auditado in situ
                conforme a las directrices de Sanidad y Buenas Prácticas de Distribución Automática.
              </div>
              <div style="text-align: right; font-family: monospace; color: var(--color-ink-muted);">
                VENDGUARD CONSOLIDATED AUDIT SYSTEM
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `
};

export default SiteGlobalCertificateModal;
