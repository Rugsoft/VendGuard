/**
 * VendGuard - QrInactiveMachineNotice Component (QrInactiveMachineNotice.js)
 * 
 * Componente informativo público que se despliega ante la lectura ciudadana del código QR
 * de una máquina dispensadora que ha sido dada de baja lógica o retirada temporalmente (RF-04, EARS 2.12).
 * 
 * Características:
 * 1. Tarjeta visual informativa amigable con iconografía clara de fuera de servicio.
 * 2. Visualización de los metadatos de la máquina identificada (código, modelo, ubicación física).
 * 3. Ocultación total y terminante del formulario de reporte de averías.
 * 4. Mensaje oficial de cortesía indicando que no es posible reportar incidencias sobre el dispositivo.
 * 5. Canales de soporte o contacto de sede si están disponibles.
 * 6. Botón de navegación para regresar a la portada o cerrar la vista.
 * 
 * Dogma Vanilla: Vue 3 Options API en módulos ESM nativos sin dependencias npm externas.
 */

import { VgIcon } from './VgIcon.js';

export const QrInactiveMachineNotice = {
  name: 'QrInactiveMachineNotice',
  components: {
    VgIcon
  },
  props: {
    machine: {
      type: Object,
      default: () => ({})
    },
    location: {
      type: [Object, String],
      default: null
    },
    message: {
      type: String,
      default: 'Esta máquina de vending se encuentra temporalmente retirada o fuera de servicio. No es posible registrar nuevas incidencias sobre este dispositivo.'
    },
    supportPhone: {
      type: String,
      default: ''
    }
  },
  emits: ['go-home', 'close'],
  computed: {
    locationName() {
      if (typeof this.location === 'string') return this.location;
      if (this.location && typeof this.location === 'object') {
        return this.location.name || this.location.location_name || '';
      }
      return this.machine?.location_name || '';
    },
    effectivePhone() {
      if (this.supportPhone) return this.supportPhone;
      if (this.location && typeof this.location === 'object' && this.location.contact_phone) {
        return this.location.contact_phone;
      }
      return '';
    },
    displayFloorWing() {
      return this.machine?.floor_wing ? `(${this.machine.floor_wing})` : '';
    }
  },
  methods: {
    handleGoHome() {
      this.$emit('go-home');
    }
  },
  template: `
    <div class="qr-card qr-inactive-notice-card" data-testid="inactive-machine-card" style="width: 100%; min-width: 0; max-width: 520px; margin: 0 auto; text-align: center; border-radius: var(--radius-card); background-color: var(--color-surface-card); padding: var(--spacing-xl) var(--spacing-lg);">
      <!-- Icono e Indicador de Fuera de Servicio -->
      <div class="qr-inactive-icon-wrap" style="width: 64px; height: 64px; margin: 0 auto var(--spacing-md); border-radius: var(--radius-full); background-color: var(--color-warning-bg); color: var(--color-warning-text); display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--color-warning-border);">
        <VgIcon name="pause-circle" size="lg" />
      </div>

      <!-- Título Amigable -->
      <h2 class="qr-card-title" style="font-family: var(--font-display); font-size: var(--font-size-heading-md); font-weight: 700; color: var(--color-ink); letter-spacing: -0.01em; margin: 0 0 var(--spacing-xs);">
        Máquina fuera de servicio
      </h2>
      <p style="font-size: var(--font-size-body-sm); color: var(--color-ink-muted); margin: 0 0 var(--spacing-md);">
        Unidad temporalmente retirada del parque activo
      </p>

      <!-- Ficha Contextual de la Máquina Bloqueada -->
      <div class="qr-inactive-chip" style="display: flex; align-items: flex-start; gap: var(--spacing-sm); text-align: left; background-color: var(--color-surface-1); border: 1px solid var(--color-hairline); border-radius: var(--radius-sm); padding: var(--spacing-sm) var(--spacing-md); margin-bottom: var(--spacing-md);">
        <div style="min-width: 0; flex: 1 1 auto;">
          <div style="display: flex; align-items: center; gap: 8px; min-width: 0;">
            <span data-testid="inactive-machine-code" style="font-family: var(--font-body); font-variant-numeric: tabular-nums; font-weight: 700; color: var(--color-ink); white-space: nowrap;">[{{ machine?.code || 'MÁQUINA' }}]</span>
            <span class="vg-badge vg-badge--warning" style="background-color: var(--color-warning-bg); color: var(--color-warning-text); border: 1px solid var(--color-warning-border); flex-shrink: 0;">Inactiva</span>
          </div>
          <div data-testid="inactive-machine-model" style="font-size: var(--font-size-body-sm); color: var(--color-ink-secondary); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">{{ machine?.model || '' }}</div>
          <div v-if="locationName" style="display: flex; align-items: center; gap: 4px; font-size: var(--font-size-caption); color: var(--color-ink-muted); margin-top: 4px;">
            <VgIcon name="map-pin" size="sm" />
            <span>{{ locationName }} {{ displayFloorWing }}</span>
          </div>
        </div>
      </div>

      <!-- Mensaje Oficial de Explicación y Bloqueo de Reporte -->
      <div class="qr-inactive-notice-box" data-testid="inactive-notice-message" style="background-color: var(--color-warning-bg); border: 1px solid var(--color-warning-border); border-radius: var(--radius-sm); padding: var(--spacing-md); margin-bottom: var(--spacing-md); text-align: left; font-size: var(--font-size-body-sm); line-height: 1.5; color: var(--color-warning-text);">
        <div style="display: flex; align-items: flex-start; gap: var(--spacing-sm);">
          <VgIcon name="info" size="sm" />
          <div>
            <strong>Aviso de servicio:</strong>
            <p style="margin: 4px 0 0;">
              {{ message }}
            </p>
          </div>
        </div>
      </div>

      <!-- Banner de Bloqueo de Reportes -->
      <div class="qr-inactive-blocked-banner" style="display: flex; align-items: center; justify-content: center; gap: var(--spacing-xs); padding: var(--spacing-sm) var(--spacing-md); margin-bottom: var(--spacing-lg); background-color: var(--color-surface-1); border: 1px solid var(--color-hairline); border-radius: var(--radius-sm); color: var(--color-ink-muted); font-size: var(--font-size-caption);">
        <VgIcon name="lock" size="sm" />
        <span>El formulario de averías está deshabilitado para esta máquina.</span>
      </div>

      <!-- Canales de Asistencia -->
      <div v-if="effectivePhone" class="qr-support-box" style="margin-bottom: var(--spacing-md); font-size: var(--font-size-body-sm); color: var(--color-ink-muted);">
        <span>Para incidencias de sede o consultas generales:</span>
        <div style="margin-top: var(--spacing-sm);">
          <a :href="'tel:' + effectivePhone" class="vg-btn vg-btn-lg vg-btn-primary w-100">
            <VgIcon name="phone" size="sm" /> Llamar a asistencia ({{ effectivePhone }})
          </a>
        </div>
      </div>

      <!-- Acción Principal: Portada -->
      <div style="margin-top: var(--spacing-lg);">
        <button
          type="button"
          class="vg-btn vg-btn-lg vg-btn-secondary w-100"
          @click="handleGoHome"
          data-testid="btn-inactive-home"
        >
          Ir a la portada de VendGuard
        </button>
      </div>
    </div>
  `
};

export default QrInactiveMachineNotice;
