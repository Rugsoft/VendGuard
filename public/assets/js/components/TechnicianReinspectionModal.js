/**
 * VendGuard - TechnicianReinspectionModal (TechnicianReinspectionModal.js)
 *
 * Modal táctil móvil Vue 3 ESM para la Reinspección y Verificación de Levantamiento de Cuarentena (RF-PREV-04, RF-PREV-08).
 *
 * Características:
 * 1. Hoja móvil accesible (ModalDialog mobile-sheet, 92dvh, pie pegado) con protección de borrador sucio.
 * 2. Comprobación térmica estricta [-5.0 °C, +25.0 °C] exigiendo <= 4.0 °C en perecederos para levantar cuarentena (Art. II).
 * 3. Alerta en tiempo real si la lectura térmica sigue fuera de rango (> 4.0 °C), bloqueando el levantamiento de cuarentena.
 * 4. Verificación de reparación correctiva y notas justificativas obligatorias.
 * 5. Invocación de POST /api/technician/preventive/orders/{id}/reinspect y emisión oficial de nuevo certificado.
 *
 * Dogma Vanilla: Cero dependencias externas (Vue 3 ESM puro).
 * Dualismo Lingüístico: Código en inglés, interfaz y mensajes en español.
 */

import { api } from '../api.js';
import { ModalDialog } from './ModalDialog.js';
import { VgIcon } from './VgIcon.js';

