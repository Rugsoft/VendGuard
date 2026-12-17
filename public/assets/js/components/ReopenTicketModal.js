/**
 * VendGuard - ReopenTicketModal Component (ReopenTicketModal.js)
 *
 * Warranty Reopening Dialog (RF-09, EARS 9.1, 9.2, 9.3, T-36).
 *
 * Features:
 * 1. Checks 48-hour warranty window since resolution date (EARS 9.1).
 * 2. If < 48h: prompts for mandatory reason, sends POST /api/incidents/{ticket_code}/reopen,
 *    unassigns technician and moves incident to coordinator triage queue.
 * 3. If > 48h: informs user that warranty expired and prompts for new ticket creation (EARS 9.2).
 * 4. Handles chronic incident limit (max 2 reopenings, 3rd blocked as chronic) (EARS 9.3).
 * 5. Uses ModalDialog (WAI-ARIA) and «Estudio Cálido» M45 primitives (M46 / D3).
 */

import { api } from '../api.js';
import { store } from '../store.js';
import { ModalDialog } from './ModalDialog.js';
import { IncidentBadge } from './IncidentBadge.js';
import { VgIcon } from './VgIcon.js';
import { INCIDENT_STATUSES, isResolvedStatus } from '../utils/IncidentStatusPermissions.js';

