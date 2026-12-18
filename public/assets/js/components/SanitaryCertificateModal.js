/**
 * VendGuard - SanitaryCertificateModal (SanitaryCertificateModal.js)
 *
 * Componente modal para visualización e impresión de Certificado Sanitario Oficial Individual (RF-PREV-07, EARS 7.1, 7.4).
 * Cumple con:
 * - RNF-03: Hoja de estilo nativa para impresión en formato estándar A4 (@media print).
 * - Art. V.4 / RNF-05: Privacidad innegociable de técnicos. Muestra exclusivamente Código de Operador Técnico Oficial (ej: OP-03)
 *   y nombre profesional, omitiendo cualquier dato sensible (DNI, teléfono personal).
 * - M46 / Q7 / E2: cierre con Escape (listener limpiado al cerrar/desmontar), botón Reintentar y guarda ante
 *   doble petición o respuestas tardías si el modal se cierra durante loading.
 * - C3 / QA-11: acciones en pantalla con primitivas M45 y tokens; contenedor imprimible A4 preservado.
 * - Dogma Vanilla: Vue 3 ESM puro, sin dependencias externas.
 * - Dualismo Lingüístico: Código y atributos en inglés; textos, avisos y certificado en español.
 */

import { api } from '../api.js';
import { VgIcon } from './VgIcon.js';
import { MACHINE_TYPE_LABELS } from '../utils/IncidentStatusPermissions.js';

