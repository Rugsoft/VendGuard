/**
 * VendGuard - PublicRefundTrackingView
 *
 * Anonymous consumer tracking page for refund cases (RF-REF-02, RF-REF-07).
 * The URL token is the only credential; the API DTO deliberately contains no
 * claimant identity or payment instrument, so this view never displays either.
 */

import { api } from '../api.js';
import { VgIcon } from '../components/VgIcon.js';
import { isValidBizumPhone } from '../components/QrRefundRequestBlock.js';

const STATUS_BADGE_VARIANTS = {
  PENDING_INSPECTION: 'info',
  DEPOSITED_AT_RECEPTION: 'success',
  VERIFIED_PENDING_PAYMENT: 'info',
  REQUIRES_COORDINATOR_APPROVAL: 'lavender',
  PENDING_CONTACT: 'warning',
  PAID_DIGITAL: 'success',
  REFUNDED_IN_HAND: 'success',
  REJECTED: 'error'
};

const STATUS_BADGE_LABELS = {
  info: 'En seguimiento',
  success: 'Completado',
  warning: 'Requiere tu acción',
  lavender: 'En revisión',
  error: 'Desestimada'
};

const STATUS_BADGE_STYLES = {
  info: {
    backgroundColor: 'var(--color-info-bg)',
    borderColor: 'var(--color-info-border)',
    color: 'var(--color-info-text)'
  },
  success: {
    backgroundColor: 'var(--color-success-bg)',
    borderColor: 'var(--color-success-border)',
    color: 'var(--color-success-text)'
  },
  warning: {
    backgroundColor: 'var(--color-warning-bg)',
    borderColor: 'var(--color-warning-border)',
    color: 'var(--color-warning-text)'
  },
  lavender: {
    backgroundColor: 'var(--color-pastel-lavender-bg)',
    borderColor: 'var(--color-pastel-lavender-border)',
    color: 'var(--color-pastel-lavender-text)'
  },
  error: {
    backgroundColor: 'var(--color-error-bg)',
    borderColor: 'var(--color-error-border)',
    color: 'var(--color-error-text)'
  }
};

/**
 * Validates an IBAN using ISO 13616 / ISO 7064 MOD 97-10 without dependencies.
 * @param {string} iban
 * @returns {boolean}
 */
export function isValidTrackingIban(iban) {
  const normalized = String(iban ?? '').toUpperCase().replace(/[\s-]/g, '');
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(normalized)) return false;
  if (normalized.startsWith('ES') && normalized.length !== 24) return false;

  const rearranged = normalized.slice(4) + normalized.slice(0, 4);
  let remainder = 0;
  for (const character of rearranged) {
    const digits = /[A-Z]/.test(character)
      ? String(character.charCodeAt(0) - 55)
      : character;
    for (const digit of digits) {
      remainder = (remainder * 10 + Number(digit)) % 97;
    }
  }
  return remainder === 1;
}

