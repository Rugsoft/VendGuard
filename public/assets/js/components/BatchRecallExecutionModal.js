/**
 * VendGuard - BatchRecallExecutionModal Component (BatchRecallExecutionModal.js)
 *
 * Retirada sanitaria de lotes en línea (Módulo 41, RF-03 a RF-06, Q1=A, C3,
 * QA-1, QA-2, QA-6, Art. II, Art. V.1, Art. V.4 y Art. V.5).
 *
 * Reutilizable por Reponedor, Técnico SAT (respaldo) y Coordinación:
 *  - `machine`: retirada unificada de todas las campañas pendientes con
 *    `campaign_allocations[]` (0..500 unidades por campaña).
 *  - `van`: retirada `VAN_STOCK` de la furgoneta del reponedor.
 *
 * El cliente nunca envía importes ni costes: el servidor calcula la pérdida
 * y la imprime solo en el circuito interno de Coordinación (Art. V.4).
 *
 * Dogma Vanilla: Vue 3 ESM nativo, sin bundlers ni dependencias externas.
 */

import { api } from '../api.js';
import { ModalDialog } from './ModalDialog.js';

/** Art. V.5 / RNF-05: la fotografía de evidencia no puede superar 5 MB. */
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_ALLOCATED_UNITS = 500;
const MAX_VAN_UNITS = 100000;
const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const DISPOSAL_OPTIONS = [
  { value: 'ON_SITE_ORGANIC_SEALED', label: 'Destrucción in situ en contenedor sellado' },
  { value: 'RETURN_TO_CENTRAL_BIOHAZARD', label: 'Retirada precintada a base central' },
  { value: 'AUTHORIZED_WASTE_MANAGER', label: 'Entrega a gestor autorizado de residuos' }
];