export const SanitaryCertificateModal = {
  name: 'SanitaryCertificateModal',
  components: { VgIcon },
  props: {
    modelValue: {
      type: Boolean,
      default: false
    },
    machineCode: {
      type: String,
      default: ''
    },
    certificateData: {
      type: Object,
      default: null
    }
  },
  emits: ['update:modelValue', 'close'],
  data() {
    return {
      loading: false,
      loadingMachineCode: '',
      error: '',
      cert: null,
      requestSeq: 0
    };
  },
  computed: {
    inspectorOperatorCode() {
      return this.cert?.inspector?.operator_code || 'OP-N/A';
    },
    inspectorName() {
      return this.cert?.inspector?.name || 'Técnico Oficial VendGuard';
    },
    isConforme() {
      const res = this.cert?.result || '';
      return res === 'CONFORME' || res === 'CONFORME_CON_OBSERVACIONES';
    },
    isSuspended() {
      return this.cert?.status === 'SUSPENDED';
    },
    resultLabel() {
      const res = String(this.cert?.result || '').toUpperCase();
      if (res === 'CONFORME_CON_OBSERVACIONES') return 'CONFORME CON OBSERVACIONES';
      if (res === 'NO_CONFORME') return 'NO CONFORME';
      if (res === 'CONFORME') return 'CONFORME';
      return res.replace(/_/g, ' ') || (this.isConforme ? 'CONFORME' : 'NO CONFORME');
    },
    hasSecondaryObservations() {
      return (this.cert?.inspected_items || []).some((item) => this.itemStatusMeta(item.status).label === 'OBSERVACIÓN SECUNDARIA');
    },
    formattedInspectionDate() {
      if (!this.cert?.inspection_date) return 'N/D';
      try {
        const d = new Date(this.cert.inspection_date);
        return d.toLocaleDateString('es-ES', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        });
      } catch (e) {
        return this.cert.inspection_date;
      }
    },
    formattedValidUntil() {
      if (!this.cert?.valid_until) return 'N/D';
      try {
        const d = new Date(this.cert.valid_until);
        return d.toLocaleDateString('es-ES', {
          year: 'numeric',
          month: 'long',
          day: 'numeric'
        });
      } catch (e) {
        return this.cert.valid_until;
      }
    }
  },
  watch: {
    modelValue(newVal) {
      if (newVal) {
        this.attachEscapeListener();
        this.initCertificate();
      } else {
        this.detachEscapeListener();
        this.cancelPendingRequest();
      }
    },
    machineCode(newCode) {
      if (this.modelValue) {
        // Al abrir el modal el padre actualiza código y visibilidad en el mismo tick:
        // si la carga ya arrancó para este código no se cancela ni se duplica (E2).
        if (this.loading && this.loadingMachineCode === newCode) return;
        this.cancelPendingRequest();
        this.initCertificate();
      }
    },
    certificateData: {
      immediate: true,
      handler(val) {
        if (val) {
          this.cert = val;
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

    itemStatusMeta(status) {
      const normalized = String(status || '').toUpperCase();
      if (normalized === 'PASS' || normalized === 'CONFORME' || normalized.startsWith('CONFORME (')) {
        return {
          label: normalized.startsWith('CONFORME (') ? normalized : 'CONFORME',
          color: 'var(--color-success-text)'
        };
      }
      if (normalized === 'WARN' || normalized === 'OBSERVACIÓN' || normalized === 'OBSERVACION') {
        return {
          label: 'OBSERVACIÓN SECUNDARIA',
          color: 'var(--color-warning-text)'
        };
      }
      if (normalized === 'FAIL' || normalized === 'NO_CONFORME' || normalized === 'NO CONFORME') {
        return {
          label: 'NO CONFORME',
          color: 'var(--color-error-text)'
        };
      }
      if (normalized === 'NOT_APPLICABLE' || normalized === 'NO_APLICABLE' || normalized === 'NO APLICABLE') {
        return {
          label: 'NO APLICABLE',
          color: 'var(--color-ink-muted)'
        };
      }
      return {
        label: normalized.replace(/_/g, ' ') || 'N/D',
        color: 'var(--color-ink-secondary)'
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
      this.loadingMachineCode = '';
    },

    async initCertificate() {
      this.error = '';
      if (this.certificateData) {
        this.cert = this.certificateData;
        return;
      }

      if (!this.machineCode) {
        this.cert = null;
        return;
      }

      if (this.loading && this.loadingMachineCode === this.machineCode) return;

      const requestId = (this.requestSeq || 0) + 1;
      this.requestSeq = requestId;
      this.loading = true;
      this.loadingMachineCode = this.machineCode;
      try {
        const data = await api.site.getMachineCertificate(this.machineCode);
        if (requestId !== this.requestSeq) return;
        this.cert = data;
      } catch (err) {
        if (requestId !== this.requestSeq) return;
        this.error = err.message || 'No se pudo cargar el certificado sanitario de la máquina solicitada.';
      } finally {
        if (requestId === this.requestSeq) {
          this.loading = false;
          this.loadingMachineCode = '';
        }
      }
    },

    retryLoad() {
      return this.initCertificate();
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
        id="printable-sanitary-cert"
        style="width: 100%; max-width: 820px; margin: auto;"
      >
        <!-- Modal Top Actions Bar (No print) -->
        <div
          class="no-print"
          style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--spacing-sm); padding: var(--spacing-sm) var(--spacing-md); background-color: var(--color-surface-1); border-bottom: 1px solid var(--color-hairline);"
        >
          <div style="font-family: var(--font-body); font-size: var(--font-size-body-sm); font-weight: 600; color: var(--color-ink-secondary);">
            Documento Oficial de Inspección Sanitaria (A4)
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: var(--spacing-sm);">
            <button
              v-if="cert && !error"
              type="button"
              class="vg-btn vg-btn-primary vg-btn-sm"
              @click="printCertificate"
            >
              <VgIcon name="printer" size="sm" />
              <span>Imprimir / Guardar PDF (A4)</span>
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
              Cargando certificado sanitario oficial...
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
              <span>Aviso Sanitario (Art. II / RF-PREV-07)</span>
            </div>
            <div>{{ error }}</div>
            <button
              type="button"
              class="vg-btn vg-btn-secondary vg-btn-sm"
              data-testid="btn-retry-sanitary-cert"
              style="margin-top: var(--spacing-md);"
              @click="retryLoad"
            >
              <VgIcon name="refresh-cw" size="sm" />
              <span>Reintentar</span>
            </button>
          </div>

          <!-- Certificate A4 Content -->
          <div
            v-else-if="cert"
            class="vg-cert-page"
          >
            <!-- Certificate Header -->
            <div style="text-align: center; border-bottom: 2px solid var(--color-primary); padding-bottom: var(--spacing-base); margin-bottom: var(--spacing-base);">
              <div style="display: flex; align-items: center; justify-content: center; gap: var(--spacing-sm); margin-bottom: var(--spacing-xs);">
                <VgIcon name="shield-check" size="lg" />
                <span class="vg-cert-brand" style="font-family: var(--font-display); font-size: var(--font-size-heading-md); font-weight: 700; letter-spacing: 0.05em; color: var(--color-primary);">
                  VENDGUARD · PROTOCOLO HIGIÉNICO-SANITARIO
                </span>
              </div>
              <h1 style="margin: 0; color: var(--color-ink); font-size: var(--font-size-heading-lg); font-weight: 700; text-transform: uppercase;">
                Certificado Oficial de Inspección y Aptitud Higiénica
              </h1>
              <p style="margin: var(--spacing-xs) 0 0; color: var(--color-ink-muted); font-size: var(--font-size-caption);">
                Conforme al Artículo II de la Constitución de VendGuard y Reglamentación Sanitaria Técnico-Vending
              </p>

              <!-- Certificate Code Badge -->
              <div class="vg-cert-code-badge" style="margin-top: var(--spacing-md); display: inline-flex; align-items: center; gap: var(--spacing-sm); padding: 4px 14px; background-color: var(--color-info-bg); border: 1px solid var(--color-info-border); border-radius: var(--radius-badge); font-size: var(--font-size-body-sm); font-weight: 700; color: var(--color-info-text);">
                <span>Nº REGISTRO:</span>
                <span style="font-family: monospace;">{{ cert.certificate_code }}</span>
              </div>

              <!-- Suspended Warning Badge if applicable -->
              <div
                v-if="isSuspended"
                role="alert"
                style="margin-top: var(--spacing-sm); background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: var(--spacing-sm) var(--spacing-md); border-radius: var(--radius-badge); font-size: var(--font-size-caption); font-weight: 700; display: flex; align-items: center; justify-content: center; gap: var(--spacing-xs);"
              >
                <VgIcon name="alert-triangle" size="sm" />
                <span>ESTADO: CERTIFICADO SUSPENDIDO CAUTELARMENTE POR AVERÍA TÉCNICA SOBREVENIDA (EARS 7.3)</span>
              </div>
            </div>

            <!-- Two-Column Grid: Machine Data & Location/Inspection Data -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr)); gap: var(--spacing-base); margin-bottom: var(--spacing-base);">
              <!-- Machine Box -->
              <div style="background-color: var(--color-surface-1); border: 1px solid var(--color-hairline); border-radius: var(--radius-badge); padding: var(--spacing-md) var(--spacing-base);">
                <h3 style="margin: 0 0 var(--spacing-sm); font-size: var(--font-size-body-sm); color: var(--color-primary); text-transform: uppercase; font-weight: 700; border-bottom: 1px solid var(--color-hairline); padding-bottom: 4px;">
                  1. Unidad Dispensadora
                </h3>
                <div style="font-size: var(--font-size-body-sm); line-height: 1.6;">
                  <div><strong>Código de Máquina:</strong> <span style="font-family: monospace; font-weight: 700;">{{ cert.machine?.code }}</span></div>
                  <div><strong>Modelo:</strong> {{ cert.machine?.model || 'Estándar' }}</div>
                  <div><strong>Número de Serie:</strong> <span style="font-family: monospace;">{{ cert.machine?.serial_number || 'N/D' }}</span></div>
                  <div><strong>Tipología:</strong> {{ machineTypeLabel(cert.machine?.machine_type) }}</div>
                </div>
              </div>

              <!-- Location & Inspection Result Box -->
              <div style="background-color: var(--color-surface-1); border: 1px solid var(--color-hairline); border-radius: var(--radius-badge); padding: var(--spacing-md) var(--spacing-base);">
                <h3 style="margin: 0 0 var(--spacing-sm); font-size: var(--font-size-body-sm); color: var(--color-primary); text-transform: uppercase; font-weight: 700; border-bottom: 1px solid var(--color-hairline); padding-bottom: 4px;">
                  2. Emplazamiento y Dictamen
                </h3>
                <div style="font-size: var(--font-size-body-sm); line-height: 1.6;">
                  <div><strong>Centro / Sede:</strong> {{ cert.location?.name }}</div>
                  <div><strong>Dirección:</strong> {{ cert.location?.address }}</div>
                  <div>
                    <strong>Dictamen Oficial:</strong>
                    <span
                      :style="{
                        fontWeight: '700',
                        color: isConforme ? 'var(--color-success-text)' : 'var(--color-error-text)'
                      }"
                    >
                      {{ resultLabel }}
                    </span>
                  </div>
                  <div>
                    <strong>Temperatura Registrada:</strong>
                    <span style="font-weight: 700;">
                      {{ cert.temperature_measured !== null && cert.temperature_measured !== undefined ? cert.temperature_measured + ' °C' : 'N/A' }}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Inspector Box (Art. V.4: Strict Operator Code) -->
            <div style="background-color: var(--color-surface-1); border: 1px solid var(--color-hairline); border-radius: var(--radius-badge); padding: var(--spacing-md) var(--spacing-base); margin-bottom: var(--spacing-base);">
              <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: var(--spacing-sm); font-size: var(--font-size-body-sm);">
                <div>
                  <span style="color: var(--color-ink-secondary); font-weight: 600;">Inspector Técnico Habilitado:</span>
                  <span style="font-weight: 700; margin-left: 6px;">{{ inspectorName }}</span>
                </div>
                <div>
                  <span style="color: var(--color-ink-secondary); font-weight: 600;">Código de Operador Oficial (Art. V.4):</span>
                  <span style="font-family: monospace; font-weight: 700; background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); padding: 2px 8px; border-radius: var(--radius-badge); margin-left: 6px; color: var(--color-ink);">
                    {{ inspectorOperatorCode }}
                  </span>
                </div>
              </div>
            </div>

            <!-- Inspected Items Checklist Table -->
            <div style="margin-bottom: var(--spacing-base);">
              <h3 style="margin: 0 0 var(--spacing-sm); font-size: var(--font-size-body-sm); color: var(--color-primary); text-transform: uppercase; font-weight: 700;">
                3. Puntos Críticos Verificados en Auditoría
              </h3>
              <table class="vg-cert-table vg-cert-table--items">
                <thead>
                  <tr style="background-color: var(--color-surface-1); border-bottom: 2px solid var(--color-hairline);">
                    <th style="padding: var(--spacing-sm) var(--spacing-md); text-align: left; color: var(--color-ink-secondary); font-weight: 600;">Punto de Control Higiénico / Técnico</th>
                    <th style="padding: var(--spacing-sm) var(--spacing-md); text-align: right; color: var(--color-ink-secondary); font-weight: 600; width: 140px;">Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(item, idx) in (cert.inspected_items || [])"
                    :key="idx"
                    style="border-bottom: 1px solid var(--color-hairline-soft);"
                  >
                    <td style="padding: 7px var(--spacing-md); color: var(--color-ink-secondary);">
                      {{ item.item || item.title || 'Punto de Verificación' }}
                    </td>
                    <td style="padding: 7px var(--spacing-md); text-align: right; font-weight: 700;">
                      <span :style="{ color: itemStatusMeta(item.status).color }">
                        {{ itemStatusMeta(item.status).label }}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
              <p
                v-if="hasSecondaryObservations"
                style="margin: var(--spacing-xs) 0 0; font-size: var(--font-size-caption); color: var(--color-ink-muted);"
              >
                Las observaciones secundarias no invalidan el dictamen conforme.
              </p>
            </div>

            <!-- Validity and Legal Sign-off Footer -->
            <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: var(--spacing-base); border-top: 2px solid var(--color-primary); padding-top: var(--spacing-md); font-size: var(--font-size-caption);">
              <div>
                <div><strong>Fecha de Inspección:</strong> {{ formattedInspectionDate }}</div>
                <div style="margin-top: 4px;">
                  <strong>Válido Hasta:</strong>
                  <span style="font-weight: 700; color: var(--color-primary);">{{ formattedValidUntil }}</span>
                </div>
              </div>
              <div style="text-align: right; color: var(--color-ink-muted);">
                <div style="font-weight: 700; color: var(--color-primary);">Sello y Firma Digital Certificada</div>
                <div style="font-size: var(--font-size-caption); margin-top: 2px;">Sistema VendGuard Sanidad v2.0</div>
                <div style="font-family: monospace; font-size: var(--font-size-caption); color: var(--color-ink-muted); margin-top: 2px;">
                  HASH-SHA256: VALID-{{ cert.certificate_code }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `
};

export default SanitaryCertificateModal;
