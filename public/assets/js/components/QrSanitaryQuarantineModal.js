/**
 * VendGuard - QrSanitaryQuarantineModal (QrSanitaryQuarantineModal.js)
 * 
 * Componente público desplegado tras escaneo QR de una máquina en cuarentena sanitaria (RF-PREV-01, RF-PREV-04, Art. II).
 * 
 * Mandatos constitucionales cumplidos:
 * - Constitución Art. II: Principio de Precaución y Seguridad Alimentaria.
 *   Exhibe alerta visual prominente en rojo vivo advirtiendo de la prohibición absoluta de consumo.
 * - Bloqueo Total: Impide la compra, dispensación y apertura de nuevos reportes redundantes.
 * - Constitución Art. V.4: Muestra el expediente técnico activo (#INC-xxxx) sin exponer datos privados del técnico.
 * - Dogma Vanilla: Componente Vue 3 ESM puro sin dependencias de compiladores.
 * - Dualismo Lingüístico: Lógica y propiedades en inglés; avisos y textos en español.
 */

import { VgIcon } from './VgIcon.js';
import { SANITARY_THERMAL_RISK_LABEL } from '../utils/IncidentStatusPermissions.js';

export const QrSanitaryQuarantineModal = {
  name: 'QrSanitaryQuarantineModal',
  components: {
    VgIcon
  },
  props: {
    machine: {
      type: Object,
      default: () => ({})
    },
    location: {
      type: Object,
      default: () => ({})
    },
    alert: {
      type: Object,
      default: () => ({})
    },
    activeIncident: {
      type: Object,
      default: null
    }
  },
  emits: ['go-home'],
  computed: {
    alertTitle() {
      return this.alert?.title || 'MÁQUINA FUERA DE SERVICIO POR CONTROL HIGIÉNICO-SANITARIO';
    },
    /** Título visible con guiones no separables (U+2011) para no partir «HIGIÉNICO-SANITARIO» a 360 px. */
    displayAlertTitle() {
      return this.alertTitle.replace(/-/g, '\u2011');
    },
    alertMessage() {
      return this.alert?.message || 'Por imperativo del Artículo II de la Constitución (Seguridad Alimentaria), queda prohibida la adquisición y consumo de productos de esta unidad.';
    },
    ticketCode() {
      const code = this.activeIncident?.ticket_code || '';
      if (!code) return '';
      return code.startsWith('#') ? code : `#${code}`;
    },
    incidentStatusLabel() {
      return this.activeIncident?.status_label || 'Intervención técnica prioritaria en curso';
    },
    /**
     * Distintivo literal de riesgo térmico (RF-03.5.1, Art. II). El servidor publica
     * `alert.thermal_risk_label`; si por cualquier motivo no llegara, se cae a la
     * constante compartida con el portal de sede para que el aviso nunca se muestre
     * mudo ni con un copy divergente del que lee el responsable de la máquina.
     */
    thermalRiskLabel() {
      return this.alert?.thermal_risk_label || SANITARY_THERMAL_RISK_LABEL;
    }
  },
  methods: {
    handleGoHome() {
      this.$emit('go-home');
    }
  },
  template: `
    <div
      class="qr-card qr-quarantine-card"
      data-testid="quarantine-card"
      style="background-color: var(--color-error-bg); border: 2px solid var(--color-error-border); border-radius: var(--radius-card); padding: var(--spacing-lg) var(--spacing-base); box-shadow: var(--shadow-card); text-align: center; margin-bottom: var(--spacing-lg);"
    >
      <!-- Prominent Stop Icon -->
      <div style="margin-bottom: var(--spacing-md); display: inline-flex; align-items: center; justify-content: center; width: 56px; height: 56px; border-radius: var(--radius-full); background-color: var(--color-surface-card); border: 2px solid var(--color-error-border); color: var(--color-error-text);">
        <VgIcon name="ban" size="lg" />
      </div>

      <!-- Critical Red Badge -->
      <div style="margin-bottom: var(--spacing-md);">
        <span
          class="qr-quarantine-badge"
          style="display: inline-block; background-color: var(--color-error-text); color: var(--color-surface-card); font-family: var(--font-display); font-size: var(--font-size-caption); font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; padding: 4px 12px; border-radius: var(--radius-badge);"
        >
          ALERTA SANITARIA · ARTÍCULO II
        </span>
      </div>

      <!-- Thermal Risk Distinctive (RF-03.5.1, Art. II) -->
      <div
        class="qr-thermal-risk-chip"
        data-testid="quarantine-thermal-risk-badge"
        style="display: flex; align-items: center; gap: var(--spacing-xs); background-color: var(--color-surface-card); border: 1px solid var(--color-error-border); border-radius: var(--radius-badge); padding: 10px 12px; margin-bottom: var(--spacing-md); font-family: var(--font-display); font-size: var(--font-size-body-sm); font-weight: 700; color: var(--color-error-text); line-height: 1.35; text-align: left;"
      >
        <VgIcon name="thermometer" size="sm" />
        <span>{{ thermalRiskLabel }}</span>
      </div>

      <!-- Alert Title -->
      <h2
        class="qr-quarantine-title"
        data-testid="quarantine-title"
        style="font-family: var(--font-display); font-size: var(--font-size-heading-md); font-weight: 700; color: var(--color-error-text); text-transform: uppercase; line-height: 1.3; margin: 0 0 var(--spacing-md) 0;"
      >
        {{ displayAlertTitle }}
      </h2>

      <!-- Mandatory Constitutional Warning Text (Art. II) -->
      <div
        class="qr-quarantine-notice-box"
        data-testid="quarantine-message"
        style="background-color: var(--color-surface-card); border: 1px solid var(--color-error-border); border-radius: var(--radius-sm); padding: 14px 16px; margin-bottom: var(--spacing-md); text-align: left;"
      >
        <p style="font-family: var(--font-body); font-size: var(--font-size-body-sm); font-weight: 600; color: var(--color-error-text); margin: 0; line-height: 1.5;">
          {{ alertMessage }}
        </p>
      </div>

      <!-- Prohibitions Callout -->
      <div style="display: flex; align-items: flex-start; gap: var(--spacing-xs); background-color: var(--color-surface-card); border: 1px solid var(--color-error-border); border-radius: var(--radius-sm); padding: 10px 14px; margin-bottom: var(--spacing-md); font-family: var(--font-body); font-size: var(--font-size-caption); color: var(--color-error-text); font-weight: 600; text-align: left;">
        <VgIcon name="alert-triangle" size="sm" />
        <span>Dispensación de productos y cobros bloqueados automáticamente por seguridad.</span>
      </div>

      <!-- Machine Identification Chip -->
      <div
        class="qr-machine-chip-card"
        style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-sm); padding: 12px 14px; margin-bottom: var(--spacing-md); text-align: left;"
      >
        <div style="display: flex; justify-content: space-between; align-items: center; gap: var(--spacing-sm); margin-bottom: 4px;">
          <span data-testid="quarantine-machine-code" style="font-family: var(--font-body); font-variant-numeric: tabular-nums; font-size: var(--font-size-body-sm); font-weight: 700; color: var(--color-ink); white-space: nowrap;">
            [{{ machine?.code || 'VEND-CODE' }}]
          </span>
          <span style="font-size: var(--font-size-caption); font-weight: 700; color: var(--color-error-text); background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); padding: 2px 6px; border-radius: var(--radius-badge); white-space: nowrap;">
            En Cuarentena
          </span>
        </div>
        <div data-testid="quarantine-machine-model" style="font-family: var(--font-body); font-size: var(--font-size-body-sm); font-weight: 600; color: var(--color-ink); margin-bottom: 4px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
          {{ machine?.model || '' }}
        </div>
        <div style="display: flex; align-items: center; gap: 4px; font-family: var(--font-body); font-size: var(--font-size-caption); color: var(--color-ink-secondary);">
          <VgIcon name="map-pin" size="sm" />
          <span>{{ location?.name || 'Sede' }} <span v-if="machine?.floor_wing">({{ machine.floor_wing }})</span></span>
        </div>
      </div>

      <!-- Active Incident Info if Available (Art. V.4: Strict Operator Privacy) -->
      <div
        v-if="ticketCode"
        class="qr-incident-info-box"
        data-testid="quarantine-ticket-info"
        style="background-color: var(--color-surface-1); border: 1px solid var(--color-hairline); border-radius: var(--radius-sm); padding: 10px 14px; margin-bottom: var(--spacing-base); font-size: var(--font-size-caption); text-align: left;"
      >
        <div style="color: var(--color-ink-secondary); font-weight: 600; margin-bottom: 2px;">
          Incidencia técnica correctiva en curso:
        </div>
        <div style="display: flex; align-items: center; justify-content: space-between; gap: var(--spacing-sm);">
          <strong data-testid="quarantine-ticket-code" style="font-family: var(--font-body); font-variant-numeric: tabular-nums; font-size: var(--font-size-body-sm); color: var(--color-ink); white-space: nowrap;">
            {{ ticketCode }}
          </strong>
          <span style="color: var(--color-primary-dark); font-weight: 700; font-size: var(--font-size-caption);">
            {{ incidentStatusLabel }}
          </span>
        </div>
      </div>

      <!-- Reporting Block Clarification -->
      <p style="font-family: var(--font-body); font-size: var(--font-size-caption); color: var(--color-ink-muted); margin: 0 0 var(--spacing-base) 0; line-height: 1.4;">
        No es necesario remitir un nuevo aviso: el servicio técnico ya ha sido movilizado con máxima urgencia.
      </p>

      <!-- Exit Button: secondary per K3 so crimson stays reserved for the Art. II alert. -->
      <button
        type="button"
        class="vg-btn vg-btn-lg vg-btn-secondary w-100"
        @click="handleGoHome"
      >
        Ir a la portada de VendGuard
      </button>
    </div>
  `
};

export default QrSanitaryQuarantineModal;
