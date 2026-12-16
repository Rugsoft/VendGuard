/**
 * VendGuard - CoordinatorPreventiveSettingsModal (CoordinatorPreventiveSettingsModal.js)
 * 
 * Componente Vue 3 ESM para la gestión de Frecuencias Normativas y Pausas Estacionales (RF-PREV-01, Constitución Art. II).
 * 
 * Características:
 * 1. Configuración de frecuencias estándar por tipología de máquina (PERISHABLE_FOOD, HOT_DRINKS, COLD_DRINKS, SNACKS, COMBO).
 * 2. Blindaje Constitucional Art. II: Validación y bloqueo absoluto ante intentos de fijar > 15 días en alimentos perecederos.
 * 3. Gestión de Pausas Estacionales por máquina (EARS 1.5): activación con motivo justificado obligatorio y fecha de reanudación.
 * 4. Reanudación de servicio y recálculo automático de vigencias (EARS 1.4).
 * 5. Ajuste de frecuencia preventiva individual por máquina.
 * 
 * Dogma Vanilla: Vue 3 Options API vía ES Modules (cero dependencias externas).
 * Dualismo Lingüístico: Código en inglés, interfaz y mensajes en español.
 */

import { api } from '../api.js';
import { VgIcon } from './VgIcon.js';

export const CoordinatorPreventiveSettingsModal = {
  name: 'CoordinatorPreventiveSettingsModal',
  components: { VgIcon },
  props: {
    modelValue: {
      type: Boolean,
      default: false
    }
  },
  emits: ['update:modelValue', 'close', 'settings-updated', 'pause-updated'],
  data() {
    return {
      activeTab: 'types', // 'types' | 'machine'
      settingsList: [],
      machinesList: [],
      isLoading: false,
      isSaving: false,
      errorMessage: '',
      successMessage: '',

      // Formulario de edición por tipología
      selectedTypeSetting: null,
      typeForm: {
        machine_type: '',
        default_frequency_days: 15,
        max_allowed_days: 15,
        advance_warning_days: 5
      },
      typeError: '',

      // Formulario de máquina individual y pausa estacional
      selectedMachineId: '',
      machineSettings: null,
      machineForm: {
        is_seasonal_pause: false,
        seasonal_pause_reason: '',
        seasonal_pause_until: '',
        sanitary_frequency_days: ''
      },
      machineError: ''
    };
  },
  watch: {
    modelValue(val) {
      if (val) {
        this.errorMessage = '';
        this.successMessage = '';
        this.loadSettings();
        this.loadMachines();
      }
    },
    selectedMachineId(newId) {
      if (newId) {
        this.loadMachineConfig(newId);
      } else {
        this.machineSettings = null;
      }
    }
  },
  mounted() {
    if (this.modelValue) {
      this.loadSettings();
      this.loadMachines();
    }
  },
  methods: {
    close() {
      this.$emit('update:modelValue', false);
      this.$emit('close');
    },

    /**
     * Carga el catálogo de frecuencias estándar por tipología (RF-PREV-01)
     */
    async loadSettings() {
      this.isLoading = true;
      this.errorMessage = '';

      try {
        const res = await api.coordinator.getPreventiveSettings();
        this.settingsList = res?.data || (Array.isArray(res) ? res : []);
      } catch (err) {
        this.errorMessage = err.message || 'Error al cargar las frecuencias normativas.';
      } finally {
        this.isLoading = false;
      }
    },

    /**
     * Carga el catálogo de máquinas para el selector de configuración individual
     */
    async loadMachines() {
      try {
        const res = await api.coordinator.getMachines();
        this.machinesList = res?.data || res || [];
      } catch (err) {
        console.warn('No se pudo cargar la lista de máquinas para pausa estacional:', err);
      }
    },

    /**
     * Selecciona una tipología para edición
     */
    selectTypeForEdit(setting) {
      this.selectedTypeSetting = setting;
      this.typeForm = {
        machine_type: setting.machine_type,
        default_frequency_days: setting.default_frequency_days,
        max_allowed_days: setting.max_allowed_days,
        advance_warning_days: setting.advance_warning_days || 5
      };
      this.typeError = '';
    },

    /**
     * Guarda la configuración de una tipología con validación Art. II
     */
    async saveTypeSettings() {
      const type = this.typeForm.machine_type;
      const defaultDays = Number(this.typeForm.default_frequency_days);
      const maxDays = Number(this.typeForm.max_allowed_days);
      const advanceDays = Number(this.typeForm.advance_warning_days || 5);

      // BLINDAJE CONSTITUCIONAL ARTÍCULO II (Seguridad Alimentaria)
      if (type === 'PERISHABLE_FOOD' && (defaultDays > 15 || maxDays > 15)) {
        this.typeError = 'Por imperativo del Artículo II de la Constitución (Seguridad Alimentaria), las máquinas dispensadoras de alimentos perecederos no pueden superar los 15 días naturales entre inspecciones sanitarias.';
        return;
      }

      if (defaultDays <= 0 || maxDays <= 0) {
        this.typeError = 'Los días de frecuencia deben ser valores numéricos positivos mayores a cero.';
        return;
      }

      if (defaultDays > maxDays) {
        this.typeError = 'La frecuencia por defecto no puede ser mayor que el tope máximo permitido.';
        return;
      }

      this.isSaving = true;
      this.typeError = '';

      try {
        await api.coordinator.updatePreventiveSettings({
          machine_type: type,
          default_frequency_days: defaultDays,
          max_allowed_days: maxDays,
          advance_warning_days: advanceDays
        });

        this.successMessage = `Frecuencias normativas para '${this.getTypeLabel(type)}' actualizadas correctamente.`;
        this.selectedTypeSetting = null;
        await this.loadSettings();
        this.$emit('settings-updated');
      } catch (err) {
        this.typeError = err.message || 'Error al actualizar la configuración de tipología.';
      } finally {
        this.isSaving = false;
      }
    },

    /**
     * Carga la configuración de una máquina individual (pausa estacional y frecuencia)
     */
    async loadMachineConfig(machineId) {
      this.isLoading = true;
      this.machineError = '';

      try {
        const res = await api.coordinator.getMachinePreventiveConfig(machineId);
        const data = res?.data || res || {};
        this.machineSettings = data;

        this.machineForm = {
          is_seasonal_pause: Boolean(data.is_seasonal_pause),
          seasonal_pause_reason: data.seasonal_pause_reason || '',
          seasonal_pause_until: data.seasonal_pause_until || '',
          sanitary_frequency_days: data.sanitary_frequency_days !== null && data.sanitary_frequency_days !== undefined
            ? String(data.sanitary_frequency_days)
            : ''
        };
      } catch (err) {
        this.machineError = err.message || 'Error al cargar la configuración de la máquina.';
      } finally {
        this.isLoading = false;
      }
    },

    /**
     * Guarda la configuración de máquina individual o activa/desactiva pausa estacional
     */
    async saveMachineConfig() {
      if (!this.selectedMachineId) {
        this.machineError = 'Seleccione una máquina primero.';
        return;
      }

      const payload = {};
      const isPause = this.machineForm.is_seasonal_pause;
      payload.is_seasonal_pause = isPause;

      // VALIDACIÓN DE PAUSA ESTACIONAL (EARS 1.5)
      if (isPause) {
        const reason = (this.machineForm.seasonal_pause_reason || '').trim();
        if (!reason) {
          this.machineError = 'Debe justificar documentalmente el motivo de la pausa estacional (EARS 1.5).';
          return;
        }
        payload.seasonal_pause_reason = reason;
        if (this.machineForm.seasonal_pause_until) {
          payload.seasonal_pause_until = this.machineForm.seasonal_pause_until;
        }
      }

      // VALIDACIÓN DE FRECUENCIA INDIVIDUAL (Art. II)
      if (this.machineForm.sanitary_frequency_days !== '') {
        const freqDays = Number(this.machineForm.sanitary_frequency_days);
        const isPerishable = this.machineSettings?.is_perishable || this.machineSettings?.machine_type === 'PERISHABLE_FOOD';

        if (isPerishable && freqDays > 15) {
          this.machineError = 'Por imperativo del Artículo II de la Constitución (Seguridad Alimentaria), las máquinas dispensadoras de alimentos perecederos no pueden superar los 15 días naturales entre inspecciones sanitarias.';
          return;
        }
        if (freqDays <= 0) {
          this.machineError = 'La frecuencia individual debe ser un número entero mayor que cero.';
          return;
        }
        payload.sanitary_frequency_days = freqDays;
      } else {
        payload.sanitary_frequency_days = null; // restablecer a la de tipología
      }

      this.isSaving = true;
      this.machineError = '';

      try {
        await api.coordinator.updateMachinePreventiveConfig(this.selectedMachineId, payload);
        this.successMessage = isPause
          ? `Pausa estacional activada para ${this.machineSettings?.machine_code || 'la máquina'}.`
          : `Configuración preventiva actualizada para ${this.machineSettings?.machine_code || 'la máquina'}.`;

        await this.loadMachineConfig(this.selectedMachineId);
        this.$emit('pause-updated');
      } catch (err) {
        this.machineError = err.message || 'Error al actualizar la configuración de la máquina.';
      } finally {
        this.isSaving = false;
      }
    },

    /**
     * Helpers de etiquetado
     */
    getTypeLabel(type) {
      const map = {
        PERISHABLE_FOOD: 'Alimentos Perecederos (Sándwiches/Lácteos)',
        HOT_DRINKS: 'Bebidas Calientes (Café/Té)',
        COLD_DRINKS: 'Bebidas Frías (Refrescos/Agua)',
        SNACKS: 'Snacks y No Perecederos',
        COMBO: 'Mixta / Combinada'
      };
      return map[type] || type || 'General';
    }
  },
  template: `
    <div
      v-if="modelValue"
      style="position: fixed; inset: 0; background: rgba(15, 23, 42, 0.65); display: flex; align-items: center; justify-content: center; z-index: 1050; padding: 16px;"
      data-testid="modal-preventive-settings"
    >
      <div style="background-color: var(--color-surface-card); width: 100%; max-width: 680px; max-height: 90vh; border: 1px solid var(--color-hairline); border-radius: var(--radius-card); box-shadow: var(--shadow-modal); display: flex; flex-direction: column; overflow: hidden;">
        <!-- Cabecera -->
        <div class="vg-subtab-header" style="padding: 18px 24px; margin-bottom: 0; border-bottom: 1px solid var(--color-hairline); background-color: var(--color-surface-1); align-items: center;">
          <div>
            <h3 class="vg-subtab-title" style="font-size: 18px;">
              <VgIcon name="settings" size="lg" />
              <span>Frecuencias Sanitarias y Pausas Estacionales</span>
            </h3>
            <p class="vg-subtab-subtitle">
              Gestión de periodicidades legales y salvaguarda de alimentos perecederos (Art. II Constitución).
            </p>
          </div>
          <button
            type="button"
            class="vg-btn vg-btn-icon vg-btn-ghost vg-btn-ghost-muted"
            @click="close"
            title="Cerrar el diálogo"
            aria-label="Cerrar el diálogo"
          ><VgIcon name="x" size="sm" /></button>
        </div>

        <!-- Pestañas de navegación interna del Modal -->
        <div style="display: flex; border-bottom: 1px solid var(--color-hairline); background-color: var(--color-surface-card); padding: 0 24px;">
          <button
            type="button"
            class="vg-btn vg-btn-tab"
            :class="{ 'vg-btn-tab-active': activeTab === 'types' }"
            @click="activeTab = 'types'"
            data-testid="tab-settings-types"
          >
            <VgIcon name="clipboard" size="sm" />
            <span>Frecuencias por Tipología</span>
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-tab"
            :class="{ 'vg-btn-tab-active': activeTab === 'machine' }"
            @click="activeTab = 'machine'"
            data-testid="tab-settings-machine"
          >
            <VgIcon name="calendar-off" size="sm" />
            <span>Pausa Estacional por Máquina</span>
          </button>
        </div>

        <!-- Cuerpo del Modal -->
        <div style="padding: 20px 24px; overflow-y: auto; flex: 1; display: flex; flex-direction: column; gap: 16px;">
          <!-- Mensajes de éxito y error global -->
          <div v-if="successMessage" class="vg-inline-note" style="background-color: var(--color-success-bg); border-color: var(--color-success-border); color: var(--color-success-text); display: flex; justify-content: space-between; align-items: center; gap: 12px;">
            <span style="display: inline-flex; align-items: center; gap: 6px;">
              <VgIcon name="check-circle" size="sm" />
              {{ successMessage }}
            </span>
            <button
              type="button"
              class="vg-btn vg-btn-icon vg-btn-ghost vg-btn-ghost-success"
              @click="successMessage = ''"
              title="Cerrar el aviso"
            ><VgIcon name="x" size="sm" /></button>
          </div>

          <div v-if="errorMessage" class="vg-inline-note" style="background-color: var(--color-error-bg); border-color: var(--color-error-border); color: var(--color-error-text); display: flex; justify-content: space-between; align-items: center; gap: 12px;">
            <span style="display: inline-flex; align-items: center; gap: 6px;">
              <VgIcon name="alert-triangle" size="sm" />
              {{ errorMessage }}
            </span>
            <button
              type="button"
              class="vg-btn vg-btn-icon vg-btn-ghost vg-btn-ghost-danger"
              @click="errorMessage = ''"
              title="Cerrar el aviso"
            ><VgIcon name="x" size="sm" /></button>
          </div>

          <!-- ============================================================= -->
          <!-- PESTAÑA 1: FRECUENCIAS POR TIPOLOGÍA (Art. II)               -->
          <!-- ============================================================= -->
          <div v-if="activeTab === 'types'" style="display: flex; flex-direction: column; gap: 16px;">
            <div class="vg-inline-note" style="background-color: var(--color-info-bg); border-color: var(--color-info-border); color: var(--color-info-text); display: flex; align-items: flex-start; gap: 8px;">
              <VgIcon name="shield-check" size="sm" />
              <span><strong>Artículo II Constitución:</strong> La periodicidad máxima permitida para alimentos perecederos es de <strong>15 días naturales</strong>. El sistema bloquea automáticamente cualquier valor superior.</span>
            </div>

            <!-- Tabla de Tipologías -->
            <div v-if="isLoading" class="vg-inline-note">Cargando frecuencias normativas…</div>
            <div v-else-if="settingsList.length === 0" class="vg-empty-state">
              <span class="vg-empty-state__icon"><VgIcon name="clipboard" size="lg" /></span>
              <p class="vg-empty-state__title">Sin frecuencias configuradas</p>
              <p class="vg-empty-state__desc">No se ha recibido ninguna tipología normativa del servidor.</p>
            </div>
            <div v-else class="vg-table-wrap">
              <table class="vg-table" style="width: 100%; border-collapse: collapse; font-size: 13px; text-align: left;">
                <thead>
                  <tr style="background-color: var(--color-surface-1); border-bottom: 2px solid var(--color-hairline-soft); color: var(--color-ink-secondary);">
                    <th style="padding: 10px 12px;">Tipología</th>
                    <th style="padding: 10px 12px; text-align: center;">Frecuencia Habitual</th>
                    <th style="padding: 10px 12px; text-align: center;">Tope Legal</th>
                    <th style="padding: 10px 12px; text-align: right;">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="s in settingsList"
                    :key="s.id || s.machine_type"
                    style="border-bottom: 1px solid var(--color-hairline);"
                    :style="{ background: s.machine_type === 'PERISHABLE_FOOD' ? 'var(--color-error-bg)' : 'transparent' }"
                  >
                    <td style="padding: 10px 12px;">
                      <div style="font-weight: 600; color: var(--color-ink);">
                        {{ getTypeLabel(s.machine_type) }}
                      </div>
                    </td>
                    <td class="vg-num" style="padding: 10px 12px; text-align: center; font-weight: 700; color: var(--color-primary);">
                      {{ s.default_frequency_days }} días
                    </td>
                    <td style="padding: 10px 12px; text-align: center; font-weight: 600;">
                      <span class="vg-num" :style="{ color: s.machine_type === 'PERISHABLE_FOOD' ? 'var(--color-error-text)' : 'var(--color-ink-secondary)' }">
                        {{ s.max_allowed_days }} días
                      </span>
                    </td>
                    <td style="padding: 10px 12px; text-align: right;">
                      <button
                        type="button"
                        class="vg-btn vg-btn-sm vg-btn-neutral"
                        @click="selectTypeForEdit(s)"
                        data-testid="btn-edit-type"
                      >
                        <VgIcon name="pencil" size="sm" />
                        <span>Editar</span>
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- Formulario de Edición de Tipología -->
            <div
              v-if="selectedTypeSetting"
              class="vg-modal-section"
              style="display: flex; flex-direction: column; gap: 12px; margin-top: 8px;"
              data-testid="form-edit-type"
            >
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <h4 style="margin: 0; font-size: 14px; color: var(--color-ink);">
                  Editar Frecuencias: <strong>{{ getTypeLabel(typeForm.machine_type) }}</strong>
                </h4>
                <button
                  type="button"
                  class="vg-btn vg-btn-icon vg-btn-ghost vg-btn-ghost-muted"
                  @click="selectedTypeSetting = null"
                  title="Cerrar el formulario"
                ><VgIcon name="x" size="sm" /></button>
              </div>

              <div v-if="typeError" class="vg-inline-note" style="background-color: var(--color-error-bg); border-color: var(--color-error-border); color: var(--color-error-text); display: flex; align-items: center; gap: 6px;" data-testid="type-error-msg">
                <VgIcon name="alert-triangle" size="sm" />
                <span>{{ typeError }}</span>
              </div>

              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
                <!-- Frecuencia habitual -->
                <div style="display: flex; flex-direction: column; gap: 4px;">
                  <label style="font-size: 12px; font-weight: 600; color: var(--color-ink-secondary);">Frecuencia Habitual (días) *</label>
                  <input
                    type="number"
                    v-model.number="typeForm.default_frequency_days"
                    min="1"
                    :max="typeForm.machine_type === 'PERISHABLE_FOOD' ? 15 : 120"
                    class="vg-input"
                    data-testid="input-default-days"
                  />
                  <small v-if="typeForm.machine_type === 'PERISHABLE_FOOD'" style="color: var(--color-error-text); font-size: 11px;">
                    Tope constitucional máximo: 15 días (Art. II)
                  </small>
                </div>

                <!-- Tope legal -->
                <div style="display: flex; flex-direction: column; gap: 4px;">
                  <label style="font-size: 12px; font-weight: 600; color: var(--color-ink-secondary);">Tope Máximo Permitido (días) *</label>
                  <input
                    type="number"
                    v-model.number="typeForm.max_allowed_days"
                    min="1"
                    :max="typeForm.machine_type === 'PERISHABLE_FOOD' ? 15 : 120"
                    class="vg-input"
                    data-testid="input-max-days"
                  />
                </div>
              </div>

              <div style="display: flex; justify-content: flex-end; gap: 8px;">
                <button
                  type="button"
                  class="vg-btn vg-btn-neutral"
                  @click="selectedTypeSetting = null"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  class="vg-btn vg-btn-primary"
                  :disabled="isSaving"
                  @click="saveTypeSettings"
                  data-testid="btn-save-type"
                >
                  <span v-if="isSaving">Guardando...</span>
                  <span v-else>Guardar Frecuencia</span>
                </button>
              </div>
            </div>
          </div>

          <!-- ============================================================= -->
          <!-- PESTAÑA 2: PAUSA ESTACIONAL POR MÁQUINA (EARS 1.5)           -->
          <!-- ============================================================= -->
          <div v-else-if="activeTab === 'machine'" style="display: flex; flex-direction: column; gap: 16px;">
            <div class="vg-inline-note" style="background-color: var(--color-success-bg); border-color: var(--color-success-border); color: var(--color-success-text); display: flex; align-items: flex-start; gap: 8px;">
              <VgIcon name="calendar-off" size="sm" />
              <span><strong>Pausa Estacional Justificada (EARS 1.5):</strong> Suspende temporalmente la obligación de inspección sanitaria sin teñir la máquina de rojo ante periodos vacacionales o cierres de sede. Requiere vaciado previo de perecederos.</span>
            </div>

            <!-- Selector de Máquina -->
            <div style="display: flex; flex-direction: column; gap: 6px;">
              <label style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary);">Seleccionar Máquina *</label>
              <select
                v-model="selectedMachineId"
                class="vg-input"
                data-testid="select-pause-machine"
              >
                <option value="">Seleccione una máquina del catálogo...</option>
                <option v-for="m in machinesList" :key="m.id" :value="m.id">
                  {{ m.code }} - {{ m.model }} ({{ m.location_name || ('Sede #' + m.location_id) }})
                </option>
              </select>
            </div>

            <div v-if="machineError" class="vg-inline-note" style="background-color: var(--color-error-bg); border-color: var(--color-error-border); color: var(--color-error-text); display: flex; align-items: center; gap: 6px;" data-testid="machine-error-msg">
              <VgIcon name="alert-triangle" size="sm" />
              <span>{{ machineError }}</span>
            </div>

            <!-- Panel de Configuración de la Máquina Seleccionada -->
            <div
              v-if="machineSettings"
              class="vg-modal-section"
              style="display: flex; flex-direction: column; gap: 14px;"
              data-testid="machine-config-panel"
            >
              <div style="display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px solid var(--color-hairline); padding-bottom: 8px; gap: 8px; flex-wrap: wrap;">
                <div>
                  <strong style="font-size: 15px; color: var(--color-ink);">{{ machineSettings.machine_code }}</strong>
                  <span style="font-size: 13px; color: var(--color-ink-muted); margin-left: 6px;">({{ machineSettings.machine_type }})</span>
                </div>
                <span
                  style="padding: 2px 8px; border-radius: var(--radius-badge); font-size: 11px; font-weight: bold; display: inline-flex; align-items: center; gap: 4px;"
                  :style="{
                    background: machineSettings.is_seasonal_pause ? 'var(--color-neutral-bg)' : 'var(--color-success-bg)',
                    color: machineSettings.is_seasonal_pause ? 'var(--color-ink-secondary)' : 'var(--color-success-text)'
                  }"
                >
                  <VgIcon :name="machineSettings.is_seasonal_pause ? 'calendar-off' : 'check-circle'" size="sm" />
                  <span>{{ machineSettings.is_seasonal_pause ? 'En Pausa Estacional' : 'Activa en Servicio' }}</span>
                </span>
              </div>

              <!-- Switch / Checkbox de Pausa Estacional -->
              <div style="display: flex; align-items: center; gap: 10px; padding: 8px 0;">
                <input
                  type="checkbox"
                  id="chk-pause"
                  v-model="machineForm.is_seasonal_pause"
                  style="width: 18px; height: 18px; cursor: pointer;"
                  data-testid="chk-seasonal-pause"
                />
                <label for="chk-pause" style="font-size: 14px; font-weight: 600; color: var(--color-ink); cursor: pointer;">
                  Activar Pausa Estacional Programada
                </label>
              </div>

              <!-- Campos adicionales si está en pausa -->
              <div v-if="machineForm.is_seasonal_pause" style="display: flex; flex-direction: column; gap: 12px; background-color: var(--color-surface-1); padding: 12px; border-radius: var(--radius-card); border: 1px solid var(--color-hairline);">
                <!-- Motivo Obligatorio (EARS 1.5) -->
                <div style="display: flex; flex-direction: column; gap: 4px;">
                  <label style="font-size: 12px; font-weight: 600; color: var(--color-ink-secondary);">
                    Motivo Justificado de Pausa Estacional * (ej: vacaciones de verano, reformas de sede)
                  </label>
                  <textarea
                    v-model="machineForm.seasonal_pause_reason"
                    rows="2"
                    class="vg-input"
                    placeholder="Especifique el motivo documentado de la suspensión estacional..."
                    data-testid="input-pause-reason"
                  ></textarea>
                </div>

                <!-- Fecha estimada de reanudación -->
                <div style="display: flex; flex-direction: column; gap: 4px;">
                  <label style="font-size: 12px; font-weight: 600; color: var(--color-ink-secondary);">Fecha Estimada de Reanudación</label>
                  <input
                    type="date"
                    v-model="machineForm.seasonal_pause_until"
                    class="vg-input"
                    data-testid="input-pause-until"
                  />
                </div>
              </div>

              <!-- Frecuencia individual opcional -->
              <div style="display: flex; flex-direction: column; gap: 4px; border-top: 1px solid var(--color-hairline); padding-top: 12px;">
                <label style="font-size: 12px; font-weight: 600; color: var(--color-ink-secondary);">
                  Frecuencia Sanitaria Individual (días, opcional)
                </label>
                <div style="display: flex; gap: 8px; align-items: center;">
                  <input
                    type="number"
                    v-model="machineForm.sanitary_frequency_days"
                    min="1"
                    :max="machineSettings?.is_perishable ? 15 : 120"
                    placeholder="Heredar frecuencia de tipología"
                    class="vg-input"
                    style="max-width: 250px;"
                    data-testid="input-individual-freq"
                  />
                  <span style="font-size: 12px; color: var(--color-ink-muted);">
                    (Efectiva: {{ machineSettings.effective_frequency_days || machineSettings.default_frequency_days }} días)
                  </span>
                </div>
              </div>

              <!-- Botón de guardar máquina -->
              <div style="display: flex; justify-content: flex-end; margin-top: 8px;">
                <button
                  type="button"
                  class="vg-btn vg-btn-primary"
                  :disabled="isSaving"
                  @click="saveMachineConfig"
                  data-testid="btn-save-machine-config"
                >
                  <span v-if="isSaving">Guardando...</span>
                  <span v-else>Guardar Configuración</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Pie del Modal -->
        <div style="padding: 14px 24px; border-top: 1px solid var(--color-hairline); display: flex; justify-content: flex-end; background-color: var(--color-surface-1);">
          <button
            type="button"
            class="vg-btn vg-btn-neutral"
            @click="close"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  `
};
export default CoordinatorPreventiveSettingsModal;
