/**
 * VendGuard - TechnicianSparePartsPauseModal (TechnicianSparePartsPauseModal.js)
 *
 * Modal táctil para smartphone para pausar una incidencia por repuestos pendientes (Módulo M2: RF-REP-03, RF-REP-04).
 *
 * Características:
 * 1. Hoja móvil accesible (ModalDialog mobile-sheet, 92dvh, pie pegado) con protección de borrador sucio.
 * 2. Carga reactiva de repuestos compatibles con el modelo específico de la máquina (RF-REP-03).
 * 3. Selección estructurada de piezas con contador táctil de cantidad (1 a 50 unidades).
 * 4. Opción no bloqueante de "Pieza fuera de catálogo" con justificación obligatoria >= 20 caracteres (RF-REP-04).
 * 5. Eliminación de texto libre arbitrario para repuestos catalogados.
 *
 * Dogma Vanilla: Vue 3 Options API vía ES Modules (cero dependencias externas).
 * Dualismo Lingüístico: Código y propiedades en inglés, textos e interfaz en español.
 */

import { api } from '../api.js';
import { ModalDialog } from './ModalDialog.js';
import { VgIcon } from './VgIcon.js';

export const TechnicianSparePartsPauseModal = {
  name: 'TechnicianSparePartsPauseModal',
  components: {
    ModalDialog,
    VgIcon
  },
  props: {
    modelValue: {
      type: Boolean,
      default: false
    },
    incident: {
      type: Object,
      default: null
    }
  },
  emits: ['update:modelValue', 'close', 'paused'],
  data() {
    return {
      compatibleParts: [],
      selectedParts: [], // Array de { spare_part_id, part_code, name, quantity, reference_cost }
      selectedPartIdToAdd: '',
      quantityToAdd: 1,
      isOutOfCatalog: false,
      customPartDescription: '',
      isLoadingCatalog: false,
      isSubmitting: false,
      errorMessage: ''
    };
  },
  computed: {
    machineModel() {
      return this.incident?.machine?.model || this.incident?.machine_model || 'Modelo no especificado';
    },
    machineCode() {
      return this.incident?.machine?.code || this.incident?.machine_code || 'VEND-???';
    },
    ticketCode() {
      return this.incident?.ticket_code || 'INC-???';
    },
    availablePartsForSelection() {
      const selectedIds = new Set(this.selectedParts.map(p => Number(p.spare_part_id)));
      return this.compatibleParts.filter(p => !selectedIds.has(Number(p.id)));
    },
    canSubmit() {
      if (this.isOutOfCatalog) {
        return (this.customPartDescription || '').trim().length >= 20;
      }
      return this.selectedParts.length > 0;
    },
    isDirty() {
      if (Array.isArray(this.selectedParts) && this.selectedParts.length > 0) {
        return true;
      }
      if (String(this.selectedPartIdToAdd || '') !== '') {
        return true;
      }
      return String(this.customPartDescription || '').trim() !== '';
    }
  },
  watch: {
    modelValue(newVal) {
      if (newVal) {
        this.initModal();
      }
    },
    incident() {
      if (this.modelValue) {
        this.initModal();
      }
    }
  },
  mounted() {
    if (this.modelValue) {
      this.initModal();
    }
  },
  methods: {
    /**
     * Inicializa los datos del modal y carga los repuestos compatibles de la máquina.
     */
    async initModal() {
      this.selectedParts = [];
      this.selectedPartIdToAdd = '';
      this.quantityToAdd = 1;
      this.isOutOfCatalog = false;
      this.customPartDescription = '';
      this.errorMessage = '';

      if (!this.incident) return;

      const machineId = this.incident.machine?.id || this.incident.machine_id;
      if (!machineId) {
        this.compatibleParts = [];
        return;
      }

      this.isLoadingCatalog = true;
      try {
        const res = await api.technician.getSparePartsCatalog(machineId, this.incident.id);
        const data = res?.data || res || [];
        this.compatibleParts = Array.isArray(data) ? data : (data.compatible_parts || []);
      } catch (err) {
        this.errorMessage = err.message || 'Error al cargar el catálogo de repuestos compatibles.';
      } finally {
        this.isLoadingCatalog = false;
      }
    },

    /**
     * Cierra el modal y notifica al componente padre.
     */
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
     * Alterna entre modo de repuesto de catálogo y pieza fuera de catálogo.
     */
    setOutOfCatalogMode(active) {
      this.isOutOfCatalog = active;
      this.errorMessage = '';
    },

    /**
     * Añade la pieza seleccionada a la lista de repuestos solicitados.
     */
    addSelectedPart() {
      if (!this.selectedPartIdToAdd) return;

      const part = this.compatibleParts.find(p => p.id === Number(this.selectedPartIdToAdd));
      if (!part) return;

      const qty = parseInt(this.quantityToAdd, 10);
      const safeQty = isNaN(qty) || qty < 1 ? 1 : Math.min(qty, 50);

      this.selectedParts.push({
        spare_part_id: part.id,
        part_code: part.part_code,
        name: part.name,
        category: part.category,
        reference_cost: part.reference_cost,
        quantity: safeQty
      });

      this.selectedPartIdToAdd = '';
      this.quantityToAdd = 1;
    },

    /**
     * Elimina un repuesto de la lista de piezas solicitadas.
     */
    removePart(index) {
      this.selectedParts.splice(index, 1);
    },

    /**
     * Modifica la cantidad de una pieza solicitada (mínimo 1, máximo 50).
     */
    changePartQuantity(part, delta) {
      const next = part.quantity + delta;
      if (next >= 1 && next <= 50) {
        part.quantity = next;
      }
    },

    /**
     * Incrementa o decrementa la cantidad temporal para añadir.
     */
    stepQuantityToAdd(delta) {
      const next = this.quantityToAdd + delta;
      if (next >= 1 && next <= 50) {
        this.quantityToAdd = next;
      }
    },

    /**
     * Envía la solicitud estructurada de pausa por repuesto (RF-REP-03 / RF-REP-04).
     */
    async submitPause() {
      this.errorMessage = '';

      if (!this.incident || !this.incident.id) {
        this.errorMessage = 'No se ha proporcionado la incidencia a pausar.';
        return;
      }

      // Validaciones en cliente
      if (this.isOutOfCatalog) {
        const desc = (this.customPartDescription || '').trim();
        if (desc.length < 20) {
          this.errorMessage = 'La justificación técnica de la pieza fuera de catálogo debe tener al menos 20 caracteres (actualmente: ' + desc.length + ').';
          return;
        }
      } else {
        if (this.selectedParts.length === 0) {
          this.errorMessage = 'Debe seleccionar al menos un repuesto compatible del catálogo o indicar una pieza fuera de catálogo.';
          return;
        }
      }

      this.isSubmitting = true;

      const payload = {
        is_out_of_catalog: this.isOutOfCatalog,
        custom_part_description: this.isOutOfCatalog ? this.customPartDescription.trim() : null,
        requested_parts: this.isOutOfCatalog ? [] : this.selectedParts.map(p => ({
          spare_part_id: Number(p.spare_part_id),
          quantity: Number(p.quantity)
        }))
      };

      try {
        const res = await api.technician.pauseIncident(this.incident.id, payload);
        this.$emit('paused', {
          incidentId: this.incident.id,
          payload,
          result: res
        });
        this.close();
      } catch (err) {
        this.errorMessage = err.message || 'Error al pausar la intervención por repuestos.';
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
      title="Pausa por Repuesto (RF-REP-03)"
      :subtitle="ticketCode + ' · ' + machineCode + ' · Modelo: ' + machineModel"
      size="md"
      @update:model-value="handleVisibilityChange"
    >
      <div data-testid="technician-spare-parts-pause-modal" style="display: flex; flex-direction: column; gap: 16px;">
        <!-- Mensaje de error general -->
        <div
          v-if="errorMessage"
          role="alert"
          style="display: flex; align-items: flex-start; gap: 8px; background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px 12px; border-radius: var(--radius-card); font-size: 13px; line-height: 1.4;"
          data-testid="pause-modal-error-message"
        >
          <VgIcon name="alert-triangle" size="sm" />
          <span>{{ errorMessage }}</span>
        </div>

        <!-- Conmutador táctil: Pieza de catálogo vs Pieza fuera de catálogo -->
        <div>
          <label style="display: block; font-size: 12px; font-weight: 700; text-transform: uppercase; color: var(--color-ink-muted); margin-bottom: 8px;">
            Tipo de Repuesto Requerido
          </label>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
            <button
              type="button"
              class="vg-btn"
              aria-label="Pieza de catálogo"
              :style="{
                minHeight: '44px',
                fontSize: '14px',
                fontWeight: '600',
                padding: '8px 12px',
                borderRadius: 'var(--radius-interactive)',
                border: '1px solid',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                borderColor: !isOutOfCatalog ? 'var(--color-primary)' : 'var(--color-hairline)',
                backgroundColor: !isOutOfCatalog ? 'var(--color-primary-subtle)' : 'var(--color-surface-card)',
                color: !isOutOfCatalog ? 'var(--color-primary)' : 'var(--color-ink)'
              }"
              @click="setOutOfCatalogMode(false)"
              data-testid="toggle-mode-catalog"
            >
              <VgIcon name="package" size="sm" />
              <span>Pieza de Catálogo</span>
            </button>

            <button
              type="button"
              class="vg-btn"
              aria-label="Pieza fuera de catálogo"
              :style="{
                minHeight: '44px',
                fontSize: '14px',
                fontWeight: '600',
                padding: '8px 12px',
                borderRadius: 'var(--radius-interactive)',
                border: '1px solid',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                borderColor: isOutOfCatalog ? 'var(--color-warning-border)' : 'var(--color-hairline)',
                backgroundColor: isOutOfCatalog ? 'var(--color-warning-bg)' : 'var(--color-surface-card)',
                color: isOutOfCatalog ? 'var(--color-warning-text)' : 'var(--color-ink)'
              }"
              @click="setOutOfCatalogMode(true)"
              data-testid="toggle-mode-out-of-catalog"
            >
              <VgIcon name="settings" size="sm" />
              <span>Fuera de Catálogo</span>
            </button>
          </div>
        </div>

        <!-- MODO 1: PIEZAS COMPATIBLES DEL CATÁLOGO (RF-REP-03) -->
        <div v-if="!isOutOfCatalog" style="display: flex; flex-direction: column; gap: 14px;" data-testid="mode-catalog-section">
          <!-- Selector dinámico de repuesto y cantidad -->
          <div style="background-color: var(--color-surface-1); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 14px;">
            <label style="display: block; font-size: 13px; font-weight: 600; color: var(--color-ink); margin-bottom: 6px;">
              Seleccionar componente compatible:
            </label>

            <div v-if="isLoadingCatalog" role="status" style="display: flex; align-items: center; justify-content: center; gap: 6px; padding: 12px; text-align: center; color: var(--color-ink-muted); font-size: 13px;">
              <VgIcon name="clock" size="sm" />
              <span>Cargando piezas compatibles con {{ machineModel }}...</span>
            </div>

            <div v-else-if="compatibleParts.length === 0" style="padding: 12px; text-align: center; color: var(--color-warning-text); background-color: var(--color-warning-bg); border: 1px solid var(--color-warning-border); border-radius: var(--radius-interactive); font-size: 13px;">
              <VgIcon name="alert-triangle" size="sm" /> No hay repuestos catalogados para {{ machineModel }}. Usa la opción "Fuera de Catálogo".
            </div>

            <div v-else style="display: flex; flex-direction: column; gap: 10px;">
              <select
                v-model="selectedPartIdToAdd"
                style="width: 100%; min-height: 44px; font-size: 16px; padding: 0 10px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-surface-card); color: var(--color-ink);"
                data-testid="select-compatible-part"
              >
                <option value="">-- Elige una pieza del catálogo --</option>
                <option v-for="part in availablePartsForSelection" :key="part.id" :value="part.id">
                  {{ part.part_code }} · {{ part.name }} ({{ part.category_label || part.category }})
                </option>
              </select>

              <!-- Stepper táctil móvil de cantidad (>= 44px) -->
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px;">
                <span style="font-size: 13px; font-weight: 600; color: var(--color-ink);">Cantidad:</span>
                <div style="display: flex; align-items: center; gap: 6px;">
                  <button
                    type="button"
                    style="min-width: 44px; min-height: 44px; font-size: 18px; font-weight: 700; background-color: var(--color-surface-card); color: var(--color-ink); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); cursor: pointer; display: inline-flex; align-items: center; justify-content: center;"
                    @click="stepQuantityToAdd(-1)"
                    :disabled="quantityToAdd <= 1"
                    data-testid="btn-decrement-add-qty"
                  >
                    -
                  </button>
                  <input
                    v-model.number="quantityToAdd"
                    type="number"
                    min="1"
                    max="50"
                    style="width: 54px; min-height: 44px; text-align: center; font-size: 16px; font-weight: 700; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-surface-card); color: var(--color-ink);"
                    data-testid="input-add-qty"
                  />
                  <button
                    type="button"
                    style="min-width: 44px; min-height: 44px; font-size: 18px; font-weight: 700; background-color: var(--color-surface-card); color: var(--color-ink); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); cursor: pointer; display: inline-flex; align-items: center; justify-content: center;"
                    @click="stepQuantityToAdd(1)"
                    :disabled="quantityToAdd >= 50"
                    data-testid="btn-increment-add-qty"
                  >
                    +
                  </button>
                </div>

                <button
                  type="button"
                  class="vg-btn vg-btn-primary"
                  style="min-height: 48px; font-size: 14px; font-weight: 600; border-radius: var(--radius-interactive); padding: 0 16px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;"
                  @click="addSelectedPart"
                  :disabled="!selectedPartIdToAdd"
                  data-testid="btn-add-part-to-list"
                >
                  <VgIcon name="plus" size="sm" />
                  <span>Añadir</span>
                </button>
              </div>
            </div>
          </div>

          <!-- Lista de piezas añadidas a la solicitud -->
          <div>
            <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; color: var(--color-ink-muted); margin-bottom: 6px;">
              Repuestos a Solicitar ({{ selectedParts.length }})
            </div>

            <div v-if="selectedParts.length === 0" style="padding: 16px; text-align: center; background-color: var(--color-canvas); border: 1px dashed var(--color-hairline); border-radius: var(--radius-interactive); font-size: 13px; color: var(--color-ink-muted);" data-testid="empty-selected-parts-notice">
              No has añadido ningún repuesto todavía.
            </div>

            <div v-else style="display: flex; flex-direction: column; gap: 8px;">
              <div
                v-for="(part, idx) in selectedParts"
                :key="part.spare_part_id"
                style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px;"
                :data-testid="'selected-part-row-' + part.spare_part_id"
              >
                <div style="flex: 1 1 auto;">
                  <span style="font-family: monospace; font-weight: 700; color: var(--color-primary); font-size: 12px;">
                    {{ part.part_code }}
                  </span>
                  <div style="font-weight: 600; color: var(--color-ink); font-size: 13px;">{{ part.name }}</div>
                </div>

                <!-- Control táctil de cantidad de la fila -->
                <div style="display: flex; align-items: center; gap: 4px;">
                  <button
                    type="button"
                    style="min-width: 44px; min-height: 44px; font-size: 16px; font-weight: 700; background-color: var(--color-surface-1); color: var(--color-ink); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); cursor: pointer; display: inline-flex; align-items: center; justify-content: center;"
                    @click="changePartQuantity(part, -1)"
                    :disabled="part.quantity <= 1"
                    :data-testid="'btn-part-decrement-' + part.spare_part_id"
                  >
                    -
                  </button>
                  <span class="vg-num" style="min-width: 32px; text-align: center; font-weight: 700; font-size: 14px; color: var(--color-ink);" :data-testid="'part-qty-' + part.spare_part_id">
                    {{ part.quantity }}
                  </span>
                  <button
                    type="button"
                    style="min-width: 44px; min-height: 44px; font-size: 16px; font-weight: 700; background-color: var(--color-surface-1); color: var(--color-ink); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); cursor: pointer; display: inline-flex; align-items: center; justify-content: center;"
                    @click="changePartQuantity(part, 1)"
                    :disabled="part.quantity >= 50"
                    :data-testid="'btn-part-increment-' + part.spare_part_id"
                  >
                    +
                  </button>
                </div>

                <!-- Botón táctil para eliminar fila -->
                <button
                  type="button"
                  style="min-width: 44px; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); border-radius: var(--radius-interactive); cursor: pointer; font-size: 16px;"
                  @click="removePart(idx)"
                  :data-testid="'btn-remove-part-' + part.spare_part_id"
                  aria-label="Eliminar repuesto"
                  title="Eliminar repuesto"
                >
                  <VgIcon name="trash" size="sm" />
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- MODO 2: PIEZA FUERA DE CATÁLOGO (RF-REP-04) -->
        <div v-else style="display: flex; flex-direction: column; gap: 10px;" data-testid="mode-out-of-catalog-section">
          <div style="background-color: var(--color-warning-bg); border: 1px solid var(--color-warning-border); border-radius: var(--radius-card); padding: 10px 12px; font-size: 12px; color: var(--color-warning-text);">
            <VgIcon name="info" size="sm" />
            Estás solicitando una pieza especial no presente en catálogo. Esta solicitud quedará marcada para revisión por coordinación sin bloquear tu operativa.
            <a
              href="/docs/guia_rapida_taller_repuestos_a4.html"
              target="_blank"
              rel="noopener"
              style="display: inline-flex; align-items: center; gap: 4px; margin-top: 6px; font-size: 11.5px; font-weight: 600; color: var(--color-primary); text-decoration: underline;"
              data-testid="link-quick-guide"
            >
              <VgIcon name="file-text" size="sm" />
              <span>Ver guía rápida de repuestos (A4)</span>
            </a>
          </div>

          <label for="out-of-catalog-description" style="display: block; font-size: 13px; font-weight: 600; color: var(--color-ink);">
            Justificación Técnica Obligatoria * (mínimo 20 caracteres)
          </label>
          <textarea
            id="out-of-catalog-description"
            v-model="customPartDescription"
            rows="4"
            placeholder="Describe detalladamente el componente, función, referencia visible o tolerancias mecánicas..."
            style="width: 100%; font-size: 16px; padding: 10px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-surface-card); color: var(--color-ink); box-sizing: border-box; resize: vertical;"
            data-testid="textarea-out-of-catalog-description"
          ></textarea>
          <div style="display: flex; justify-content: space-between; font-size: 11px; color: var(--color-ink-muted);">
            <span>Mínimo reglamentario: 20 caracteres</span>
            <span class="vg-num" :style="{ color: customPartDescription.trim().length >= 20 ? 'var(--color-success-text)' : 'var(--color-error-text)', fontWeight: '700' }">
              {{ customPartDescription.trim().length }} / 20
            </span>
          </div>
        </div>
      </div>

      <template #footer>
        <button
          type="button"
          class="vg-btn vg-btn-secondary"
          style="min-height: 48px; font-size: 14px; font-weight: 600; border-radius: var(--radius-interactive); padding: 0 16px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;"
          @click="close"
          :disabled="isSubmitting"
          data-testid="btn-cancel-pause"
        >
          Cancelar
        </button>

        <button
          type="button"
          class="vg-btn vg-btn-primary"
          style="flex: 1; min-height: 48px; font-size: 14px; font-weight: 600; border-radius: var(--radius-interactive); padding: 0 16px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px;"
          @click="submitPause"
          :disabled="!canSubmit || isSubmitting"
          data-testid="btn-confirm-pause"
        >
          <template v-if="isSubmitting"><VgIcon name="clock" size="sm" /><span>Pausando...</span></template>
          <template v-else><VgIcon name="pause-circle" size="sm" /><span>Confirmar Pausa</span></template>
        </button>
      </template>
    </ModalDialog>
  `
};
