/**
 * VendGuard - QrRefundRequestBlock
 *
 * Optional consumer refund capture for the public QR incident form (RF-REF-01/02).
 * Native Vue Options API and browser ESM only; validation runs locally as fields change.
 */

import { VgIcon } from './VgIcon.js';

/**
 * Validates a Spanish Bizum mobile number, allowing common visual separators.
 * @param {string} phone
 * @returns {boolean}
 */
export function isValidBizumPhone(phone) {
  const normalized = String(phone ?? '').trim().replace(/[\s.()\-]/g, '');
  return /^[0-9]{9}$/.test(normalized);
}

/**
 * Validates Spanish IBAN structure and ISO 7064 MOD 97-10 checksum natively.
 * @param {string} iban
 * @returns {boolean}
 */
export function isValidSpanishIban(iban) {
  const normalized = String(iban ?? '').toUpperCase().replace(/[\s-]/g, '');
  if (!/^ES[0-9]{22}$/.test(normalized)) return false;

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

/**
 * Checks the data required to create a QR refund claim.
 * @param {Record<string, string|number>} claim
 * @param {boolean} hasPhysicalReception
 * @returns {boolean}
 */
export function isValidRefundClaim(claim, hasPhysicalReception = true) {
  const rawAmount = String(claim?.claimed_amount ?? '').trim();
  const amount = Number(rawAmount);
  if (!/^\d+(?:\.\d{1,2})?$/.test(rawAmount) || !Number.isFinite(amount) || amount <= 0 || amount > 50) return false;
  if (!String(claim?.contact_name ?? '').trim() || !String(claim?.contact_phone ?? '').trim()) return false;

  switch (claim?.compensation_method) {
    case 'EN_MANO_SEDE':
      return hasPhysicalReception;
    case 'BIZUM':
      return isValidBizumPhone(claim?.bizum_phone);
    case 'TRANSFERENCIA_BANCARIA':
      return isValidSpanishIban(claim?.iban);
    default:
      return false;
  }
}

export const QrRefundRequestBlock = {
  name: 'QrRefundRequestBlock',
  components: {
    VgIcon
  },
  props: {
    hasPhysicalReception: {
      type: Boolean,
      default: true
    },
    disabled: {
      type: Boolean,
      default: false
    },
    modelValue: {
      type: Object,
      default: () => ({ refund_requested: false })
    }
  },
  emits: ['update:modelValue', 'validity-change'],
  data() {
    return {
      isExpanded: false,
      claimedAmount: '',
      contactName: '',
      contactPhone: '',
      compensationMethod: this.hasPhysicalReception ? 'EN_MANO_SEDE' : 'BIZUM',
      bizumPhone: '',
      iban: '',
      productAttempted: ''
    };
  },
  computed: {
    claim() {
      return {
        claimed_amount: this.claimedAmount === '' ? '' : Number(this.claimedAmount),
        contact_name: this.contactName,
        contact_phone: this.contactPhone,
        compensation_method: this.compensationMethod,
        bizum_phone: this.bizumPhone,
        iban: this.iban,
        product_attempted: this.productAttempted
      };
    },
    claimValid() {
      return !this.isExpanded || isValidRefundClaim(this.claim, this.hasPhysicalReception);
    },
    amountOverApprovalThreshold() {
      return Number(this.claimedAmount) > 10;
    },
    bizumValid() {
      return this.compensationMethod !== 'BIZUM' || isValidBizumPhone(this.bizumPhone);
    },
    ibanValid() {
      return this.compensationMethod !== 'TRANSFERENCIA_BANCARIA' || isValidSpanishIban(this.iban);
    }
  },
  watch: {
    hasPhysicalReception(available) {
      if (!available && this.compensationMethod === 'EN_MANO_SEDE') {
        this.compensationMethod = 'BIZUM';
      }
      this.publishClaim();
    }
  },
  methods: {
    toggleClaim(event) {
      this.isExpanded = Boolean(event?.target?.checked);
      this.publishClaim();
    },
    publishClaim() {
      this.$emit('update:modelValue', this.isExpanded
        ? { refund_requested: true, ...this.claim }
        : { refund_requested: false });
      this.$emit('validity-change', this.claimValid);
    }
  },
  template: `
    <section class="vg-public-refund-block" data-testid="qr-refund-request">
      <label
        class="qr-refund-toggle-row"
        for="refund-request-toggle"
        style="display: flex; align-items: center; gap: 10px; min-height: 44px; cursor: pointer; user-select: none; touch-action: manipulation;"
      >
        <input
          id="refund-request-toggle"
          class="qr-refund-toggle"
          type="checkbox"
          :checked="isExpanded"
          :disabled="disabled"
          @change="toggleClaim"
          data-testid="refund-request-toggle"
          style="margin: 0; width: 18px; height: 18px; flex-shrink: 0; cursor: pointer; accent-color: var(--color-primary);"
        />
        <span style="font-size: 14px; font-weight: 600; color: var(--color-ink); line-height: 1.4;">¿La máquina te ha tragado dinero o cobrado sin entregar producto?</span>
      </label>

      <div v-if="isExpanded" data-testid="refund-request-fields" style="display: flex; flex-direction: column; gap: 12px;">
        <p style="margin: 0; display: flex; align-items: flex-start; gap: 8px; font-size: var(--font-size-caption); color: var(--color-ink-secondary);">
          <VgIcon name="info" size="sm" />
          <span>Completa estos datos para registrar tu solicitud de devolución junto con el aviso.</span>
        </p>

        <div style="display: grid; gap: 12px;">
          <div>
            <label class="vg-label" for="refund-claimant-name">Nombre del beneficiario <span aria-hidden="true">*</span></label>
            <input id="refund-claimant-name" v-model="contactName" type="text" class="vg-input" maxlength="100" required :disabled="disabled" @input="publishClaim" autocomplete="name" />
          </div>
          <div>
            <label class="vg-label" for="refund-claimant-contact">Teléfono o correo de contacto <span aria-hidden="true">*</span></label>
            <input id="refund-claimant-contact" v-model="contactPhone" type="text" class="vg-input" maxlength="100" required :disabled="disabled" @input="publishClaim" autocomplete="email" />
          </div>
        </div>

        <div style="display: grid; gap: 12px;">
          <div>
            <label class="vg-label" for="refund-claimed-amount">Importe retenido (€) <span aria-hidden="true">*</span></label>
            <input
              id="refund-claimed-amount"
              v-model="claimedAmount"
              type="number"
              min="0.01"
              max="50"
              step="0.01"
              class="vg-input"
              placeholder="0,00"
              required
              :disabled="disabled"
              :aria-invalid="claimedAmount !== '' && (Number(claimedAmount) <= 0 || Number(claimedAmount) > 50)"
              aria-describedby="refund-claimed-amount-hint refund-claimed-amount-error"
              @input="publishClaim"
              data-testid="refund-claimed-amount"
            />
            <span id="refund-claimed-amount-hint" style="display: block; margin-top: 4px; font-size: var(--font-size-caption); color: var(--color-ink-muted);">
              <template v-if="amountOverApprovalThreshold">Los importes superiores a 10,00 € requieren revisión de Coordinación.</template>
              <template v-else>Importe entre 0,01 € y 50,00 €.</template>
            </span>
            <span v-if="claimedAmount !== '' && (Number(claimedAmount) <= 0 || Number(claimedAmount) > 50)" id="refund-claimed-amount-error" class="vg-field-error" role="alert">El importe debe ser mayor que 0,00 € y no superar 50,00 €.</span>
          </div>

          <fieldset
            role="radiogroup"
            id="refund-compensation-method"
            data-testid="refund-compensation-method"
            aria-describedby="refund-compensation-method-hint"
            class="vg-public-method-group"
          >
            <legend class="vg-label">Cómo quieres recibirlo <span aria-hidden="true">*</span></legend>
            <label v-if="hasPhysicalReception" class="vg-public-method-option">
              <input
                type="radio"
                name="refund-compensation-method"
                v-model="compensationMethod"
                value="EN_MANO_SEDE"
                @change="publishClaim"
                class="sr-only"
                :disabled="disabled"
              />
              <span>Recoger en conserjería</span>
            </label>
            <label class="vg-public-method-option">
              <input
                type="radio"
                name="refund-compensation-method"
                v-model="compensationMethod"
                value="BIZUM"
                @change="publishClaim"
                class="sr-only"
                :disabled="disabled"
              />
              <span>Bizum</span>
            </label>
            <label class="vg-public-method-option">
              <input
                type="radio"
                name="refund-compensation-method"
                v-model="compensationMethod"
                value="TRANSFERENCIA_BANCARIA"
                @change="publishClaim"
                class="sr-only"
                :disabled="disabled"
              />
              <span>Transferencia bancaria</span>
            </label>
            <span id="refund-compensation-method-hint" style="font-size: var(--font-size-caption); color: var(--color-ink-muted);">Elige cómo prefieres recibir el importe retenido.</span>
          </fieldset>
        </div>

        <div v-if="compensationMethod === 'BIZUM'">
          <label class="vg-label" for="refund-bizum-phone">Móvil de Bizum <span aria-hidden="true">*</span></label>
          <input
            id="refund-bizum-phone"
            v-model="bizumPhone"
            type="tel"
            inputmode="numeric"
            autocomplete="tel"
            class="vg-input"
            placeholder="600 000 000"
            maxlength="15"
            required
            :disabled="disabled"
            :aria-invalid="bizumPhone !== '' && !bizumValid"
            aria-describedby="refund-bizum-phone-hint refund-bizum-phone-error"
            @input="publishClaim"
            data-testid="refund-bizum-phone"
          />
          <span id="refund-bizum-phone-hint" style="display: block; margin-top: 4px; font-size: var(--font-size-caption); color: var(--color-ink-muted);">El número debe tener 9 dígitos.</span>
          <span v-if="bizumPhone !== '' && !bizumValid" id="refund-bizum-phone-error" class="vg-field-error" role="alert">Introduce un móvil español de 9 dígitos para Bizum.</span>
        </div>

        <div v-if="compensationMethod === 'TRANSFERENCIA_BANCARIA'">
          <label class="vg-label" for="refund-iban">IBAN español <span aria-hidden="true">*</span></label>
          <input
            id="refund-iban"
            v-model="iban"
            type="text"
            autocomplete="off"
            autocapitalize="characters"
            class="vg-input"
            placeholder="ES00 0000 0000 0000 0000 0000"
            maxlength="29"
            required
            :disabled="disabled"
            :aria-invalid="iban !== '' && !ibanValid"
            aria-describedby="refund-iban-hint refund-iban-error"
            @input="publishClaim"
            data-testid="refund-iban"
          />
          <span id="refund-iban-hint" style="display: block; margin-top: 4px; font-size: var(--font-size-caption); color: var(--color-ink-muted);">El IBAN se validará mientras lo escribes.</span>
          <span v-if="iban !== '' && !ibanValid" id="refund-iban-error" class="vg-field-error" role="alert">El IBAN español no es válido. Comprueba sus 24 caracteres y el dígito de control.</span>
        </div>

        <div>
          <label class="vg-label" for="refund-product-attempted">Producto que intentabas comprar <span style="font-weight: 400; color: var(--color-ink-muted);">(opcional)</span></label>
          <input id="refund-product-attempted" v-model="productAttempted" type="text" maxlength="100" class="vg-input" :disabled="disabled" @input="publishClaim" />
        </div>
      </div>
    </section>
  `
};

export default QrRefundRequestBlock;