export const ReopenTicketModal = {
  name: 'ReopenTicketModal',
  components: {
    ModalDialog,
    IncidentBadge,
    VgIcon
  },
  props: {
    modelValue: {
      type: Boolean,
      default: false
    },
    machine: {
      type: Object,
      default: null
    }
  },
  emits: ['update:modelValue', 'reopened', 'create-new-ticket', 'close'],
  data() {
    return {
      reason: '',
      isSubmitting: false,
      errorMessage: '',
      isChronicBlocked: false
    };
  },
  computed: {
    isOpen: {
      get() { return this.modelValue; },
      set(val) { this.$emit('update:modelValue', val); }
    },
    activeIncident() {
      return this.machine?.active_incident || null;
    },
    ticketCode() {
      return this.activeIncident?.ticket_code || '';
    },
    modalTitle() {
      if (!this.machine) return 'Reapertura en Garantía';
      return `Reapertura en Garantía · Ticket #${this.ticketCode}`;
    },
    modalSubtitle() {
      if (!this.machine) return '';
      return `${this.machine.code} · ${this.machine.model || 'Vending'} (${this.machine.floor_wing || 'Sede'})`;
    },
    resolvedStatus() {
      return INCIDENT_STATUSES.RESOLVED;
    },
    /**
     * Calculates hours elapsed since incident resolution
     */
    hoursSinceResolution() {
      if (!this.activeIncident?.resolved_at) return 0;
      const resolvedTime = new Date(this.activeIncident.resolved_at).getTime();
      const now = Date.now();
      if (isNaN(resolvedTime)) return 0;
      return Math.max(0, (now - resolvedTime) / (1000 * 60 * 60));
    },
    /**
     * Whether warranty window (< 48 hours) is active
     */
    isWarrantyActive() {
      // If status is not RESOLVED, cannot reopen
      if (!isResolvedStatus(this.activeIncident?.status)) {
        return false;
      }
      return this.hoursSinceResolution <= 48.0;
    },
    remainingWarrantyHours() {
      const remaining = 48.0 - this.hoursSinceResolution;
      return Math.max(0, Math.round(remaining));
    }
  },
  watch: {
    modelValue(isOpen) {
      if (isOpen) {
        this.reason = '';
        this.errorMessage = '';
        this.isChronicBlocked = false;
      }
    }
  },
  methods: {
    closeModal() {
      this.isOpen = false;
      this.$emit('close');
    },

    /**
     * Submits incident reopening request (RF-09)
     */
    async handleReopenSubmit() {
      if (!this.ticketCode || !this.reason.trim()) return;

      this.errorMessage = '';
      this.isSubmitting = true;
      store.setLoading(true);

      try {
        const response = await api.incidents.reopen(this.ticketCode, this.reason.trim());

        store.addAlert(
          `Incidencia #${this.ticketCode} reabierta con éxito en garantía. Trasladada con prioridad a coordinación.`,
          'success',
          6000
        );

        this.$emit('reopened', response);
        this.closeModal();
      } catch (err) {
        // Handle specific business exceptions
        if (err.code === 'CHRONIC_INCIDENT_LIMIT') {
          this.isChronicBlocked = true;
          this.errorMessage = err.message || 'Se ha superado el máximo de 2 reaperturas sucesivas. Expediente marcado como Avería Crónica.';
        } else if (err.code === 'WARRANTY_WINDOW_EXPIRED' || err.status === 422) {
          this.errorMessage = err.message || 'Han transcurrido más de 48 horas desde la resolución. Debe crearse un nuevo ticket.';
        } else {
          this.errorMessage = err.message || 'Error al reabrir la incidencia. Por favor, inténtelo de nuevo.';
        }
      } finally {
        this.isSubmitting = false;
        store.setLoading(false);
      }
    },

    handleCreateNewTicket() {
      this.closeModal();
      this.$emit('create-new-ticket', this.machine);
    }
  },
  template: `
    <ModalDialog
      v-model="isOpen"
      :title="modalTitle"
      :subtitle="modalSubtitle"
      size="md"
      @close="closeModal"
    >
      <div v-if="activeIncident" class="vg-reopen-modal-content">
        <!-- =============================================================== -->
        <!-- SCENARIO A: CHRONIC INCIDENT LIMIT REACHED (EARS 9.3)           -->
        <!-- =============================================================== -->
        <div
          v-if="isChronicBlocked"
          class="vg-modal-section"
          role="alert"
          style="background-color: var(--color-error-bg); border-color: var(--color-error-border); color: var(--color-error-text); margin-bottom: var(--spacing-base);"
        >
          <div style="display: flex; align-items: flex-start; gap: var(--spacing-sm);">
            <VgIcon name="ban" size="lg" />
            <div>
              <strong style="color: var(--color-error-text); font-size: var(--font-size-body-md); font-family: var(--font-display); display: block; margin-bottom: var(--spacing-xs);">
                Expediente Bloqueado: Avería Crónica
              </strong>
              <p style="color: var(--color-error-text); font-size: var(--font-size-body-sm); margin: 0 0 var(--spacing-sm) 0; line-height: 1.4;">
                Esta máquina ha superado el límite de <strong>2 reaperturas sucesivas</strong>. Para garantizar una auditoría técnica en profundidad de la máquina, no es posible reabrirla automáticamente desde este portal.
              </p>
              <div style="font-size: var(--font-size-body-sm); font-weight: 600; color: var(--color-error-text);">
                Por favor, contacte directamente con el servicio de coordinación telefónico o de guardia.
              </div>
            </div>
          </div>

          <div style="display: flex; justify-content: flex-end; margin-top: var(--spacing-base);">
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              @click="closeModal"
            >
              Entendido
            </button>
          </div>
        </div>

        <!-- =============================================================== -->
        <!-- SCENARIO B: WARRANTY WINDOW EXPIRED (> 48h) (EARS 9.2)          -->
        <!-- =============================================================== -->
        <div
          v-else-if="!isWarrantyActive"
          class="vg-modal-section"
          role="alert"
          style="background-color: var(--color-warning-bg); border-color: var(--color-warning-border); color: var(--color-warning-text); margin-bottom: var(--spacing-base);"
        >
          <div style="display: flex; align-items: flex-start; gap: var(--spacing-sm);">
            <VgIcon name="clock" size="lg" />
            <div>
              <strong style="color: var(--color-warning-text); font-size: var(--font-size-body-md); font-family: var(--font-display); display: block; margin-bottom: var(--spacing-xs);">
                Ventana de Garantía Expirada (> 48 horas)
              </strong>
              <p style="color: var(--color-warning-text); font-size: var(--font-size-body-sm); margin: 0 0 var(--spacing-md) 0; line-height: 1.4;">
                Han transcurrido más de 48 horas desde que esta avería fue dada por resuelta. Conforme a las normas operativas (RF-09), para una nueva visita debe registrarse un <strong>nuevo parte de avería independiente</strong>.
              </p>
            </div>
          </div>

          <div style="display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--spacing-sm); margin-top: var(--spacing-md);">
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              @click="closeModal"
            >
              Cerrar
            </button>
            <button
              type="button"
              class="vg-btn vg-btn-primary"
              @click="handleCreateNewTicket"
            >
              Abrir nuevo reporte de avería
            </button>
          </div>
        </div>

        <!-- =============================================================== -->
        <!-- SCENARIO C: ACTIVE WARRANTY WINDOW (< 48h) - REOPEN FORM        -->
        <!-- =============================================================== -->
        <form v-else @submit.prevent="handleReopenSubmit">
          <!-- Active Warranty Information Banner -->
          <div
            class="vg-inline-note"
            style="background-color: var(--color-success-bg); border-color: var(--color-success-border); color: var(--color-success-text); padding: var(--spacing-md) var(--spacing-base); margin-bottom: var(--spacing-base); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--spacing-md);"
          >
            <div>
              <div style="display: flex; align-items: center; flex-wrap: wrap; gap: var(--spacing-sm);">
                <VgIcon name="check-circle" size="md" />
                <span style="color: var(--color-success-text); font-weight: 700; font-size: var(--font-size-body-sm);">
                  Garantía de 48h Activa
                </span>
                <IncidentBadge
                  :value="resolvedStatus"
                  type="status"
                  size="sm"
                />
              </div>
              <div style="font-size: var(--font-size-caption); color: var(--color-success-text); margin-top: var(--spacing-xs);">
                La máquina fue reparada recientemente. Quedan aprox. <strong>{{ remainingWarrantyHours }} horas</strong> de ventana de garantía.
              </div>
            </div>

            <div style="text-align: right; font-family: monospace; font-size: var(--font-size-caption); color: var(--color-success-text); font-weight: 600;">
              Ticket #{{ ticketCode }}
            </div>
          </div>

          <p style="font-family: var(--font-body); font-size: var(--font-size-body-sm); color: var(--color-ink-secondary); margin-bottom: var(--spacing-base); line-height: 1.4;">
            Al reabrir la incidencia, el ticket pasará de inmediato a estado <strong>REABIERTA</strong>, se desasignará automáticamente al técnico previo para una nueva revisión objetiva y se elevará con prioridad urgente a coordinación (RF-09).
          </p>

          <!-- Reason field (Mandatory) -->
          <div style="margin-bottom: var(--spacing-base);">
            <label
              for="reopen-reason-input"
              style="display: block; font-family: var(--font-body); font-size: var(--font-size-body-sm); font-weight: 600; color: var(--color-ink-secondary); margin-bottom: var(--spacing-xs);"
            >
              ¿Por qué motivo persiste o se reproduce el fallo? <span style="color: var(--color-error-text);">*</span>
            </label>
            <textarea
              id="reopen-reason-input"
              v-model="reason"
              class="vg-textarea"
              placeholder="Explica qué síntoma sigue ocurriendo tras la reparación (ej: el técnico cambió la sonda pero la temperatura sigue subiendo a +10ºC)..."
              rows="4"
              required
              :disabled="isSubmitting"
            ></textarea>
          </div>

          <!-- Error Alert -->
          <div
            v-if="errorMessage"
            class="vg-inline-note"
            style="background-color: var(--color-error-bg); border-color: var(--color-error-border); color: var(--color-error-text); font-size: var(--font-size-body-sm); margin-bottom: var(--spacing-base);"
            role="alert"
          >
            {{ errorMessage }}
          </div>

          <!-- Actions -->
          <div style="display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--spacing-sm); border-top: 1px solid var(--color-hairline); padding-top: var(--spacing-base);">
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              @click="closeModal"
              :disabled="isSubmitting"
            >
              Cancelar
            </button>
            <button
              type="submit"
              class="vg-btn vg-btn-primary"
              :disabled="isSubmitting || !reason.trim()"
            >
              <VgIcon name="refresh-cw" size="sm" />
              <span v-if="!isSubmitting">Confirmar reapertura en garantía</span>
              <span v-else>Reabriendo ticket...</span>
            </button>
          </div>
        </form>
      </div>
    </ModalDialog>
  `
};

export default ReopenTicketModal;
