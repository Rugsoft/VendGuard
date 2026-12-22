/**
 * VendGuard - QrSeasonalPauseNotice (QrSeasonalPauseNotice.js)
 * 
 * Componente informativo desplegado tras escaneo QR de una máquina en Pausa Estacional (RF-PREV-01, EARS 1.5, Decisión 9).
 * 
 * Propósito:
 * - Informar de forma transparente de la suspensión temporal del servicio por vacaciones del centro.
 * - Confirmar la ausencia de productos perecederos en el interior de la unidad.
 * - Desactivar el formulario de averías para evitar falsos reportes de clientes.
 * - Dogma Vanilla: Componente Vue 3 ESM puro.
 * - Dualismo Lingüístico: Código en inglés; mensajes al ciudadano en español.
 */

import { VgIcon } from './VgIcon.js';

export const QrSeasonalPauseNotice = {
  name: 'QrSeasonalPauseNotice',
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
    }
  },
  emits: ['go-home'],
  computed: {
    alertTitle() {
      return this.alert?.title || 'DISPOSITIVO EN PAUSA ESTACIONAL PROGRAMADA';
    },
    alertMessage() {
      return this.alert?.message || 'Esta máquina se encuentra vacía de productos perecederos por periodo vacacional. Reanudará el servicio tras revisión sanitaria previa.';
    }
  },
  methods: {
    handleGoHome() {
      this.$emit('go-home');
    }
  },
  template: `
    <div
      class="qr-card qr-seasonal-pause-card"
      data-testid="seasonal-pause-card"
      style="background-color: var(--color-info-bg); border: 1px solid var(--color-info-border); border-radius: var(--radius-card); padding: var(--spacing-lg) var(--spacing-base); box-shadow: var(--shadow-card); text-align: center; margin-bottom: var(--spacing-lg);"
    >
      <!-- Vacation / Pause Icon -->
      <div style="margin-bottom: var(--spacing-md); display: inline-flex; align-items: center; justify-content: center; width: 56px; height: 56px; border-radius: var(--radius-full); background-color: var(--color-surface-card); border: 1px solid var(--color-info-border); color: var(--color-info-text);">
        <VgIcon name="calendar-off" size="lg" />
      </div>

      <!-- Azul Niebla Badge -->
      <div style="margin-bottom: var(--spacing-md);">
        <span
          class="qr-pause-badge"
          style="display: inline-block; background-color: var(--color-info-text); color: var(--color-surface-card); font-family: var(--font-display); font-size: var(--font-size-caption); font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; padding: 4px 12px; border-radius: var(--radius-badge);"
        >
          PAUSA ESTACIONAL VACACIONAL
        </span>
      </div>

      <!-- Alert Title -->
      <h2
        class="qr-pause-title"
        data-testid="seasonal-pause-title"
        style="font-family: var(--font-display); font-size: var(--font-size-heading-md); font-weight: 700; color: var(--color-info-text); text-transform: uppercase; line-height: 1.3; margin: 0 0 var(--spacing-md) 0;"
      >
        {{ alertTitle }}
      </h2>

      <!-- Explanatory Notice Box -->
      <div
        class="qr-pause-notice-box"
        data-testid="seasonal-pause-message"
        style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-sm); padding: 14px 16px; margin-bottom: var(--spacing-md); text-align: left;"
      >
        <p style="font-family: var(--font-body); font-size: var(--font-size-body-sm); font-weight: 500; color: var(--color-ink); margin: 0; line-height: 1.5;">
          {{ alertMessage }}
        </p>
      </div>

      <!-- Machine Details Chip -->
      <div
        class="qr-machine-chip-card"
        style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-sm); padding: 12px 14px; margin-bottom: var(--spacing-md); text-align: left;"
      >
        <div style="font-family: var(--font-body); font-variant-numeric: tabular-nums; font-size: var(--font-size-body-sm); font-weight: 700; color: var(--color-ink); margin-bottom: 2px;">
          <span data-testid="pause-machine-code" style="white-space: nowrap;">[{{ machine?.code || 'VEND-CODE' }}]</span>
        </div>
        <div data-testid="pause-machine-model" style="font-family: var(--font-body); font-size: var(--font-size-body-sm); font-weight: 600; color: var(--color-ink); margin-bottom: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">{{ machine?.model || '' }}</div>
        <div style="display: flex; align-items: center; gap: 4px; font-family: var(--font-body); font-size: var(--font-size-caption); color: var(--color-ink-secondary);">
          <VgIcon name="map-pin" size="sm" />
          <span>{{ location?.name || 'Sede' }} <span v-if="machine?.floor_wing">({{ machine.floor_wing }})</span></span>
        </div>
      </div>

      <!-- Note for Users -->
      <p style="font-family: var(--font-body); font-size: var(--font-size-caption); color: var(--color-ink-muted); margin: 0 0 var(--spacing-base) 0; line-height: 1.4;">
        No es necesario registrar avisos de avería: la unidad reanudará su servicio automáticamente tras la inspección preventiva reglamentaria previa.
      </p>

      <!-- Exit Button: secondary per K3 so the calm Azul Niebla notice stays informational. -->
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

export default QrSeasonalPauseNotice;
