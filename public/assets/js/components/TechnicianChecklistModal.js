/**
 * VendGuard - TechnicianChecklistModal (TechnicianChecklistModal.js)
 *
 * Modal táctil móvil Vue 3 ESM para la cumplimentación del Checklist Digital Normativo in situ.
 * Requisitos: RF-PREV-03, RF-PREV-04, RNF-01, RNF-06, Constitución Art. II.
 *
 * Características:
 * 1. Hoja móvil accesible (ModalDialog mobile-sheet, 92dvh, pie pegado) con protección de borrador sucio.
 * 2. Validación térmica estricta en máquinas refrigeradas con rango físico [-5.0 °C, +25.0 °C] (EARS 3.1).
 * 3. Alerta visual reactiva de rotura de frío (> 4.0 °C en perecederos) advirtiendo de cuarentena obligatoria (Art. II).
 * 4. Botón de aceleración operativa "Marcar Todos Conformes" para completar checklist en < 90 segundos (RNF-06).
 * 5. Control de severidades (PASS, WARN, FAIL) con obligación de observaciones en fallos o avisos.
 * 6. Emisión oficial de certificado ante conformidad o activación automática de cuarentena y correctivo ante fallo.
 *
 * Dogma Vanilla: Cero dependencias externas (Vue 3 ESM puro).
 * Dualismo Lingüístico: Código en inglés, interfaz y mensajes en español.
 */

import { api } from '../api.js';
import { TechnicianResolutionPartsBlock } from './TechnicianResolutionPartsBlock.js';
import { ModalDialog } from './ModalDialog.js';
import { VgIcon } from './VgIcon.js';