export const TechnicianReinspectionModal = {
  name: 'TechnicianReinspectionModal',
  components: {
    ModalDialog,
    VgIcon
  },
  props: {
    modelValue: {
      type: Boolean,
      default: false
    },
    order: {
      type: Object,
      default: null
    }
  },
  emits: ['update:modelValue', 'close', 'reinspection-completed'],
  data() {
    return {
      temperatureInput: '',
      reinspectionNotes: '',
      isSubmitting: false,
      errorMessage: '',
      successMessage: '',
      reinspectionResult: null
    };
  },
  computed: {
    isPerishable() {
      return Boolean(
        this.order?.machine?.is_perishable ||
        this.order?.machine?.machine_type === 'PERISHABLE_FOOD'
      );
    },
    numericTemperature() {
      if (this.temperatureInput === '' || this.temperatureInput === null || this.temperatureInput === undefined) {
        return null;
      }
      return parseFloat(String(this.temperatureInput).replace(',', '.'));
    },
    isThermalCompliant() {
      if (this.numericTemperature === null || isNaN(this.numericTemperature)) {
        return false;
      }
      if (this.numericTemperature < -5.0 || this.numericTemperature > 25.0) {
        return false;
      }
      if (this.isPerishable) {
        return this.numericTemperature <= 4.0;
      }
      return true;
    },
    canSubmit() {
      if (this.numericTemperature === null || isNaN(this.numericTemperature)) {
        return false;
      }
      if (this.numericTemperature < -5.0 || this.numericTemperature > 25.0) {
        return false;
      }
      if (!this.reinspectionNotes.trim()) {
        return false;
      }
      return true;
    },
    isDirty() {
      if (this.reinspectionResult) {
        return false;
      }
      return String(this.temperatureInput ?? '').trim() !== ''
        || String(this.reinspectionNotes ?? '').trim() !== '';
    },
    modalSubtitle() {
      const orderCode = this.order?.order_code || '';
      const machineCode = this.order?.machine?.code || (this.order?.machine_id ? '#' + this.order.machine_id : '');
      if (!orderCode && !machineCode) return '';
      return machineCode ? `${orderCode} · Máquina ${machineCode}` : orderCode;
    }
  },
  watch: {
    modelValue(val) {
      if (val) {
        this.temperatureInput = '';
        this.reinspectionNotes = '';
        this.errorMessage = '';
        this.successMessage = '';
        this.reinspectionResult = null;
      }
    }
  },
  methods: {
    close() {
      this.$emit('update:modelValue', false);
      this.$emit('close');
    },

    handleVisibilityChange(value) {
      if (value === false) {
        this.close();
      }
    },

    /**
     * Envía la reinspección sanitaria para levantar la cuarentena (RF-PREV-08)
     */
    async submitReinspection() {
      this.errorMessage = '';

      if (this.numericTemperature === null || isNaN(this.numericTemperature)) {
        this.errorMessage = 'Debe indicar la temperatura de comprobación.';
        return;
      }
      if (this.numericTemperature < -5.0 || this.numericTemperature > 25.0) {
        this.errorMessage = 'La temperatura debe encontrarse dentro del rango físico [-5.0 °C, +25.0 °C].';
        return;
      }

      if (this.isPerishable && this.numericTemperature > 4.0) {
        this.errorMessage = 'No es posible declarar CONFORME ni levantar la cuarentena si la temperatura supera los 4.0 °C en alimentos perecederos (Art. II Constitución).';
        return;
      }

      const notes = this.reinspectionNotes.trim();
      if (!notes) {
        this.errorMessage = 'Debe detallar la comprobación técnica realizada tras resolver la avería.';
        return;
      }

      this.isSubmitting = true;

      try {
        const payload = {
          temperature_measured: this.numericTemperature,
          notes: notes,
          items: [
            {
              item_code: 'THERMAL_STABILITY',
              status: this.isThermalCompliant ? 'PASS' : 'FAIL',
              observations: `Comprobación térmica oficial: ${this.numericTemperature} °C.`
            }
          ]
        };

        const res = await api.technician.reinspectPreventiveOrder(this.order.id, payload);
        const resData = res?.data || res || {};
        this.reinspectionResult = resData;

        this.$emit('reinspection-completed', resData);
      } catch (err) {
        this.errorMessage = err.message || 'Error al procesar la reinspección sanitaria.';
      } finally {
        this.isSubmitting = false;
      }
    }
  },
  template: `
    <ModalDialog
      :model-value="modelValue"
      :mobile-sheet="true"
      :close-on-backdrop="!isDirty"
      :close-on-escape="!isDirty"
      :show-close-button="!isDirty"
      title="Reinspección Sanitaria (Levantamiento de Cuarentena)"
      :subtitle="modalSubtitle"
      size="md"
      @update:model-value="handleVisibilityChange"
    >
      <div data-testid="modal-technician-reinspection" style="display: flex; flex-direction: column; gap: 14px;">
        <!-- Pantalla de Éxito tras levantar cuarentena -->
        <div v-if="reinspectionResult" style="text-align: center; display: flex; flex-direction: column; gap: 14px;">
          <div style="display: flex; justify-content: center; color: var(--color-success-text);">
            <VgIcon name="check-circle" size="lg" />
          </div>
          <h3 style="margin: 0; font-family: var(--font-display); font-size: 18px; color: var(--color-success-text);">
            ¡Cuarentena Levantada con Éxito!
          </h3>
          <p style="margin: 0; font-size: 13px; color: var(--color-success-text);">
            La máquina ha superado la comprobación de régimen térmico y recupera el estado sanitario <strong>OK</strong>.
            <span v-if="reinspectionResult.certificate?.certificate_code">
              Certificado emitido: <strong>{{ reinspectionResult.certificate.certificate_code }}</strong>.
            </span>
          </p>
        </div>

        <!-- Formulario de Reinspección -->
        <div v-else style="display: flex; flex-direction: column; gap: 14px;">
          <div style="display: flex; align-items: flex-start; gap: 8px; background: var(--color-info-bg); border-left: 4px solid var(--color-primary); padding: 10px 12px; font-size: 12px; color: var(--color-info-text); border-radius: var(--radius-interactive);">
            <VgIcon name="info" size="sm" />
            <span><strong>Condición de Desbloqueo (Art. II / Art. V.1):</strong> Debe verificarse que la temperatura está estabilizada a ≤ 4.0 °C tras la reparación del grupo de frío antes de reanudar la dispensación.</span>
          </div>

          <div v-if="errorMessage" role="alert" style="display: flex; align-items: flex-start; gap: 8px; background: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px 14px; border-radius: var(--radius-interactive); font-size: 13px;" data-testid="reinspect-error-msg">
            <VgIcon name="alert-triangle" size="sm" />
            <span>{{ errorMessage }}</span>
          </div>

          <!-- Medición Térmica de Verificación -->
          <div style="background: var(--color-surface-card); border: 2px solid var(--color-hairline); border-radius: var(--radius-card); padding: 14px; display: flex; flex-direction: column; gap: 10px;">
            <label for="reinspect-temperature-input" style="display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 700; color: var(--color-ink);">
              <VgIcon name="thermometer" size="sm" />
              Temperatura de Comprobación Oficial (°C) *
            </label>
            <div style="display: flex; gap: 10px; align-items: center;">
              <input
                id="reinspect-temperature-input"
                type="number"
                step="0.1"
                min="-5.0"
                max="25.0"
                inputmode="decimal"
                v-model="temperatureInput"
                placeholder="Ej: 3.2"
                class="vg-input"
                style="flex: 1; min-height: 48px; font-size: 20px; font-weight: 800; text-align: center; border-radius: var(--radius-interactive); border: 2px solid var(--color-hairline); touch-action: manipulation;"
                :style="{ borderColor: (numericTemperature !== null && !isThermalCompliant) ? 'var(--color-error)' : 'var(--color-hairline)' }"
                data-testid="input-reinspect-temp"
              />
              <span style="font-size: 18px; font-weight: 700; color: var(--color-slate);">°C</span>
            </div>

            <!-- Alerta si temperatura no es conforme -->
            <div
              v-if="numericTemperature !== null && isPerishable && numericTemperature > 4.0"
              role="alert"
              style="display: flex; align-items: flex-start; gap: 6px; background: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 8px 10px; border-radius: var(--radius-interactive); font-size: 12px;"
              data-testid="reinspect-temp-alert"
            >
              <VgIcon name="alert-triangle" size="sm" />
              <span>La temperatura ({{ numericTemperature }} °C) excede los 4.0 °C. No se puede levantar la cuarentena.</span>
            </div>

            <div
              v-else-if="numericTemperature !== null && isThermalCompliant"
              style="display: flex; align-items: flex-start; gap: 6px; background: var(--color-success-bg); border: 1px solid var(--color-success-border); color: var(--color-success-text); padding: 8px 10px; border-radius: var(--radius-interactive); font-size: 12px;"
            >
              <VgIcon name="check-circle" size="sm" />
              <span>Temperatura conforme (≤ 4.0 °C). Régimen frigorífico apto para reanudar servicio.</span>
            </div>
          </div>

          <!-- Justificación documental -->
          <div style="display: flex; flex-direction: column; gap: 6px;">
            <label for="reinspect-notes-input" style="font-size: 13px; font-weight: 600; color: var(--color-slate);">
              Comprobación Técnica Realizada *
            </label>
            <textarea
              id="reinspect-notes-input"
              v-model="reinspectionNotes"
              rows="3"
              class="vg-input"
              style="min-height: 44px; padding: 10px; border-radius: var(--radius-interactive); border: 1px solid var(--color-hairline); font-size: 16px; touch-action: manipulation;"
              placeholder="Describa la prueba de estabilidad térmica efectuada tras resolver el correctivo..."
              data-testid="input-reinspect-notes"
            ></textarea>
          </div>
        </div>
      </div>

      <template #footer>
        <button
          v-if="reinspectionResult"
          type="button"
          class="vg-btn vg-btn-primary vg-btn-lg"
          style="width: 100%; min-height: 48px; font-weight: 700; font-size: 15px;"
          @click="close"
        >
          Aceptar y Continuar Ruta
        </button>
        <template v-else>
          <button
            type="button"
            class="vg-btn vg-btn-secondary"
            style="min-height: 48px; padding: 0 16px; font-weight: 600; font-size: 14px;"
            @click="close"
          >
            Cancelar
          </button>

          <button
            type="button"
            class="vg-btn vg-btn-primary"
            style="flex: 1; min-height: 48px; font-weight: 700; font-size: 15px; display: flex; align-items: center; justify-content: center; gap: 6px;"
            :disabled="isSubmitting || !canSubmit || !isThermalCompliant"
            :style="{ opacity: (canSubmit && isThermalCompliant) ? 1 : 0.6, cursor: (canSubmit && isThermalCompliant) ? 'pointer' : 'not-allowed' }"
            @click="submitReinspection"
            data-testid="btn-submit-reinspection"
          >
            <VgIcon v-if="isSubmitting" name="clock" size="sm" />
            <VgIcon v-else name="shield-check" size="sm" />
            <span v-if="isSubmitting">Validando reinspección...</span>
            <span v-else>Levantar Cuarentena y Certificar</span>
          </button>
        </template>
      </template>
    </ModalDialog>
  `
};
export default TechnicianReinspectionModal;