export const BatchRecallExecutionModal = {
  name: 'BatchRecallExecutionModal',
  components: { ModalDialog },
  props: {
    modelValue: { type: Boolean, default: false },
    /** 'machine' (retirada unificada) | 'van' (VAN_STOCK) */
    mode: { type: String, default: 'machine' },
    machine: { type: Object, default: null },
    target: { type: Object, default: null },
    /** Objetivos PENDING de la máquina, una entrada por campaña. */
    targets: { type: Array, default: () => [] },
    /** RESTOCKER | TECHNICIAN | COORDINATOR */
    userRole: { type: String, default: 'RESTOCKER' },
    /** Obligatorio cuando ejecuta Coordinación (RF-04, BatchRecallValidator). */
    executorUserId: { type: [Number, String], default: null },
    /** Evidencia ya subida (flujos sin uploader propio del rol). */
    photoReference: { type: String, default: '' },
    /**
     * Subida de la foto. Por defecto usa el canal del reponedor; las vistas
     * pueden inyectar otro uploader autorizado. Sin uploader se exige
     * `photoReference`.
     */
    photoUploader: { type: Function, default: null },
    /**
     * Respaldo SAT: sin objetivos precargados, el servidor resuelve la
     * campaña única pendiente a partir de `discarded_units_count`.
     */
    allowSingleCampaignFallback: { type: Boolean, default: false }
  },
  emits: ['update:modelValue', 'close', 'completed'],
  data() {
    return {
      allocations: {},
      emptyMachineConfirmed: false,
      emptyStockConfirmed: false,
      cabinTempInput: '',
      restoredTempInput: '',
      withdrawnUnitsInput: '',
      discardedUnitsInput: '',
      disposalMethod: 'ON_SITE_ORGANIC_SEALED',
      sanitaryNotes: '',
      photoFile: null,
      photoName: '',
      photoError: '',
      errorMessage: '',
      isSubmitting: false,
      isOnline: true,
      result: null
    };
  },
  computed: {
    isMachine() {
      return this.mode === 'machine';
    },
    isVan() {
      return this.mode === 'van';
    },
    isCoordinator() {
      return this.userRole === 'COORDINATOR';
    },
    isRestocker() {
      return this.userRole === 'RESTOCKER';
    },
    modalTitle() {
      if (this.isVan) return 'Retirada sanitaria de furgoneta';
      return this.usesSingleCampaignFallback
        ? 'Retirada de lote (respaldo SAT)'
        : 'Retirada sanitaria unificada';
    },
    modalSubtitle() {
      if (this.isVan) {
        return `${this.vanRecallCode} · ${this.vanBatchLabel}`;
      }
      const code = this.machine?.code || this.machine?.machine_code || this.machine?.id || '';
      const count = this.pendingCampaignCount;
      const label = count === 1 ? 'campaña pendiente' : 'campañas pendientes';
      const resolvedByServer = this.usesSingleCampaignFallback
        ? ' (la resolverá el servidor)'
        : '';
      return `${code} · ${count} ${label}${resolvedByServer}`;
    },
    vanRecallCode() {
      return this.target?.campaign?.recall_code || this.target?.recall_code || 'Campaña';
    },
    vanBatchCode() {
      return this.target?.campaign?.batch_code || this.target?.batch_code || '';
    },
    vanBatchLabel() {
      return this.vanBatchCode ? `lote ${this.vanBatchCode}` : 'lote afectado';
    },
    pendingCampaignCount() {
      if (this.usesSingleCampaignFallback) return 1;
      return this.normalizedTargets.length;
    },
    machineCode() {
      return this.machine?.code || this.machine?.machine_code || '';
    },
    normalizedTargets() {
      if (!this.isMachine) return [];
      return (this.targets || []).filter((row) => {
        const status = String(row?.status || 'PENDING').toUpperCase();
        return status === 'PENDING' || status === 'IN_PROGRESS';
      });
    },
    allocationRows() {
      return this.normalizedTargets.map((row) => {
        const campaignId = Number(row.campaign_id ?? row.campaignId ?? 0);
        const raw = this.allocations[String(campaignId)];
        const units = raw === undefined || raw === null || raw === '' ? '' : String(raw);
        return {
          ...row,
          campaignId,
          units,
          recallCode: row.recall_code || row.recallCode || `Campaña ${campaignId}`,
          batchCode: row.batch_code || row.batchCode || '—',
          productName: row.product_name || row.productName || '—',
          estimatedUnits: Number(row.estimated_affected_units ?? row.estimatedUnits ?? 0)
        };
      });
    },
    allocationTotal() {
      return this.allocationRows.reduce((sum, row) => {
        const value = Number(String(row.units).replace(',', '.'));
        return sum + (Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0);
      }, 0);
    },
    usesSingleCampaignFallback() {
      return this.isMachine
        && this.normalizedTargets.length === 0
        && this.allowSingleCampaignFallback === true;
    },
    effectiveTotal() {
      if (this.usesSingleCampaignFallback) {
        const value = Number(String(this.discardedUnitsInput ?? '').replace(',', '.').trim());
        return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
      }
      return this.allocationTotal;
    },
    targetQuantityLabel() {
      const qty = Number(this.target?.detected_qty ?? this.target?.quantity_detected ?? 0);
      return `${Number.isFinite(qty) ? qty : 0} ud. detectadas`;
    },
    notesLength() {
      return this.sanitaryNotes.trim().length;
    },
    notesBlocks() {
      const tokens = this.sanitaryNotes.trim().match(/[a-záéíóúñ0-9]{3,}/gi);
      return tokens ? new Set(tokens.map((token) => token.toLowerCase())).size : 0;
    },
    notesValid() {
      return this.notesLength >= 20 && this.notesLength <= 1000 && this.notesBlocks >= 3;
    },
    hasPhotoEvidence() {
      return this.photoFile !== null || String(this.photoReference || '').trim().length >= 5;
    },
    effectiveUploader() {
      if (typeof this.photoUploader === 'function') return this.photoUploader;
      if (this.isRestocker) {
        return (file, name) => api.restocker.uploadVisitPhoto(file, name);
      }
      return null;
    },
    canSubmit() {
      return !this.isSubmitting && this.validateBeforeSubmit() === '';
    },
    submitLabel() {
      return this.isVan ? 'Registrar retirada de furgoneta' : 'Registrar retirada unificada';
    },
    disposalOptions() {
      return DISPOSAL_OPTIONS;
    }
  },
  watch: {
    modelValue(open) {
      if (open) {
        this.syncConnectivity();
        this.errorMessage = '';
        this.result = null;
        this.photoError = '';
      }
    }
  },
  mounted() {
    this.syncConnectivity();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this._onlineHandler = () => this.syncConnectivity();
      this._offlineHandler = () => this.syncConnectivity();
      window.addEventListener('online', this._onlineHandler);
      window.addEventListener('offline', this._offlineHandler);
    }
  },
  beforeUnmount() {
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('online', this._onlineHandler);
      window.removeEventListener('offline', this._offlineHandler);
    }
  },
  methods: {
    syncConnectivity() {
      this.isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
      return this.isOnline;
    },
    parseDecimal(value) {
      const parsed = Number(String(value ?? '').replace(',', '.').trim());
      return Number.isFinite(parsed) ? parsed : null;
    },
    handlePhotoChange(event) {
      const file = event?.target?.files?.[0] ?? null;
      this.photoError = '';
      if (!file) {
        this.photoFile = null;
        this.photoName = '';
        return;
      }
      if (!ALLOWED_PHOTO_TYPES.includes(String(file.type || '').toLowerCase())) {
        this.photoFile = null;
        this.photoName = '';
        this.photoError = 'La evidencia debe ser una imagen JPG, PNG o WebP.';
        return;
      }
      if (Number(file.size) > MAX_PHOTO_BYTES) {
        this.photoFile = null;
        this.photoName = '';
        this.photoError = 'La fotografía supera el límite de 5 MB (Art. V.5 / RNF-05).';
        return;
      }
      this.photoFile = file;
      this.photoName = file.name || 'evidencia';
    },
    clearPhoto() {
      this.photoFile = null;
      this.photoName = '';
      this.photoError = '';
    },
    validateBeforeSubmit() {
      if (!this.isOnline) {
        return 'Sin conexión: la retirada sanitaria exige operación en línea (C3). Reintente al recuperar la cobertura.';
      }
      if (this.isCoordinator && !this.executorUserId) {
        return 'Selecciona el ejecutor de la retirada antes de continuar.';
      }
      if (this.isMachine) {
        if (!this.machine) {
          return 'No hay una máquina seleccionada para la retirada.';
        }
        if (this.normalizedTargets.length === 0 && !this.usesSingleCampaignFallback) {
          return 'No hay campañas pendientes de retirada en esta máquina.';
        }
        if (this.usesSingleCampaignFallback) {
          const raw = String(this.discardedUnitsInput ?? '').trim();
          if (raw === '') {
            return 'Indica las unidades retiradas de la campaña pendiente (0 si no quedan).';
          }
          const units = Number(raw.replace(',', '.'));
          if (!Number.isInteger(units) || units < 0 || units > MAX_ALLOCATED_UNITS) {
            return `Las unidades retiradas deben ser un entero entre 0 y ${MAX_ALLOCATED_UNITS}.`;
          }
        } else {
          for (const row of this.allocationRows) {
            if (row.units === '') {
              return `Indica las unidades retiradas de la campaña ${row.recallCode} (0 si no quedan).`;
            }
            const units = Number(String(row.units).replace(',', '.'));
            if (!Number.isInteger(units) || units < 0 || units > MAX_ALLOCATED_UNITS) {
              return `Las unidades de ${row.recallCode} deben ser un entero entre 0 y ${MAX_ALLOCATED_UNITS}.`;
            }
          }
        }
        if (this.effectiveTotal > MAX_ALLOCATED_UNITS) {
          return `El total retirado no puede superar ${MAX_ALLOCATED_UNITS} unidades.`;
        }
        if (this.effectiveTotal === 0) {
          if (!this.emptyMachineConfirmed) {
            return 'Confirma que la máquina no conserva unidades del lote antes de cerrar la retirada.';
          }
        } else {
          const cabin = this.parseDecimal(this.cabinTempInput);
          const restored = this.parseDecimal(this.restoredTempInput);
          if (cabin === null || restored === null) {
            return 'Registra la temperatura de cabina y la temperatura estabilizada tras restaurar el servicio.';
          }
          if (this.disposalMethod === 'NOT_APPLICABLE_EMPTY') {
            return 'Selecciona el destino real de las unidades retiradas.';
          }
        }
      }
      if (this.isVan) {
        if (!this.target) {
          return 'No hay un objetivo de furgoneta seleccionado.';
        }
        const withdrawnRaw = String(this.withdrawnUnitsInput ?? '').trim();
        if (withdrawnRaw === '') {
          return 'Indica las unidades retiradas de la furgoneta (0 si está vacía).';
        }
        const withdrawn = Number(withdrawnRaw.replace(',', '.'));
        if (!Number.isInteger(withdrawn) || withdrawn < 0 || withdrawn > MAX_VAN_UNITS) {
          return `Las unidades retiradas deben ser un entero entre 0 y ${MAX_VAN_UNITS}.`;
        }
        if (withdrawn === 0 && !this.emptyStockConfirmed) {
          return 'Confirma expresamente que la furgoneta no conserva stock del lote.';
        }
      }
      if (!this.notesValid) {
        return 'Las notas sanitarias requieren entre 20 y 1.000 caracteres y al menos tres bloques de texto (QA-2).';
      }
      if (!this.hasPhotoEvidence) {
        return 'Adjunta la fotografía de evidencia (≤ 5 MB) antes de registrar la retirada.';
      }
      return '';
    },
    buildPayload() {
      const payload = {
        disposal_method: this.disposalMethod,
        sanitary_notes: this.sanitaryNotes.trim()
      };
      if (this.isCoordinator) {
        payload.executor_user_id = Number(this.executorUserId);
      }
      if (this.isMachine) {
        payload.empty_machine_confirmed = this.emptyMachineConfirmed;
        if (this.usesSingleCampaignFallback) {
          // Respaldo SAT: el servidor resuelve la única campaña pendiente y
          // rechaza el envío si hay varias (no se inventan repartos).
          payload.discarded_units_count = Number(String(this.discardedUnitsInput).replace(',', '.'));
        } else {
          payload.campaign_allocations = this.allocationRows.map((row) => ({
            campaign_id: row.campaignId,
            units: Number(String(row.units).replace(',', '.'))
          }));
        }
        if (this.effectiveTotal > 0) {
          payload.cabin_temp_at_removal = this.parseDecimal(this.cabinTempInput);
          payload.restored_stabilized_temp_c = this.parseDecimal(this.restoredTempInput);
        } else {
          payload.disposal_method = 'NOT_APPLICABLE_EMPTY';
        }
      } else {
        const withdrawn = Number(this.withdrawnUnitsInput);
        payload.withdrawn_units_count = withdrawn;
        payload.empty_stock_confirmed = this.emptyStockConfirmed;
        if (withdrawn === 0) {
          payload.disposal_method = 'NOT_APPLICABLE_EMPTY';
        }
      }
      return payload;
    },
    async resolveEvidenceUrl() {
      const reference = String(this.photoReference || '').trim();
      if (reference) return reference;
      const uploader = this.effectiveUploader;
      if (typeof uploader !== 'function' || !this.photoFile) return '';
      const response = await uploader(this.photoFile, this.photoFile.name);
      const body = response?.data ?? response ?? {};
      return String(body.photo_evidence_url || body.url || '').trim();
    },
    executeRequest(payload) {
      if (this.isVan) {
        const targetId = this.target?.id;
        if (this.isCoordinator) return api.coordinator.executeBatchRecallVanTarget(targetId, payload);
        return api.restocker.executeBatchRecallVanTarget(targetId, payload);
      }
      const machineId = this.machine?.id;
      if (this.isCoordinator) return api.coordinator.executeBatchRecallMachine(machineId, payload);
      if (this.userRole === 'TECHNICIAN') return api.technician.executeBatchRecallMachine(machineId, payload);
      return api.restocker.executeBatchRecallMachine(machineId, payload);
    },
    async submit() {
      this.errorMessage = '';
      const validation = this.validateBeforeSubmit();
      if (validation !== '') {
        this.errorMessage = validation;
        return;
      }
      this.isSubmitting = true;
      try {
        const payload = this.buildPayload();
        const evidenceUrl = await this.resolveEvidenceUrl();
        if (evidenceUrl.length < 5) {
          this.errorMessage = 'No se pudo obtener la URL de la fotografía de evidencia.';
          return;
        }
        payload.evidence_photo_url = evidenceUrl;
        const response = await this.executeRequest(payload);
        this.result = response?.data ?? response ?? {};
        this.$emit('completed', this.result);
        this.$emit('update:modelValue', false);
      } catch (error) {
        this.errorMessage = error?.data?.error?.message
          || error?.data?.message
          || error?.message
          || 'No se pudo registrar la retirada sanitaria.';
      } finally {
        this.isSubmitting = false;
      }
    },
    close() {
      this.$emit('update:modelValue', false);
      this.$emit('close');
    },
    formatUnits(value) {
      return new Intl.NumberFormat('es-ES').format(Number(value) || 0);
    }
  },
  template: `
    <ModalDialog
      :model-value="modelValue"
      :title="modalTitle"
      :subtitle="modalSubtitle"
      size="lg"
      @update:model-value="close"
    >
      <div data-testid="batch-recall-execution-modal" class="batch-recall-execution">
        <div v-if="!isOnline" class="batch-recall-offline" role="alert" data-testid="batch-recall-offline">
          <strong>Sin conexión.</strong> La retirada sanitaria exige operación en línea (C3) para
          garantizar la trazabilidad APPCC. Recupere la cobertura y reintente.
        </div>

        <div v-if="result" class="batch-recall-result" data-testid="batch-recall-result">
          <h4>Retirada registrada</h4>
          <p v-if="result.spoilage_record?.record_code">
            Acta APPCC emitida: <strong>{{ result.spoilage_record.record_code }}</strong>
          </p>
          <p v-if="result.targets?.length">
            {{ result.targets.length }} objetivo(s) resueltos en esta operación.
          </p>
        </div>

        <template v-else>
          <section v-if="isMachine" class="batch-recall-section">
            <h4>Reparto por campaña</h4>
            <p class="batch-recall-hint">
              Retirada unificada (Q1=A): declare las unidades retiradas de cada campaña pendiente.
              El total debe coincidir con lo retirado físicamente de la máquina.
            </p>
            <div
              v-for="row in allocationRows"
              :key="row.campaignId"
              class="batch-recall-allocation"
              data-testid="batch-recall-allocation"
            >
              <div class="batch-recall-allocation__info">
                <strong>{{ row.recallCode }}</strong>
                <span>{{ row.productName }} · lote {{ row.batchCode }}</span>
                <small>Detectadas: {{ formatUnits(row.estimatedUnits) }} ud.</small>
              </div>
              <label class="batch-recall-allocation__field">
                <span>Unidades retiradas</span>
                <input
                  type="number"
                  min="0"
                  :max="500"
                  step="1"
                  inputmode="numeric"
                  v-model="allocations[String(row.campaignId)]"
                  data-testid="batch-recall-allocation-units"
                />
              </label>
            </div>
            <div
              v-if="usesSingleCampaignFallback"
              data-testid="batch-recall-single-campaign"
              style="border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 8px 10px; margin-top: 8px;"
            >
              <p style="font-size: 11px; color: var(--color-ink-muted); margin: 0 0 6px 0;">
                Respaldo SAT: el servidor resolverá la campaña única pendiente. Si hay varias
                campañas activas, la retirada se rechazará y deberá ejecutarla el Reponedor.
              </p>
              <label class="batch-recall-field">
                <span>Unidades retiradas de la campaña</span>
                <input
                  type="number"
                  min="0"
                  max="500"
                  step="1"
                  inputmode="numeric"
                  v-model="discardedUnitsInput"
                  data-testid="batch-recall-single-campaign-units"
                />
              </label>
            </div>
            <p class="batch-recall-total">
              Total retirado: <strong>{{ formatUnits(effectiveTotal) }} ud.</strong>
            </p>
          </section>

          <section v-if="isVan" class="batch-recall-section">
            <h4>Furgoneta · {{ vanRecallCode }}</h4>
            <p class="batch-recall-hint">
              {{ targetQuantityLabel }} del {{ vanBatchLabel }}.
              La retirada deja el stock de la furgoneta a cero.
            </p>
            <p v-if="isCoordinator && target?.restocker_name_snapshot" class="batch-recall-hint" data-testid="batch-recall-van-executor">
              Ejecutor: {{ target.restocker_name_snapshot }} (reponedor titular).
            </p>
            <label class="batch-recall-field">
              <span>Unidades retiradas</span>
              <input
                type="number"
                min="0"
                step="1"
                inputmode="numeric"
                v-model="withdrawnUnitsInput"
                data-testid="batch-recall-van-units"
              />
            </label>
          </section>

          <section class="batch-recall-section">
            <h4>Destino y lecturas térmicas</h4>

            <template v-if="isMachine && effectiveTotal === 0">
              <label class="batch-recall-check">
                <input type="checkbox" v-model="emptyMachineConfirmed" data-testid="batch-recall-empty-machine" />
                <span>Confirmo que la máquina no conserva unidades del lote afectado.</span>
              </label>
            </template>

            <template v-if="isVan">
              <label class="batch-recall-check">
                <input type="checkbox" v-model="emptyStockConfirmed" data-testid="batch-recall-empty-van" />
                <span>Confirmo que la furgoneta no conserva stock del lote afectado.</span>
              </label>
            </template>

            <template v-if="!isVan && effectiveTotal > 0">
              <div class="batch-recall-grid">
                <label class="batch-recall-field">
                  <span>Temperatura de cabina (°C)</span>
                  <input type="text" inputmode="decimal" v-model="cabinTempInput" placeholder="4,0" />
                </label>
                <label class="batch-recall-field">
                  <span>Temperatura estabilizada tras restaurar (°C)</span>
                  <input type="text" inputmode="decimal" v-model="restoredTempInput" placeholder="3,5" />
                </label>
              </div>
              <label class="batch-recall-field">
                <span>Destino de las unidades retiradas</span>
                <select v-model="disposalMethod" data-testid="batch-recall-disposal">
                  <option v-for="option in disposalOptions" :key="option.value" :value="option.value">
                    {{ option.label }}
                  </option>
                </select>
              </label>
            </template>
          </section>

          <section class="batch-recall-section">
            <h4>Notas sanitarias y evidencia</h4>
            <label class="batch-recall-field">
              <span>Notas sanitarias (mínimo 20 caracteres)</span>
              <textarea
                rows="4"
                maxlength="1000"
                v-model="sanitaryNotes"
                placeholder="Detalle la retirada, el precinto y la verificación del lote..."
                data-testid="batch-recall-notes"
              ></textarea>
              <small>{{ notesLength }} caracteres · {{ notesBlocks }} bloques de texto</small>
            </label>

            <p class="batch-recall-privacy" data-testid="batch-recall-privacy-notice">
              Aviso Art. V.4 (QA-2): las notas se imprimirán en el Acta Oficial A4 / Informe Consolidado A4
              sin importes. No incluya importes económicos, teléfonos personales ni notas internas:
              estos datos no forman parte del expediente sanitario.
            </p>

            <label class="batch-recall-field">
              <span>Fotografía de evidencia (JPG, PNG o WebP · máximo 5 MB)</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" @change="handlePhotoChange" />
            </label>
            <p v-if="photoName" class="batch-recall-hint">
              Adjunto: {{ photoName }} · <button type="button" class="batch-recall-link" @click="clearPhoto">Quitar</button>
            </p>
            <p v-if="photoError" class="batch-recall-error" role="alert">{{ photoError }}</p>
            <p v-if="photoReference && !photoFile" class="batch-recall-hint">
              Evidencia ya subida: {{ photoReference }}
            </p>
            <p v-if="!effectiveUploader && !photoReference" class="batch-recall-hint">
              Este aviso no trae fotografía de evidencia y este rol no puede subirla.
              Solicita la retirada al Reponedor (Art. V.5).
            </p>
          </section>

          <p v-if="errorMessage" class="batch-recall-error" role="alert" data-testid="batch-recall-error">
            {{ errorMessage }}
          </p>
        </template>
      </div>

      <template #footer>
        <button type="button" class="vg-btn vg-btn--ghost" @click="close">Cerrar</button>
        <button
          v-if="!result"
          type="button"
          class="vg-btn vg-btn--primary"
          :disabled="isSubmitting || !canSubmit"
          data-testid="batch-recall-submit"
          @click="submit"
        >
          {{ isSubmitting ? 'Registrando…' : submitLabel }}
        </button>
      </template>
    </ModalDialog>
  `
};

export default BatchRecallExecutionModal;