export const TechnicianChecklistModal = {
  name: 'TechnicianChecklistModal',
  components: {
    TechnicianResolutionPartsBlock,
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
  emits: ['update:modelValue', 'close', 'inspection-completed'],
  data() {
    return {
      checklistData: null,
      temperatureInput: '',
      itemsState: {}, // { item_code: { status: 'PASS'|'WARN'|'FAIL', observations: '' } }
      replacedPartsData: { replaced_parts_declared: false, replaced_parts: [] },
      generalNotes: '',
      isLoading: false,
      isSubmitting: false,
      errorMessage: '',
      completionResult: null
    };
  },
  computed: {
    isRefrigerated() {
      return Boolean(
        this.checklistData?.machine?.is_refrigerated ||
        this.checklistData?.machine?.is_perishable ||
        this.checklistData?.machine?.machine_type === 'PERISHABLE_FOOD' ||
        this.checklistData?.machine?.machine_type === 'COLD_DRINKS'
      );
    },
    isPerishable() {
      return Boolean(
        this.checklistData?.machine?.is_perishable ||
        this.checklistData?.machine?.machine_type === 'PERISHABLE_FOOD'
      );
    },
    numericTemperature() {
      if (this.temperatureInput === '' || this.temperatureInput === null || this.temperatureInput === undefined) {
        return null;
      }
      return parseFloat(String(this.temperatureInput).replace(',', '.'));
    },
    isThermalBroken() {
      if (!this.isPerishable || this.numericTemperature === null) {
        return false;
      }
      return this.numericTemperature > 4.0;
    },
    allAnswered() {
      const items = this.checklistData?.checklist_items || [];
      if (items.length === 0) return true;
      for (const item of items) {
        const state = this.itemsState[item.item_code];
        if (!state || !state.status) {
          return false;
        }
        // Si es WARN o FAIL, exige observaciones
        if (['WARN', 'FAIL'].includes(state.status) && (!state.observations || state.observations.trim() === '')) {
          return false;
        }
      }
      return true;
    },
    canSubmit() {
      if (this.isRefrigerated) {
        if (this.numericTemperature === null || isNaN(this.numericTemperature)) {
          return false;
        }
        if (this.numericTemperature < -5.0 || this.numericTemperature > 25.0) {
          return false;
        }
      }
      return this.allAnswered;
    },
    isDirty() {
      if (this.completionResult) {
        return false;
      }
      if (String(this.temperatureInput ?? '').trim() !== '') {
        return true;
      }
      if (String(this.generalNotes ?? '').trim() !== '') {
        return true;
      }
      const parts = this.replacedPartsData || {};
      if (parts.replaced_parts_declared === true) {
        return true;
      }
      if (Array.isArray(parts.replaced_parts) && parts.replaced_parts.length > 0) {
        return true;
      }
      return Object.values(this.itemsState || {}).some((state) => (
        state && (String(state.status || '') !== '' || String(state.observations || '').trim() !== '')
      ));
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
      if (val && this.order?.id) {
        this.resetForm();
        this.loadChecklist(this.order.id);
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

    resetForm() {
      this.checklistData = null;
      this.temperatureInput = '';
      this.itemsState = {};
      this.replacedPartsData = { replaced_parts_declared: false, replaced_parts: [] };
      this.generalNotes = '';
      this.errorMessage = '';
      this.completionResult = null;
    },

    /**
     * Carga el catálogo normativo adaptado a la tipología de la máquina (RF-PREV-03)
     */
    async loadChecklist(orderId) {
      this.isLoading = true;
      this.errorMessage = '';

      try {
        const res = await api.technician.getPreventiveChecklist(orderId);
        const data = res?.data || res || {};
        this.checklistData = data;

        // Inicializar estados de los ítems
        const stateMap = {};
        for (const item of data.checklist_items || []) {
          stateMap[item.item_code] = {
            status: '',
            observations: ''
          };
        }
        this.itemsState = stateMap;

        // Si la máquina no es refrigerada pero es snacks o caliente, sugerir temperatura o no exigir
      } catch (err) {
        this.errorMessage = err.message || 'Error al cargar el checklist normativo.';
      } finally {
        this.isLoading = false;
      }
    },

    /**
     * Marca todos los ítems como conformes (PASS) con un toque (RNF-06: < 90 segundos)
     */
    markAllPass() {
      for (const code of Object.keys(this.itemsState)) {
        this.itemsState[code].status = 'PASS';
        this.itemsState[code].observations = '';
      }
    },

    /**
     * Establece el estado de un ítem individual
     */
    setItemStatus(itemCode, status) {
      if (!this.itemsState[itemCode]) {
        this.itemsState[itemCode] = { status: '', observations: '' };
      }
      this.itemsState[itemCode].status = status;
      if (status === 'PASS') {
        this.itemsState[itemCode].observations = '';
      }
    },

    /**
     * Envía la evaluación del checklist para dictamen oficial
     */
    async submitChecklist() {
      this.errorMessage = '';

      // Validación térmica estricta
      if (this.isRefrigerated) {
        if (this.numericTemperature === null || isNaN(this.numericTemperature)) {
          this.errorMessage = 'Debe indicar la temperatura de la cuba en grados Celsius.';
          return;
        }
        if (this.numericTemperature < -5.0 || this.numericTemperature > 25.0) {
          this.errorMessage = 'La temperatura debe estar dentro de los límites físicos [-5.0 °C, +25.0 °C].';
          return;
        }
      }

      // Validar que todos los ítems estén respondidos
      for (const item of this.checklistData?.checklist_items || []) {
        const state = this.itemsState[item.item_code];
        if (!state || !state.status) {
          this.errorMessage = `Debe responder el ítem '${item.title}'.`;
          return;
        }
        if (['WARN', 'FAIL'].includes(state.status) && (!state.observations || state.observations.trim() === '')) {
          this.errorMessage = `Debe incluir observaciones justificativas para el ítem '${item.title}'.`;
          return;
        }
      }

      // Validación opcional/obligatoria de repuestos si el bloque está activo
      if (this.$refs?.partsBlockRef && typeof this.$refs.partsBlockRef.validate === 'function') {
        const partsVal = this.$refs.partsBlockRef.validate();
        if (!partsVal.isValid) {
          this.errorMessage = partsVal.error || 'Debe responder si hubo sustitución de componentes y completar las piezas requeridas.';
          return;
        }
      }

      this.isSubmitting = true;

      try {
        const itemsPayload = Object.entries(this.itemsState).map(([code, val]) => ({
          item_code: code,
          status: val.status,
          observations: val.observations ? val.observations.trim() : null
        }));

        const payload = {
          temperature_measured: this.numericTemperature,
          items: itemsPayload,
          general_notes: this.generalNotes.trim() || undefined,
          replaced_parts_declared: Boolean(this.replacedPartsData?.replaced_parts_declared),
          replaced_parts: this.replacedPartsData?.replaced_parts_declared ? (this.replacedPartsData?.replaced_parts || []) : []
        };

        const res = await api.technician.completePreventiveInspection(this.order.id, payload);
        const resData = res?.data || res || {};
        this.completionResult = resData;

        this.$emit('inspection-completed', resData);
      } catch (err) {
        this.errorMessage = err.message || 'Error al procesar la inspección preventiva.';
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
      title="Checklist Sanitario in situ"
      :subtitle="modalSubtitle"
      size="md"
      @update:model-value="handleVisibilityChange"
    >
      <div data-testid="modal-technician-checklist" style="display: flex; flex-direction: column; gap: 16px;">
        <!-- Pantalla de Resultado si la inspección finalizó -->
        <div v-if="completionResult" style="display: flex; flex-direction: column; gap: 16px; text-align: center;">
          <div v-if="completionResult.verdict === 'CONFORME' || completionResult.verdict === 'CONFORME_CON_OBSERVACIONES'">
            <div style="display: flex; justify-content: center; margin-bottom: 8px; color: var(--color-success-text);">
              <VgIcon name="check-circle" size="lg" />
            </div>
            <h3 style="margin: 0 0 6px; font-family: var(--font-display); font-size: 18px; color: var(--color-success-text);">
              ¡Inspección Completada Conforme!
            </h3>
            <p style="margin: 0; font-size: 13px; color: var(--color-success-text);">
              Se ha emitido el Certificado Sanitario Oficial
              <strong v-if="completionResult.certificate?.certificate_code">
                ({{ completionResult.certificate.certificate_code }})
              </strong>.
              El parque queda actualizado con semáforo verde.
            </p>
          </div>

          <div v-else-if="completionResult.verdict === 'NO_CONFORME'">
            <div style="display: flex; justify-content: center; margin-bottom: 8px; color: var(--color-error-text);">
              <VgIcon name="alert-triangle" size="lg" />
            </div>
            <h3 style="margin: 0 0 6px; font-family: var(--font-display); font-size: 18px; color: var(--color-error-text);">
              Inspección NO CONFORME — Cuarentena Activada
            </h3>
            <div style="background: var(--color-error-bg); border: 1px solid var(--color-error-border); padding: 12px; border-radius: var(--radius-interactive); font-size: 13px; color: var(--color-error-text); text-align: left;">
              <p style="margin: 0 0 6px; display: flex; align-items: flex-start; gap: 6px;">
                <VgIcon name="alert-triangle" size="sm" />
                <span><strong>Seguridad Alimentaria (Art. II):</strong> La máquina ha entrado en <strong>CUARENTENA SANITARIA</strong> con ventas y reportes ciudadanos bloqueados.</span>
              </p>
              <p v-if="completionResult.corrective_action" style="margin: 0; display: flex; align-items: flex-start; gap: 6px;">
                <VgIcon name="wrench" size="sm" />
                <span><strong>Acción Correctiva:</strong> Incidencia vinculada <strong>{{ completionResult.corrective_action.ticket_code }}</strong> abierta de urgencia.</span>
              </p>
            </div>
          </div>
        </div>

        <!-- Cuerpo del Checklist para responder -->
        <template v-else>
          <!-- Loader de carga -->
          <div v-if="isLoading" role="status" style="display: flex; align-items: center; justify-content: center; gap: 8px; padding: 30px; color: var(--color-ink-muted); font-size: 14px;">
            <VgIcon name="clock" size="sm" />
            <span>Cargando plantilla de checklist normativo...</span>
          </div>

          <div v-else style="display: flex; flex-direction: column; gap: 16px;">
            <!-- Error Alert -->
            <div v-if="errorMessage" role="alert" style="display: flex; align-items: flex-start; gap: 8px; background: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px 14px; border-radius: var(--radius-interactive); font-size: 13px;" data-testid="checklist-error-msg">
              <VgIcon name="alert-triangle" size="sm" />
              <span>{{ errorMessage }}</span>
            </div>

            <!-- Botón de Aceleración Operativa (RNF-06) -->
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; background: var(--color-success-bg); border: 1px solid var(--color-success-border); padding: 8px 12px; border-radius: var(--radius-interactive);">
              <span style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--color-success-text); font-weight: 600;">
                <VgIcon name="zap" size="sm" />
                Inspección Rápida (&lt; 90s):
              </span>
              <button
                type="button"
                class="vg-btn vg-btn-primary"
                style="min-height: 44px; border-radius: var(--radius-interactive); padding: 6px 12px; font-size: 12px; font-weight: 700; display: inline-flex; align-items: center; gap: 6px;"
                @click="markAllPass"
                data-testid="btn-mark-all-pass"
              >
                <VgIcon name="check" size="sm" />
                <span>Marcar Todos Conformes (PASS)</span>
              </button>
            </div>

            <!-- SECCIÓN 1: MEDICIÓN DE TEMPERATURA OBLIGATORIA (Art. II / EARS 3.1) -->
            <div
              v-if="isRefrigerated"
              style="background: var(--color-canvas); border: 2px solid var(--color-hairline); border-radius: var(--radius-card); padding: 14px; display: flex; flex-direction: column; gap: 10px;"
              data-testid="temperature-section"
            >
              <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap;">
                <label for="checklist-temperature-input" style="display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 700; color: var(--color-ink);">
                  <VgIcon name="thermometer" size="sm" />
                  Registro Térmico de Cuba (°C) *
                </label>
                <span style="font-size: 12px; color: var(--color-ink-muted);">Límites: [-5.0 °C, +25.0 °C]</span>
              </div>

              <!-- Input numérico táctil optimizado para teclado móvil -->
              <div style="display: flex; gap: 10px; align-items: center;">
                <input
                  id="checklist-temperature-input"
                  type="number"
                  step="0.1"
                  min="-5.0"
                  max="25.0"
                  inputmode="decimal"
                  v-model="temperatureInput"
                  placeholder="Ej: 3.8"
                  class="vg-input"
                  style="flex: 1; min-height: 48px; font-size: 20px; font-weight: 800; text-align: center; border-radius: var(--radius-interactive); border: 2px solid var(--color-hairline); touch-action: manipulation;"
                  :style="{ borderColor: isThermalBroken ? 'var(--color-error)' : 'var(--color-hairline)' }"
                  data-testid="input-temperature"
                />
                <span style="font-size: 18px; font-weight: 700; color: var(--color-slate);">°C</span>
              </div>

              <!-- ALERTA DE ROTURA DE FRÍO (Art. II Constitución) -->
              <div
                v-if="isThermalBroken"
                role="alert"
                style="background: var(--color-error-bg); border: 1px solid var(--color-error-border); border-radius: var(--radius-interactive); padding: 10px; font-size: 12px; color: var(--color-error-text); display: flex; align-items: flex-start; gap: 8px;"
                data-testid="thermal-broken-alert"
              >
                <VgIcon name="alert-triangle" size="md" />
                <div>
                  <strong>ROTURA TÉRMICA DETECTADA (&gt; 4.0 °C en perecederos):</strong>
                  Por imperativo del Artículo II de la Constitución, este valor forzará dictamen <strong>NO_CONFORME</strong> y activará la <strong>CUARENTENA SANITARIA</strong> inmediata del dispositivo.
                </div>
              </div>

              <small v-else-if="isPerishable" style="display: inline-flex; align-items: center; gap: 6px; font-size: 11px; color: var(--color-success-text);">
                <VgIcon name="check-circle" size="sm" />
                Rango óptimo en perecederos: ≤ 4.0 °C para mantener la cadena de frío.
              </small>
            </div>

            <!-- SECCIÓN 2: ÍTEMS DEL CHECKLIST DIGITAL (RF-PREV-03) -->
            <div style="display: flex; flex-direction: column; gap: 12px;">
              <h4 style="margin: 0; font-family: var(--font-display); font-size: 13px; font-weight: 700; color: var(--color-slate); text-transform: uppercase;">
                Puntos de Comprobación Higiénica
              </h4>

              <div
                v-for="item in checklistData?.checklist_items || []"
                :key="item.item_code"
                style="background: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 12px; display: flex; flex-direction: column; gap: 10px;"
                :style="{
                  borderLeft: itemsState[item.item_code]?.status === 'FAIL' ? '4px solid var(--color-error)' : itemsState[item.item_code]?.status === 'WARN' ? '4px solid var(--color-warning)' : itemsState[item.item_code]?.status === 'PASS' ? '4px solid var(--color-success)' : '1px solid var(--color-hairline)'
                }"
                data-testid="checklist-item-card"
              >
                <!-- Título y criticidad -->
                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                  <div>
                    <strong style="font-size: 13px; color: var(--color-ink); display: block;">
                      {{ item.title }}
                    </strong>
                    <span v-if="item.description" style="font-size: 11px; color: var(--color-ink-muted);">
                      {{ item.description }}
                    </span>
                  </div>
                  <span
                    v-if="item.is_critical"
                    style="font-size: 10px; font-weight: bold; background: var(--color-error-bg); color: var(--color-error-text); padding: 2px 6px; border-radius: var(--radius-badge); white-space: nowrap;"
                    title="Fallo en este ítem activa No Conformidad"
                  >
                    CRÍTICO
                  </span>
                </div>

                <!-- Grupo de Botones Táctiles PASS / WARN / FAIL (min-height 44px) -->
                <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px;">
                  <!-- PASS -->
                  <button
                    type="button"
                    class="vg-btn"
                    style="min-height: 44px; border-radius: var(--radius-interactive); font-size: 12px; font-weight: 700; cursor: pointer; border: 1px solid transparent; display: flex; align-items: center; justify-content: center; gap: 4px;"
                    :style="{
                      background: itemsState[item.item_code]?.status === 'PASS' ? 'var(--color-success)' : 'var(--color-success-bg)',
                      color: itemsState[item.item_code]?.status === 'PASS' ? 'var(--color-on-primary)' : 'var(--color-success-text)',
                      borderColor: 'var(--color-success-border)'
                    }"
                    @click="setItemStatus(item.item_code, 'PASS')"
                    data-testid="btn-item-pass"
                  >
                    <VgIcon name="check" size="sm" />
                    <span>Conforme</span>
                  </button>

                  <!-- WARN -->
                  <button
                    type="button"
                    class="vg-btn"
                    style="min-height: 44px; border-radius: var(--radius-interactive); font-size: 12px; font-weight: 700; cursor: pointer; border: 1px solid transparent; display: flex; align-items: center; justify-content: center; gap: 4px;"
                    :style="{
                      background: itemsState[item.item_code]?.status === 'WARN' ? 'var(--color-warning)' : 'var(--color-warning-bg)',
                      color: itemsState[item.item_code]?.status === 'WARN' ? 'var(--color-ink)' : 'var(--color-warning-text)',
                      borderColor: 'var(--color-warning-border)'
                    }"
                    @click="setItemStatus(item.item_code, 'WARN')"
                    data-testid="btn-item-warn"
                  >
                    <VgIcon name="alert-triangle" size="sm" />
                    <span>Obs.</span>
                  </button>

                  <!-- FAIL -->
                  <button
                    type="button"
                    class="vg-btn"
                    style="min-height: 44px; border-radius: var(--radius-interactive); font-size: 12px; font-weight: 700; cursor: pointer; border: 1px solid transparent; display: flex; align-items: center; justify-content: center; gap: 4px;"
                    :style="{
                      background: itemsState[item.item_code]?.status === 'FAIL' ? 'var(--color-error)' : 'var(--color-error-bg)',
                      color: itemsState[item.item_code]?.status === 'FAIL' ? 'var(--color-on-primary)' : 'var(--color-error-text)',
                      borderColor: 'var(--color-error-border)'
                    }"
                    @click="setItemStatus(item.item_code, 'FAIL')"
                    data-testid="btn-item-fail"
                  >
                    <VgIcon name="x" size="sm" />
                    <span>Fallo</span>
                  </button>
                </div>

                <!-- Campo de Observaciones obligatorio si WARN o FAIL -->
                <div v-if="['WARN', 'FAIL'].includes(itemsState[item.item_code]?.status)" style="display: flex; flex-direction: column; gap: 4px; margin-top: 4px;">
                  <label :for="'checklist-item-obs-' + item.item_code" style="font-size: 12px; font-weight: 600; color: var(--color-error-text);">
                    Observaciones obligatorias *
                  </label>
                  <input
                    type="text"
                    :id="'checklist-item-obs-' + item.item_code"
                    v-model="itemsState[item.item_code].observations"
                    placeholder="Describa brevemente la anomalía detectada..."
                    class="vg-input"
                    style="min-height: 44px; padding: 0 10px; border-radius: var(--radius-interactive); border: 1px solid var(--color-error-border); font-size: 16px; touch-action: manipulation;"
                    data-testid="input-item-obs"
                  />
                </div>
              </div>
            </div>

            <!-- Bloque de Declaración de Repuestos Sustituidos (RF-REP-05, RF-REP-07 / T-SPARE-17) -->
            <TechnicianResolutionPartsBlock
              ref="partsBlockRef"
              :machine-id="order?.machine?.id || order?.machine_id || checklistData?.machine?.id || 0"
              :machine-model="order?.machine?.model || checklistData?.machine?.model || ''"
              :preventive-order-id="order?.id"
              @change="replacedPartsData = $event"
            />

            <!-- Notas Generales de la Inspección -->
            <div style="display: flex; flex-direction: column; gap: 4px;">
              <label for="checklist-general-notes" style="font-size: 12px; font-weight: 600; color: var(--color-slate);">
                Notas u Observaciones Generales (Opcional)
              </label>
              <textarea
                id="checklist-general-notes"
                v-model="generalNotes"
                rows="2"
                class="vg-input"
                style="min-height: 44px; padding: 8px 10px; border-radius: var(--radius-interactive); border: 1px solid var(--color-hairline); font-size: 16px; touch-action: manipulation;"
                placeholder="Comentarios adicionales sobre el estado de la máquina..."
              ></textarea>
            </div>
          </div>
        </template>
      </div>

      <template #footer>
        <button
          v-if="completionResult"
          type="button"
          class="vg-btn vg-btn-primary vg-btn-lg"
          style="width: 100%; min-height: 48px; font-weight: 700; font-size: 15px;"
          @click="close"
        >
          Aceptar y Volver a la Ruta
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
            :disabled="isSubmitting || !canSubmit"
            :style="{ opacity: canSubmit ? 1 : 0.6, cursor: canSubmit ? 'pointer' : 'not-allowed' }"
            @click="submitChecklist"
            data-testid="btn-submit-checklist"
          >
            <VgIcon v-if="isSubmitting" name="clock" size="sm" />
            <VgIcon v-else name="check-circle" size="sm" />
            <span v-if="isSubmitting">Procesando dictamen...</span>
            <span v-else>Finalizar y Emitir Dictamen</span>
          </button>
        </template>
      </template>
    </ModalDialog>
  `
};
export default TechnicianChecklistModal;