export const PublicRefundTrackingView = {
  name: 'PublicRefundTrackingView',
  components: {
    VgIcon
  },
  props: {
    token: {
      type: String,
      default: ''
    }
  },
  data() {
    return {
      trackingToken: this.token || '',
      refund: null,
      loading: false,
      isSubmitting: false,
      errorMessage: '',
      errorIsFinal: false,
      successMessage: '',
      reloadErrorMessage: '',
      rectificationSubmitted: false,
      bizumPhone: '',
      iban: '',
      pinCopied: false,
      pinCopyFeedback: '',
      pinCopyError: false,
      pinCopyTimer: null
    };
  },
  computed: {
    timelineSteps() {
      const status = this.refund?.status;
      if (status === 'REJECTED') {
        return [
          { id: 'registered', label: 'Solicitud registrada', state: 'complete' },
          { id: 'inspection', label: 'Inspección técnica', state: 'complete' },
          { id: 'processing', label: 'Tramitación no aplicable', state: 'skipped' },
          { id: 'finished', label: 'Solicitud desestimada', state: 'rejected' }
        ];
      }
      const terminal = ['PAID_DIGITAL', 'REFUNDED_IN_HAND'].includes(status);
      const processingStarted = Boolean(status && status !== 'PENDING_INSPECTION');
      const processingComplete = terminal;
      return [
        { id: 'registered', label: 'Solicitud registrada', state: 'complete' },
        { id: 'inspection', label: 'Inspección técnica', state: status === 'PENDING_INSPECTION' ? 'current' : 'complete' },
        { id: 'processing', label: status === 'DEPOSITED_AT_RECEPTION' ? 'Efectivo disponible en conserjería' : (status === 'REQUIRES_COORDINATOR_APPROVAL' ? 'Revisión de Coordinación' : 'Tramitación de la devolución'), state: processingComplete ? 'complete' : (processingStarted ? 'current' : 'pending') },
        { id: 'finished', label: 'Resolución del expediente', state: terminal ? 'complete' : 'pending' }
      ];
    },
    showPickupPin() {
      return this.refund?.status === 'DEPOSITED_AT_RECEPTION'
        && /^[0-9]{4}$/.test(String(this.refund?.pickup_pin || ''));
    },
    canRectify() {
      return this.refund?.status === 'PENDING_CONTACT'
        && this.refund?.can_rectify_data === true
        && !this.rectificationSubmitted;
    },
    rectificationMethod() {
      return this.refund?.compensation_method === 'BIZUM' ? 'BIZUM' : 'TRANSFERENCIA_BANCARIA';
    },
    isRectificationValid() {
      return this.rectificationMethod === 'BIZUM'
        ? isValidBizumPhone(this.bizumPhone)
        : isValidTrackingIban(this.iban);
    },
    formattedAmount() {
      const amount = Number(this.refund?.claimed_amount);
      return Number.isFinite(amount)
        ? new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(amount)
        : '—';
    },
    statusBadgeVariant() {
      return STATUS_BADGE_VARIANTS[this.refund?.status] || 'info';
    },
    statusBadgeLabel() {
      return STATUS_BADGE_LABELS[this.statusBadgeVariant] || STATUS_BADGE_LABELS.info;
    },
    statusBadgeStyle() {
      return STATUS_BADGE_STYLES[this.statusBadgeVariant] || STATUS_BADGE_STYLES.info;
    }
  },
  watch: {
    token(next) {
      this.trackingToken = next || '';
      this.rectificationSubmitted = false;
      this.reloadErrorMessage = '';
      this.successMessage = '';
      this.errorMessage = '';
      this.errorIsFinal = false;
      this.bizumPhone = '';
      this.iban = '';
      return this.loadTracking();
    }
  },
  mounted() {
    this.loadTracking();
  },
  beforeUnmount() {
    if (this.pinCopyTimer) {
      clearTimeout(this.pinCopyTimer);
      this.pinCopyTimer = null;
    }
  },
  methods: {
    async loadTracking() {
      this.errorMessage = '';
      this.reloadErrorMessage = '';
      this.errorIsFinal = false;
      if (!this.trackingToken.trim()) {
        this.refund = null;
        this.errorIsFinal = true;
        this.errorMessage = 'El enlace de seguimiento no contiene un localizador válido.';
        return;
      }

      const isInitialLoad = !this.refund;
      if (isInitialLoad) this.loading = true;
      try {
        const result = await api.publicRefunds.track(this.trackingToken.trim());
        this.refund = result?.data !== undefined ? result.data : result;
      } catch (error) {
        const message = error.message || 'No ha sido posible consultar la devolución. Comprueba el enlace e inténtalo de nuevo.';
        if (this.refund) {
          this.reloadErrorMessage = message;
        } else {
          this.refund = null;
          // 4xx (enlace inexistente o token inválido) es definitivo; red y 5xx son transitorios.
          const status = Number(error?.status || 0);
          this.errorIsFinal = status >= 400 && status < 500 && status !== 408 && status !== 429;
          this.errorMessage = message;
        }
      } finally {
        this.loading = false;
      }
    },
    async submitRectification() {
      if (!this.canRectify || !this.isRectificationValid || this.isSubmitting) return;

      this.isSubmitting = true;
      this.errorMessage = '';
      this.reloadErrorMessage = '';
      this.successMessage = '';
      const payload = this.rectificationMethod === 'BIZUM'
        ? { bizum_phone: this.bizumPhone.trim() }
        : { iban: this.iban.trim().toUpperCase().replace(/[\s-]/g, '') };

      try {
        await api.publicRefunds.rectify(this.trackingToken.trim(), payload);
        this.rectificationSubmitted = true;
        this.successMessage = 'Hemos actualizado tus datos. Coordinación continuará tramitando tu devolución.';
        this.bizumPhone = '';
        this.iban = '';
        await this.loadTracking();
      } catch (error) {
        this.errorMessage = error.message || 'No se han podido actualizar los datos. Revísalos e inténtalo de nuevo.';
      } finally {
        this.isSubmitting = false;
      }
    },
    /**
     * Copies the pickup PIN with graceful native fallback and inline feedback (Q5, QA-17).
     */
    async copyPickupPin() {
      const pin = String(this.refund?.pickup_pin || '');
      if (!pin) return;

      if (this.pinCopyTimer) {
        clearTimeout(this.pinCopyTimer);
        this.pinCopyTimer = null;
      }

      let copied = false;
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(pin);
          copied = true;
        }
      } catch (err) {
        copied = false;
      }

      if (!copied && typeof document !== 'undefined' && document.body && typeof document.execCommand === 'function') {
        try {
          const textarea = document.createElement('textarea');
          textarea.value = pin;
          textarea.setAttribute('readonly', '');
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          document.body.appendChild(textarea);
          textarea.focus();
          if (typeof textarea.select === 'function') textarea.select();
          if (typeof textarea.setSelectionRange === 'function') textarea.setSelectionRange(0, pin.length);
          copied = document.execCommand('copy') === true;
          document.body.removeChild(textarea);
        } catch (err) {
          copied = false;
        }
      }

      if (copied) {
        this.pinCopied = true;
        this.pinCopyError = false;
        this.pinCopyFeedback = 'Copiado';
        this.pinCopyTimer = setTimeout(() => {
          this.pinCopied = false;
          this.pinCopyFeedback = '';
          this.pinCopyTimer = null;
        }, 2000);
      } else {
        this.pinCopied = false;
        this.pinCopyError = true;
        this.pinCopyFeedback = 'No se pudo copiar; anota el PIN mostrado arriba';
      }
    },
    formatDate(value) {
      if (!value) return '—';
      const date = new Date(value);
      return Number.isNaN(date.getTime())
        ? String(value)
        : new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
    }
  },
  template: `
    <div class="vg-public-shell refund-tracking-view" data-testid="public-refund-tracking-view">
      <header class="vg-public-header">
        <div class="vg-public-header__inner">
          <VgIcon name="shield-check" size="md" />
          <span style="font-family: var(--font-display); font-weight: 700; color: var(--color-primary-dark);">VendGuard</span>
          <span class="vg-badge" style="margin-left: auto; background-color: var(--color-primary-subtle); color: var(--color-primary-dark);">Seguimiento</span>
        </div>
      </header>

      <main class="vg-public-main">
        <div v-if="loading && !refund" data-testid="tracking-loading" aria-busy="true" style="display: flex; flex-direction: column; gap: 16px;">
          <div class="vg-public-skeleton" aria-hidden="true">
            <div class="vg-public-skeleton-line" style="width: 45%; height: 16px;"></div>
            <div class="vg-public-skeleton-line" style="width: 70%;"></div>
            <div class="vg-public-skeleton-line" style="width: 55%;"></div>
          </div>
          <div class="vg-public-skeleton" aria-hidden="true">
            <div class="vg-public-skeleton-line" style="width: 50%; height: 16px;"></div>
            <div class="vg-public-skeleton-line" style="width: 90%;"></div>
            <div class="vg-public-skeleton-line" style="width: 85%;"></div>
            <div class="vg-public-skeleton-line" style="width: 80%;"></div>
            <div class="vg-public-skeleton-line" style="width: 75%;"></div>
          </div>
          <p style="margin: 0; display: flex; align-items: center; gap: 8px; font-size: var(--font-size-caption); color: var(--color-ink-muted);">
            <span class="vg-public-spinner" aria-hidden="true"></span>
            <span>Consultando tu expediente...</span>
          </p>
        </div>

        <section v-else-if="errorMessage && !refund" class="vg-public-card" role="alert" data-testid="tracking-error-card" style="border-color: var(--color-error-border); background-color: var(--color-error-bg);">
          <div class="vg-public-icon-badge vg-public-icon-badge--error" style="margin-bottom: 12px;">
            <VgIcon name="alert-triangle" size="md" />
          </div>
          <h1 style="margin: 0 0 6px; font-family: var(--font-display); font-size: 22px; color: var(--color-ink);">No se ha podido cargar el seguimiento</h1>
          <p style="margin: 0 0 16px; color: var(--color-error-text);">{{ errorMessage }}</p>
          <a
            v-if="errorIsFinal"
            href="/"
            class="vg-btn vg-btn-lg vg-btn-primary w-100"
            data-testid="tracking-error-home"
            style="min-height: 44px;"
          >Ir a la portada de VendGuard</a>
          <template v-else>
            <button type="button" class="vg-btn vg-btn-lg vg-btn-primary w-100" data-testid="tracking-error-retry" @click="loadTracking" style="min-height: 44px;">Volver a intentar</button>
            <a
              href="/"
              class="vg-btn vg-btn-lg vg-btn-secondary w-100"
              data-testid="tracking-error-home"
              style="min-height: 44px; margin-top: 8px;"
            >Ir a la portada de VendGuard</a>
          </template>
        </section>

        <template v-else-if="refund">
          <!-- Ranura «Acción Primero»: PIN de recogida -->
          <section v-if="showPickupPin" class="vg-public-card" data-testid="pickup-pin-card" style="border-color: var(--color-success-border); background-color: var(--color-success-bg);">
            <h1 style="margin: 0 0 6px; font-family: var(--font-display); font-size: 20px; color: var(--color-ink);">Tu dinero está en conserjería</h1>
            <p style="margin: 0 0 12px; color: var(--color-ink); line-height: 1.5;">Presenta este PIN de cuatro cifras para recogerlo en el centro indicado.</p>
            <strong class="vg-public-pin-display" data-testid="tracking-pickup-pin" aria-label="PIN de recogida" style="display: block; margin-bottom: 12px; font-variant-numeric: tabular-nums;">{{ refund.pickup_pin }}</strong>
            <div style="display: flex; flex-direction: column; gap: 10px;">
              <button type="button" class="vg-btn vg-btn-lg vg-btn-primary w-100" data-testid="copy-pickup-pin" @click="copyPickupPin" style="min-height: 44px;">
                <VgIcon :name="pinCopied ? 'check' : 'clipboard'" size="sm" />
                <span>Copiar PIN</span>
              </button>
              <p v-if="pinCopyFeedback" role="status" aria-live="polite" :style="{ margin: '0', fontSize: 'var(--font-size-caption)', color: pinCopyError ? 'var(--color-error-text)' : 'var(--color-success-text)' }">{{ pinCopyFeedback }}</p>
              <span style="font-size: var(--font-size-caption); color: var(--color-ink-muted); font-variant-numeric: tabular-nums;">Importe disponible: {{ formattedAmount }}</span>
            </div>
          </section>

          <!-- Ranura «Acción Primero»: rectificación de datos de pago -->
          <section v-if="canRectify" class="vg-public-card" aria-labelledby="rectification-title" data-testid="rectification-card" style="border-color: var(--color-warning-text); background-color: var(--color-warning-bg);">
            <h1 id="rectification-title" style="margin: 0 0 6px; font-family: var(--font-display); font-size: 20px; color: var(--color-ink);">Corrige tus datos de pago</h1>
            <p style="margin: 0 0 14px; color: var(--color-ink); line-height: 1.5;">El dato corregido se enviará de forma segura a Coordinación. No mostraremos tus datos bancarios en el seguimiento.</p>
            <form @submit.prevent="submitRectification">
              <div v-if="rectificationMethod === 'BIZUM'" style="margin-bottom: 14px;">
                <label for="tracking-bizum-phone" class="vg-label" style="display: block; margin-bottom: 6px;">Nuevo móvil de Bizum</label>
                <input id="tracking-bizum-phone" class="vg-input" v-model="bizumPhone" type="tel" inputmode="numeric" autocomplete="tel" maxlength="15" placeholder="600 000 000" required aria-describedby="tracking-bizum-help tracking-bizum-error" :aria-invalid="Boolean(bizumPhone && !isRectificationValid)" />
                <small id="tracking-bizum-help" style="display: block; margin-top: 5px; color: var(--color-ink-muted);">Móvil español de 9 dígitos.</small>
                <small v-if="bizumPhone && !isRectificationValid" id="tracking-bizum-error" role="alert" class="vg-field-error" style="display: block; margin-top: 5px;">Introduce un móvil español de 9 dígitos.</small>
              </div>
              <div v-else style="margin-bottom: 14px;">
                <label for="tracking-iban" class="vg-label" style="display: block; margin-bottom: 6px;">Nuevo IBAN español</label>
                <input id="tracking-iban" class="vg-input" v-model="iban" type="text" autocomplete="off" autocapitalize="characters" maxlength="29" placeholder="ES00 0000 0000 0000 0000 0000" required aria-describedby="tracking-iban-help tracking-iban-error" :aria-invalid="Boolean(iban && !isRectificationValid)" />
                <small id="tracking-iban-help" style="display: block; margin-top: 5px; color: var(--color-ink-muted);">24 caracteres con dígito de control.</small>
                <small v-if="iban && !isRectificationValid" id="tracking-iban-error" role="alert" class="vg-field-error" style="display: block; margin-top: 5px;">Comprueba los 24 caracteres y el dígito de control del IBAN.</small>
              </div>
              <button type="submit" class="vg-btn vg-btn-lg vg-btn-primary w-100" :disabled="!isRectificationValid || isSubmitting" style="min-height: 44px;">{{ isSubmitting ? 'Guardando...' : 'Actualizar datos' }}</button>
            </form>
          </section>

          <!-- Tarjeta de resumen -->
          <section class="vg-public-card" data-testid="tracking-summary-card">
            <div style="display: flex; flex-direction: column; align-items: flex-start; gap: 6px;">
              <span class="vg-badge" data-testid="tracking-status-badge" :style="statusBadgeStyle">{{ statusBadgeLabel }}</span>
              <h1 v-if="!showPickupPin && !canRectify" style="margin: 0; font-family: var(--font-display); font-size: 22px; color: var(--color-ink);">{{ refund.status_label }}</h1>
              <h2 v-else style="margin: 0; font-family: var(--font-display); font-size: 22px; color: var(--color-ink);">{{ refund.status_label }}</h2>
              <strong style="font-size: 24px; color: var(--color-primary); white-space: nowrap; font-variant-numeric: tabular-nums;">{{ formattedAmount }}</strong>
            </div>
            <p style="margin: 12px 0 0; line-height: 1.5;">{{ refund.status_description }}</p>
            <div style="display: flex; flex-wrap: wrap; gap: 8px 18px; margin-top: 14px; font-size: 13px; color: var(--color-ink-muted);">
              <span v-if="refund.machine_code" style="display: inline-flex; align-items: center; gap: 5px;"><VgIcon name="package" size="sm" /><span>Máquina: <strong style="color: var(--color-ink); font-variant-numeric: tabular-nums;">{{ refund.machine_code }}</strong></span></span>
              <span v-if="refund.location_name" style="display: inline-flex; align-items: center; gap: 5px;"><VgIcon name="map-pin" size="sm" /><span>Centro: <strong style="color: var(--color-ink);">{{ refund.location_name }}</strong></span></span>
              <span v-if="refund.product_attempted" style="display: inline-flex; align-items: center; gap: 5px;"><VgIcon name="shopping-bag" size="sm" /><span>Producto: <strong style="color: var(--color-ink);">{{ refund.product_attempted }}</strong></span></span>
            </div>
            <div style="margin-top: 14px; font-size: var(--font-size-caption); color: var(--color-ink-muted);">Solicitud: {{ formatDate(refund.created_at) }} · Última actualización: {{ formatDate(refund.updated_at) }}</div>
          </section>

          <!-- Línea temporal vertical -->
          <section class="vg-public-card" aria-labelledby="refund-timeline-title">
            <h2 id="refund-timeline-title" style="margin: 0 0 16px; font-family: var(--font-display); font-size: 18px; color: var(--color-ink);">Evolución de tu solicitud</h2>
            <ol class="tracking-timeline vg-public-timeline">
              <li v-for="(step, index) in timelineSteps" :key="step.id" class="vg-public-timeline__step" :data-state="step.state">
                <span class="vg-public-timeline__node" :class="'vg-public-timeline__node--' + step.state" aria-hidden="true">
                  <VgIcon v-if="step.state === 'complete'" name="check" size="sm" />
                  <VgIcon v-else-if="step.state === 'rejected'" name="x-circle" size="sm" />
                  <template v-else>{{ index + 1 }}</template>
                </span>
                <span :style="{ paddingTop: '4px', color: step.state === 'pending' || step.state === 'skipped' ? 'var(--color-ink-muted)' : (step.state === 'rejected' ? 'var(--color-error-text)' : 'var(--color-ink)'), fontWeight: step.state === 'current' ? '700' : '500' }">
                  {{ step.label }}
                  <small v-if="step.state === 'current'" style="display: block; color: var(--color-primary); font-weight: 600; margin-top: 3px;">En curso</small>
                </span>
              </li>
            </ol>
          </section>

          <div v-if="reloadErrorMessage" role="alert" data-testid="tracking-reload-error" style="padding: 12px 14px; border: 1px solid var(--color-warning-text); border-radius: var(--radius-interactive); background-color: var(--color-warning-bg); color: var(--color-warning-text); display: flex; flex-direction: column; gap: 10px;">
            <p style="margin: 0;">{{ reloadErrorMessage }}</p>
            <button type="button" class="vg-btn vg-btn-secondary" data-testid="retry-update-button" @click="loadTracking" style="min-height: 44px;">Reintentar actualización</button>
          </div>
          <p v-if="successMessage" role="status" aria-live="polite" style="margin: 0; padding: 12px 14px; border: 1px solid var(--color-success-border); border-radius: var(--radius-interactive); background-color: var(--color-success-bg); color: var(--color-success-text);">{{ successMessage }}</p>
          <p v-if="errorMessage" role="alert" style="margin: 0; padding: 12px 14px; border: 1px solid var(--color-error-border); border-radius: var(--radius-interactive); background-color: var(--color-error-bg); color: var(--color-error-text);">{{ errorMessage }}</p>
          <p style="margin: 0; display: flex; align-items: flex-start; gap: 6px; font-size: var(--font-size-caption); color: var(--color-ink-muted);">
            <VgIcon name="lock" size="sm" />
            <span>Tu enlace es personal. No compartas este localizador con otras personas.</span>
          </p>
        </template>
      </main>

      <footer class="vg-public-footer">
        <p style="margin: 0;">VendGuard © 2026 · Seguimiento de devoluciones</p>
      </footer>
    </div>
  `
};

export default PublicRefundTrackingView;
