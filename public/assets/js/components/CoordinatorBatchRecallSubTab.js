/**
 * VendGuard - CoordinatorBatchRecallSubTab (CoordinatorBatchRecallSubTab.js)
 *
 * Consola de Coordinación para la retirada sanitaria transversal de lotes
 * (Módulo 41, RF-02, RF-04.2, RF-07.1, RF-07.2, RNF-03, Q2, Art. IV,
 * Art. V.1 y Art. V.4).
 *
 * Qué resuelve:
 * 1. Cuatro KPIs globales que no dependen de los filtros de la tabla.
 * 2. Asistente de doble radar: producto + lote, preview sin mutaciones y
 *    activación atómica con motivo sanitario y referencias opcionales.
 * 3. Tabla filtrable de campañas con estado, objetivos pendientes y fechas.
 * 4. Detalle con máquinas y furgonetas/órdenes, ejecución unificada del
 *    Reponedor/Técnico designado, depuración de la línea M33 (Q2=A), cierre,
 *    anulación por falsa alarma, Informe A4 sin importes y CSV UTF-8 BOM.
 *
 * Dogma Vanilla: Vue 3 ESM nativo, sin bundlers ni dependencias externas.
 * Dualismo Lingüístico: código en inglés, UI y mensajes en castellano.
 */

import { api } from '../api.js';
import { ModalDialog } from './ModalDialog.js';
import { BatchRecallExecutionModal } from './BatchRecallExecutionModal.js';
import { BatchRecallReportModal } from './BatchRecallReportModal.js';
import { VgIcon } from './VgIcon.js';

const STATUS_OPTIONS = [
  { value: '', label: 'Todos' },
  { value: 'ACTIVE', label: 'Activa' },
  { value: 'CLOSED', label: 'Cerrada' },
  { value: 'CANCELLED', label: 'Anulada' }
];

const EMPTY_FILTERS = Object.freeze({
  status: '',
  search: '',
  batch_code: '',
  date_from: '',
  date_to: ''
});

const EMPTY_KPIS = Object.freeze({
  active_campaigns: 0,
  quarantined_machines: 0,
  pending_van_targets: 0,
  total_estimated_loss_eur: 0
});

const EMPTY_PREVIEW_FORM = Object.freeze({ product_id: '', batch_code: '' });
const EMPTY_ACTIVATION_FORM = Object.freeze({
  alert_reason: '',
  supplier_reference: '',
  external_authority_ref: ''
});

function unwrap(response) {
  const payload = response && typeof response === 'object' && 'data' in response
    ? response.data
    : response;
  return payload && typeof payload === 'object' ? payload : {};
}

function listFrom(response, keys = []) {
  const payload = unwrap(response);
  if (Array.isArray(payload)) return payload;
  for (const key of keys) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  return [];
}

function realLength(value) {
  return String(value ?? '').trim().length;
}

function alphanumericBlocks(value) {
  const tokens = String(value ?? '').trim().match(/[a-záéíóúñ0-9]{3,}/gi);
  return tokens ? new Set(tokens.map((token) => token.toLowerCase())).size : 0;
}

function reasonValid(value, min, max) {
  const length = realLength(value);
  return length >= min && length <= max && alphanumericBlocks(value) >= 3;
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('es-ES');
}

function formatMoney(value) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(Number(value) || 0);
}

export const CoordinatorBatchRecallSubTab = {
  name: 'CoordinatorBatchRecallSubTab',
  components: { ModalDialog, BatchRecallExecutionModal, BatchRecallReportModal, VgIcon },
  data() {
    return {
      filters: { ...EMPTY_FILTERS },
      campaigns: [],
      kpis: { ...EMPTY_KPIS },
      isLoading: false,
      errorMessage: '',
      successMessage: '',

      products: [],
      users: [],
      previewForm: { ...EMPTY_PREVIEW_FORM },
      activationForm: { ...EMPTY_ACTIVATION_FORM },
      preview: null,
      isPreviewing: false,
      isActivating: false,

      detail: null,
      showDetailModal: false,
      isLoadingDetail: false,
      selectedExecutorId: '',

      showPurgeModal: false,
      purgeTarget: null,
      purgeReason: '',
      purgeError: '',
      isPurging: false,

      showCloseModal: false,
      closeNotes: '',
      closeError: '',
      isClosing: false,

      showCancelModal: false,
      cancelReason: '',
      cancelError: '',
      isCancelling: false,

      showExecutionModal: false,
      executionMode: 'machine',
      executionMachine: null,
      executionTargets: [],
      executionVanTarget: null,
      executionExecutorId: '',

      showReportModal: false,
      reportCampaignId: null
    };
  },
  computed: {
    statusOptions() {
      return STATUS_OPTIONS;
    },
    kpiCards() {
      return [
        {
          testid: 'batch-recall-kpi-active',
          label: 'Campañas activas',
          value: Number(this.kpis.active_campaigns || 0),
          vgIcon: 'alert-triangle'
        },
        {
          testid: 'batch-recall-kpi-machines',
          label: 'Máquinas en cuarentena',
          value: Number(this.kpis.quarantined_machines || 0),
          vgIcon: 'lock'
        },
        {
          testid: 'batch-recall-kpi-vans',
          label: 'Furgonetas / órdenes pendientes',
          value: Number(this.kpis.pending_van_targets || 0),
          vgIcon: 'truck'
        },
        {
          testid: 'batch-recall-kpi-loss',
          label: 'Pérdida estimada',
          value: formatMoney(this.kpis.total_estimated_loss_eur),
          vgIcon: 'coins'
        }
      ];
    },
    previewSummary() {
      return this.preview?.summary ?? {};
    },
    previewMachines() {
      return Array.isArray(this.preview?.machines) ? this.preview.machines : [];
    },
    previewVanStocks() {
      return Array.isArray(this.preview?.van_stocks) ? this.preview.van_stocks : [];
    },
    previewOrderItems() {
      return Array.isArray(this.preview?.loading_order_items) ? this.preview.loading_order_items : [];
    },
    previewAlreadyActive() {
      return this.preview?.already_active === true;
    },
    alertReasonLength() {
      return realLength(this.activationForm.alert_reason);
    },
    alertReasonValid() {
      return reasonValid(this.activationForm.alert_reason, 20, 1000);
    },
    canPreview() {
      return !this.isPreviewing
        && Number(this.previewForm.product_id) > 0
        && String(this.previewForm.batch_code || '').trim().length > 0;
    },
    canActivate() {
      return this.preview !== null
        && !this.previewAlreadyActive
        && !this.isActivating
        && this.alertReasonValid;
    },
    detailCampaign() {
      return this.detail?.campaign ?? null;
    },
    machineTargets() {
      return Array.isArray(this.detail?.machine_targets) ? this.detail.machine_targets : [];
    },
    vanTargets() {
      return Array.isArray(this.detail?.van_targets) ? this.detail.van_targets : [];
    },
    pendingMachineTargets() {
      return this.machineTargets.filter((target) => target.status === 'PENDING');
    },
    pendingVanTargets() {
      return this.vanTargets.filter((target) => target.status === 'PENDING');
    },
    pendingVanStockTargets() {
      return this.pendingVanTargets.filter((target) => target.target_type === 'VAN_STOCK');
    },
    purgeableTargets() {
      return this.pendingVanTargets.filter((target) => target.target_type === 'LOADING_ORDER_ITEM');
    },
    detailResolvedCount() {
      return this.machineTargets.filter((target) => target.status === 'RESOLVED').length
        + this.vanTargets.filter((target) => target.status === 'RESOLVED').length;
    },
    pendingDetailTargets() {
      return this.pendingMachineTargets.length + this.pendingVanTargets.length;
    },
    detailCanClose() {
      return this.detailCampaign?.status === 'ACTIVE' && this.pendingDetailTargets === 0;
    },
    closeBlockedReason() {
      if (this.detailCampaign?.status !== 'ACTIVE') return '';
      const pending = this.pendingDetailTargets;
      if (pending === 0) return '';
      return `Resuelve ${pending} ${pending === 1 ? 'objetivo pendiente' : 'objetivos pendientes'} antes de cerrar la campaña.`;
    },
    detailCanCancel() {
      return this.detailCampaign?.status === 'ACTIVE' && this.detailResolvedCount === 0;
    },
    executorOptions() {
      return this.executorUsers();
    },
    detailEstimatedLoss() {
      const total = [...this.machineTargets, ...this.vanTargets]
        .reduce((sum, row) => sum + Number(row.estimated_loss_eur || 0), 0);
      return formatMoney(total);
    },
    canExecuteMachine() {
      return this.pendingMachineTargets.length > 0 && Number(this.selectedExecutorId) > 0;
    },
    purgeReasonValid() {
      return reasonValid(this.purgeReason, 20, 500);
    },
    closeNotesValid() {
      return realLength(this.closeNotes) === 0 || realLength(this.closeNotes) <= 500;
    },
    cancelReasonValid() {
      return reasonValid(this.cancelReason, 20, 500);
    }
  },
  mounted() {
    this.loadAll();
  },
  methods: {
    formatDate,
    formatMoney,
    formatNumber(value) {
      return new Intl.NumberFormat('es-ES').format(Number(value) || 0);
    },
    clearMessages() {
      this.errorMessage = '';
      this.successMessage = '';
    },
    resetPreview() {
      this.preview = null;
      this.activationForm = { ...EMPTY_ACTIVATION_FORM };
    },
    async loadAll() {
      this.isLoading = true;
      this.clearMessages();
      try {
        const [campaignsResponse, productsResponse, usersResponse] = await Promise.all([
          api.coordinator.getBatchRecalls(this.activeFilters()),
          api.coordinator.getProducts({ limit: 200 }),
          api.coordinator.getUsers({ limit: 200 })
        ]);
        this.applyCampaignsResponse(campaignsResponse);
        this.products = listFrom(productsResponse, ['products', 'items']);
        this.users = listFrom(usersResponse, ['users', 'items']);
      } catch (error) {
        this.errorMessage = error?.message || 'No se pudo cargar la consola de retiradas sanitarias.';
      } finally {
        this.isLoading = false;
      }
    },
    activeFilters() {
      const params = {};
      for (const [key, value] of Object.entries(this.filters)) {
        if (String(value ?? '').trim() !== '') params[key] = String(value).trim();
      }
      return params;
    },
    applyCampaignsResponse(response) {
      const payload = unwrap(response);
      this.campaigns = Array.isArray(payload.campaigns) ? payload.campaigns : [];
      this.kpis = { ...EMPTY_KPIS, ...(payload.kpis || {}) };
    },
    async loadCampaigns() {
      this.isLoading = true;
      this.clearMessages();
      try {
        const response = await api.coordinator.getBatchRecalls(this.activeFilters());
        this.applyCampaignsResponse(response);
      } catch (error) {
        this.errorMessage = error?.message || 'No se pudieron cargar las campañas de retirada.';
      } finally {
        this.isLoading = false;
      }
    },
    resetFilters() {
      this.filters = { ...EMPTY_FILTERS };
      this.loadCampaigns();
    },
    async previewRecall() {
      if (!this.canPreview) {
        this.errorMessage = 'Selecciona un producto e indica el lote antes de previsualizar.';
        return;
      }
      this.isPreviewing = true;
      this.clearMessages();
      this.preview = null;
      try {
        const response = await api.coordinator.getBatchRecallPreview({
          product_id: Number(this.previewForm.product_id),
          batch_code: String(this.previewForm.batch_code).trim().toUpperCase()
        });
        this.preview = unwrap(response);
        if (this.previewAlreadyActive) {
          this.errorMessage = 'Este producto y lote ya tienen una campaña activa.';
        }
      } catch (error) {
        this.errorMessage = error?.message || 'No se pudo calcular el impacto de la retirada.';
      } finally {
        this.isPreviewing = false;
      }
    },
    async activateRecall() {
      if (!this.canActivate) {
        this.errorMessage = 'La activación exige un motivo sanitario de 20 a 1.000 caracteres con tres bloques de texto.';
        return;
      }
      this.isActivating = true;
      this.clearMessages();
      try {
        const response = await api.coordinator.createBatchRecall({
          product_id: Number(this.previewForm.product_id),
          batch_code: String(this.previewForm.batch_code).trim().toUpperCase(),
          alert_reason: String(this.activationForm.alert_reason).trim(),
          supplier_reference: String(this.activationForm.supplier_reference || '').trim() || null,
          external_authority_ref: String(this.activationForm.external_authority_ref || '').trim() || null
        });
        const result = unwrap(response);
        const code = result.campaign?.recall_code || 'RET';
        const activatedMessage = `Campaña ${code} activada con ${result.counts?.machine_targets ?? 0} máquina(s) y ${result.counts?.van_targets ?? 0} objetivo(s) de furgoneta.`;
        this.previewForm = { ...EMPTY_PREVIEW_FORM };
        this.resetPreview();
        await this.loadCampaigns();
        this.successMessage = activatedMessage;
      } catch (error) {
        this.errorMessage = error?.message || 'No se pudo activar la campaña de retirada.';
      } finally {
        this.isActivating = false;
      }
    },
    async openDetail(campaign) {
      const campaignId = Number(campaign?.id ?? campaign ?? 0);
      if (campaignId < 1) return;
      this.isLoadingDetail = true;
      this.showDetailModal = true;
      this.detail = null;
      this.clearMessages();
      try {
        const response = await api.coordinator.getBatchRecall(campaignId);
        this.detail = unwrap(response);
        this.selectedExecutorId = this.executorOptions[0]?.id ? String(this.executorOptions[0].id) : '';
      } catch (error) {
        this.errorMessage = error?.message || 'No se pudo cargar el detalle de la campaña.';
        this.showDetailModal = false;
      } finally {
        this.isLoadingDetail = false;
      }
    },
    closeDetail() {
      this.showDetailModal = false;
      this.detail = null;
      this.selectedExecutorId = '';
    },
    executorUsers() {
      const allowed = new Set(['RESTOCKER', 'TECHNICIAN']);
      return this.users.filter((user) => allowed.has(String(user.role || '').toUpperCase()) && user.is_active !== false);
    },
    openMachineExecution(target) {
      const machineId = Number(target?.machine_id ?? 0);
      if (machineId < 1 || !this.detailCampaign) return;
      this.executionMode = 'machine';
      this.executionVanTarget = null;
      this.executionExecutorId = String(this.selectedExecutorId || '');
      this.executionMachine = {
        id: machineId,
        code: target.machine_code_snapshot || '',
        machine_code: target.machine_code_snapshot || '',
        machine_type: 'COMBO',
        location_name: target.location_name_snapshot || ''
      };
      this.executionTargets = this.pendingMachineTargets
        .filter((row) => Number(row.machine_id) === machineId)
        .map((row) => ({
          id: row.id,
          campaign_id: row.campaign_id,
          recall_code: this.detailCampaign.recall_code,
          batch_code: this.detailCampaign.batch_code,
          product_name: this.detailCampaign.product_name_snapshot,
          estimated_affected_units: row.estimated_affected_units,
          quarantine_applied_by_recall: row.quarantine_applied_by_recall === true,
          status: row.status
        }));
      this.showExecutionModal = true;
    },
    canExecuteVan(target) {
      return target?.target_type === 'VAN_STOCK'
        && target.status === 'PENDING'
        && Number(target.restocker_id) > 0;
    },
    uploadEvidencePhoto(file, name) {
      return api.coordinator.uploadBatchRecallEvidence(file, name);
    },
    openVanExecution(target) {
      if (!this.canExecuteVan(target)) return;
      const campaign = this.detailCampaign;
      this.executionMode = 'van';
      this.executionMachine = null;
      this.executionTargets = [];
      this.executionVanTarget = {
        ...target,
        recall_code: target.recall_code || campaign?.recall_code || '',
        batch_code: target.batch_code || campaign?.batch_code || '',
        product_name: target.product_name || campaign?.product_name_snapshot || '',
        campaign: target.campaign || {
          recall_code: campaign?.recall_code || '',
          batch_code: campaign?.batch_code || '',
          product_name: campaign?.product_name_snapshot || ''
        }
      };
      this.executionExecutorId = String(target.restocker_id);
      this.showExecutionModal = true;
    },
    async handleExecutionCompleted() {
      this.showExecutionModal = false;
      this.successMessage = 'Retirada registrada y acta APPCC emitida.';
      await this.refreshOpenDetail();
    },
    openPurge(target) {
      if (target?.target_type !== 'LOADING_ORDER_ITEM' || target.status !== 'PENDING') return;
      this.purgeTarget = target;
      this.purgeReason = '';
      this.purgeError = '';
      this.showPurgeModal = true;
    },
    async submitPurge() {
      if (!this.purgeReasonValid) {
        this.purgeError = 'El motivo de depuración exige entre 20 y 500 caracteres y tres bloques de texto (Art. V.1).';
        return;
      }
      this.isPurging = true;
      this.purgeError = '';
      try {
        const response = await api.coordinator.purgeBatchRecallOrderItem(this.purgeTarget.id, {
          purge_reason: String(this.purgeReason).trim()
        });
        const result = unwrap(response);
        const purgeMessage = result.order_cancelled === true
          ? 'Línea depurada y orden de carga cancelada al no quedar líneas activas.'
          : 'Línea retirada depurada de la orden de carga.';
        this.showPurgeModal = false;
        await this.refreshOpenDetail();
        this.successMessage = purgeMessage;
      } catch (error) {
        this.purgeError = error?.message || 'No se pudo depurar la línea de la orden.';
      } finally {
        this.isPurging = false;
      }
    },
    openClose() {
      if (!this.detailCampaign || !this.detailCanClose) return;
      this.closeNotes = '';
      this.closeError = '';
      this.showCloseModal = true;
    },
    async closeCampaign() {
      if (!this.detailCampaign) return;
      if (!this.closeNotesValid) {
        this.closeError = 'Las notas de cierre no pueden superar 500 caracteres.';
        return;
      }
      this.isClosing = true;
      this.closeError = '';
      try {
        await api.coordinator.closeBatchRecall(this.detailCampaign.id, {
          closure_notes: String(this.closeNotes || '').trim() || null
        });
        this.showCloseModal = false;
        await this.refreshAfterStatusChange();
        this.successMessage = 'Campaña cerrada y expediente consolidado.';
      } catch (error) {
        this.closeError = error?.message || 'No se pudo cerrar la campaña.';
      } finally {
        this.isClosing = false;
      }
    },
    openCancel() {
      if (!this.detailCampaign) return;
      this.cancelReason = '';
      this.cancelError = '';
      this.showCancelModal = true;
    },
    async cancelCampaign() {
      if (!this.detailCampaign) return;
      if (!this.cancelReasonValid) {
        this.cancelError = 'El motivo de anulación exige entre 20 y 500 caracteres y tres bloques de texto (Art. V.1).';
        return;
      }
      this.isCancelling = true;
      this.cancelError = '';
      try {
        await api.coordinator.cancelBatchRecall(this.detailCampaign.id, {
          cancel_reason: String(this.cancelReason).trim()
        });
        this.showCancelModal = false;
        await this.refreshAfterStatusChange();
        this.successMessage = 'Campaña anulada por falsa alarma y stock restituido.';
      } catch (error) {
        this.cancelError = error?.message || 'No se pudo anular la campaña.';
      } finally {
        this.isCancelling = false;
      }
    },
    async refreshOpenDetail() {
      const campaignId = this.detailCampaign?.id;
      if (campaignId) {
        const response = await api.coordinator.getBatchRecall(campaignId);
        this.detail = unwrap(response);
      }
      await this.loadCampaigns();
    },
    async refreshAfterStatusChange() {
      this.showDetailModal = false;
      this.detail = null;
      await this.loadCampaigns();
    },
    openReport(campaign) {
      const campaignId = Number(campaign?.id ?? campaign ?? 0);
      if (campaignId < 1) return;
      this.reportCampaignId = campaignId;
      this.showReportModal = true;
    },
    async exportCsv(campaign) {
      const campaignId = Number(campaign?.id ?? campaign ?? 0);
      if (campaignId < 1) return;
      this.clearMessages();
      try {
        await api.coordinator.exportBatchRecallCsv(campaignId);
      } catch (error) {
        this.errorMessage = error?.message || 'No se pudo descargar el CSV de la retirada.';
      }
    },
    statusBadgeClass(status) {
      if (status === 'ACTIVE') return 'vg-badge vg-badge-danger';
      if (status === 'CLOSED') return 'vg-badge vg-badge-success';
      return 'vg-badge vg-badge-neutral';
    }
  },
  template: `
    <section class="vg-batch-recall-console" data-testid="coordinator-batch-recall-subtab">
      <header style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 10px; margin-bottom: 12px;">
        <div style="min-width: 0;">
          <h3 style="font-family: var(--font-display); font-size: 18px; margin: 0 0 4px 0;"><VgIcon name="alert-triangle" /> Retiradas Sanitarias de Lotes</h3>
          <p style="font-size: 12px; color: var(--color-ink-muted); margin: 0;">
            Doble radar, activación atómica y expediente APPCC sin importes expuestos a Sede (Art. V.4).
          </p>
        </div>
        <button
          type="button"
          class="vg-btn vg-btn-secondary vg-btn-sm"
          data-testid="batch-recall-refresh"
          :disabled="isLoading"
          @click="loadAll"
        >Actualizar</button>
      </header>

      <div v-if="errorMessage" class="vg-alert vg-alert-error" role="alert" data-testid="batch-recall-error" style="margin-bottom: 10px;"><VgIcon name="alert-triangle" size="sm" /> {{ errorMessage }}</div>
      <div v-if="successMessage" class="vg-alert vg-alert-info" role="status" data-testid="batch-recall-success" style="margin-bottom: 10px;"><VgIcon name="check-circle" size="sm" /> {{ successMessage }}</div>

      <div
        class="vg-batch-recall-kpis"
        data-testid="batch-recall-kpis"
        style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin-bottom: 14px;"
      >
        <article
          v-for="kpi in kpiCards"
          :key="kpi.testid"
          :data-testid="kpi.testid"
          style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px 12px; min-width: 0;"
        >
          <div style="font-size: 11px; color: var(--color-ink-muted);"><VgIcon :name="kpi.vgIcon" size="sm" /> {{ kpi.label }}</div>
          <div style="font-family: var(--font-display); font-size: 22px; font-weight: 700; margin-top: 2px; overflow-wrap: anywhere;">{{ kpi.value }}</div>
        </article>
      </div>

      <section
        style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 12px; margin-bottom: 14px;"
        data-testid="batch-recall-preview-panel"
      >
        <h4 style="font-family: var(--font-display); font-size: 14px; margin: 0 0 8px 0;">Asistente de activación</h4>
        <div style="display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end;">
          <label style="flex: 1 1 220px; min-width: 0; font-size: 11px; color: var(--color-ink-muted);">
            Producto
            <select v-model="previewForm.product_id" class="vg-select" data-testid="batch-recall-preview-product" style="width: 100%; min-height: 40px; margin-top: 3px;">
              <option value="">Selecciona un producto…</option>
              <option v-for="product in products" :key="product.id" :value="String(product.id)">
                {{ product.sku }} · {{ product.name }}
              </option>
            </select>
          </label>
          <label style="flex: 1 1 150px; min-width: 0; font-size: 11px; color: var(--color-ink-muted);">
            Lote afectado
            <input v-model="previewForm.batch_code" class="vg-input" maxlength="40" placeholder="LOTE-2026-11A" data-testid="batch-recall-preview-batch" style="width: 100%; min-height: 40px; margin-top: 3px;" />
          </label>
          <button
            type="button"
            class="vg-btn vg-btn-primary vg-btn-sm"
            data-testid="batch-recall-preview-button"
            :disabled="!canPreview"
            @click="previewRecall"
          >{{ isPreviewing ? 'Calculando…' : 'Previsualizar' }}</button>
        </div>

        <div v-if="preview" data-testid="batch-recall-preview-result" style="margin-top: 10px;">
          <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px;">
            <span class="vg-badge vg-badge-neutral">Máquinas directas: {{ formatNumber(previewSummary.machines_direct) }}</span>
            <span class="vg-badge vg-badge-neutral">Carga reciente: {{ formatNumber(previewSummary.machines_mixed) }}</span>
            <span class="vg-badge vg-badge-neutral">Furgonetas: {{ formatNumber(previewSummary.van_stocks_total) }}</span>
            <span class="vg-badge vg-badge-neutral">Líneas M33: {{ formatNumber(previewSummary.loading_order_items_total) }}</span>
            <span class="vg-badge vg-badge-danger">Unidades máquina: {{ formatNumber(previewSummary.estimated_machine_units) }}</span>
          </div>

          <div v-if="previewAlreadyActive" class="vg-alert vg-alert-error" role="alert" data-testid="batch-recall-preview-active" style="margin-bottom: 8px;">
            Ya existe una campaña activa para este producto y lote: {{ preview.existing_active_campaign?.recall_code || '—' }}.
          </div>

          <div style="display: flex; flex-wrap: wrap; gap: 8px;">
            <label style="flex: 1 1 280px; min-width: 0; font-size: 11px; color: var(--color-ink-muted);">
              Motivo sanitario (20–1.000 caracteres)
              <textarea v-model="activationForm.alert_reason" class="vg-input" rows="3" maxlength="1000" data-testid="batch-recall-alert-reason" style="width: 100%; margin-top: 3px;"></textarea>
              <small>{{ alertReasonLength }} caracteres reales.</small>
            </label>
            <label style="flex: 1 1 200px; min-width: 0; font-size: 11px; color: var(--color-ink-muted);">
              Referencia del proveedor (opcional)
              <input v-model="activationForm.supplier_reference" class="vg-input" maxlength="120" data-testid="batch-recall-supplier-reference" style="width: 100%; min-height: 40px; margin-top: 3px;" />
            </label>
            <label style="flex: 1 1 200px; min-width: 0; font-size: 11px; color: var(--color-ink-muted);">
              Referencia de autoridad (opcional)
              <input v-model="activationForm.external_authority_ref" class="vg-input" maxlength="120" data-testid="batch-recall-authority-reference" style="width: 100%; min-height: 40px; margin-top: 3px;" />
            </label>
          </div>
          <div style="margin-top: 8px;">
            <button
              type="button"
              class="vg-btn vg-btn-ghost-danger"
              data-testid="batch-recall-activate"
              :disabled="!canActivate"
              @click="activateRecall"
            ><VgIcon v-if="!isActivating" name="alert-triangle" size="sm" /> {{ isActivating ? 'Activando…' : 'Activar retirada y cuarentena' }}</button>
          </div>
        </div>
      </section>

      <section style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 12px;">
        <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: flex-end; margin-bottom: 8px;">
          <select v-model="filters.status" class="vg-select" data-testid="batch-recall-filter-status" style="flex: 0 1 160px; min-height: 38px;">
            <option v-for="option in statusOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
          <input v-model="filters.search" class="vg-input" placeholder="Código, producto o lote" data-testid="batch-recall-filter-search" style="flex: 1 1 180px; min-height: 38px;" />
          <input v-model="filters.batch_code" class="vg-input" placeholder="Lote exacto" data-testid="batch-recall-filter-batch" style="flex: 0 1 140px; min-height: 38px;" />
          <input v-model="filters.date_from" class="vg-input" type="date" data-testid="batch-recall-filter-from" style="flex: 0 1 135px; min-height: 38px;" />
          <input v-model="filters.date_to" class="vg-input" type="date" data-testid="batch-recall-filter-to" style="flex: 0 1 135px; min-height: 38px;" />
          <button type="button" class="vg-btn vg-btn-primary vg-btn-sm" data-testid="batch-recall-apply-filters" :disabled="isLoading" @click="loadCampaigns">Filtrar</button>
          <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" data-testid="batch-recall-reset-filters" :disabled="isLoading" @click="resetFilters">Limpiar</button>
        </div>

        <div data-testid="batch-recall-table-wrapper" style="overflow-x: auto; -webkit-overflow-scrolling: touch;">
          <table class="vg-table" data-testid="batch-recall-table" style="min-width: 980px; width: 100%;">
            <thead>
              <tr>
                <th>Campaña</th>
                <th>Producto / Lote</th>
                <th>Estado</th>
                <th>Objetivos pendientes</th>
                <th>Creada</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="campaign in campaigns" :key="campaign.id" :data-testid="'batch-recall-row-' + campaign.id">
                <td><strong>{{ campaign.recall_code }}</strong></td>
                <td>
                  <div>{{ campaign.product_sku_snapshot }} · {{ campaign.product_name_snapshot }}</div>
                  <small style="color: var(--color-ink-muted);">Lote {{ campaign.batch_code }}</small>
                </td>
                <td><span :class="statusBadgeClass(campaign.status)">{{ campaign.status_label || campaign.status }}</span></td>
                <td>{{ formatNumber(campaign.pending_targets_total) }}</td>
                <td>{{ formatDate(campaign.created_at) }}</td>
                <td>
                  <div style="display: flex; flex-wrap: wrap; gap: 4px;">
                    <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" :data-testid="'batch-recall-detail-' + campaign.id" @click="openDetail(campaign)">Detalle</button>
                    <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" :data-testid="'batch-recall-report-' + campaign.id" @click="openReport(campaign)">A4</button>
                    <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" :data-testid="'batch-recall-csv-' + campaign.id" @click="exportCsv(campaign)">CSV</button>
                  </div>
                </td>
              </tr>
              <tr v-if="campaigns.length === 0">
                <td colspan="6" style="text-align: center; color: var(--color-ink-muted);">Sin campañas para los filtros activos.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <ModalDialog
        v-model="showDetailModal"
        :title="detailCampaign ? ('Campaña ' + detailCampaign.recall_code) : 'Detalle de campaña'"
        :subtitle="detailCampaign ? (detailCampaign.product_name_snapshot + ' · lote ' + detailCampaign.batch_code) : ''"
        size="xl"
        @close="closeDetail"
      >
        <div v-if="isLoadingDetail" style="font-size: 13px; color: var(--color-ink-muted);">Cargando expediente…</div>
        <div v-else-if="detail" data-testid="batch-recall-detail-body">
          <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px;">
            <span :class="statusBadgeClass(detailCampaign.status)">{{ detailCampaign.status_label || detailCampaign.status }}</span>
            <span class="vg-badge vg-badge-neutral">Motivo: {{ detailCampaign.alert_reason }}</span>
            <span class="vg-badge vg-badge-neutral">Máquinas: {{ machineTargets.length }}</span>
            <span class="vg-badge vg-badge-neutral">Furgonetas/órdenes: {{ vanTargets.length }}</span>
            <span class="vg-badge vg-badge-warning">Pérdida consolidada: {{ detailEstimatedLoss }}</span>
          </div>

          <label v-if="pendingMachineTargets.length > 0" style="display: block; font-size: 11px; color: var(--color-ink-muted); margin-bottom: 8px;">
            Ejecutor designado para las máquinas (Reponedor o Técnico SAT)
            <select v-model="selectedExecutorId" class="vg-select" data-testid="batch-recall-executor" style="width: 100%; max-width: 360px; min-height: 40px; margin-top: 3px;">
              <option value="">Selecciona el ejecutor…</option>
              <option v-for="user in executorOptions" :key="user.id" :value="String(user.id)">
                {{ user.name }} · {{ user.role }}
              </option>
            </select>
          </label>

          <h4 style="font-family: var(--font-display); font-size: 13px; margin: 10px 0 5px 0;">Máquinas</h4>
          <div data-testid="batch-recall-machines-wrapper" style="overflow-x: auto;">
            <table class="vg-table" data-testid="batch-recall-machines-table" style="min-width: 760px; width: 100%;">
              <thead>
                <tr><th>Máquina</th><th>Sede</th><th>Origen</th><th>Estimadas</th><th>Retiradas</th><th>Estado</th><th>Acción</th></tr>
              </thead>
              <tbody>
                <tr v-for="target in machineTargets" :key="'machine-' + target.id">
                  <td>{{ target.machine_code_snapshot }}</td>
                  <td>{{ target.location_name_snapshot }}</td>
                  <td>{{ target.target_origin_label }}</td>
                  <td>{{ formatNumber(target.estimated_affected_units) }}</td>
                  <td>{{ formatNumber(target.discarded_units_count) }}</td>
                  <td>{{ target.status_label || target.status }}</td>
                  <td>
                    <button
                      v-if="target.status === 'PENDING'"
                      type="button"
                      class="vg-btn vg-btn-ghost-danger vg-btn-sm"
                      :data-testid="'batch-recall-execute-' + target.id"
                      :disabled="!canExecuteMachine"
                      @click="openMachineExecution(target)"
                    ><VgIcon name="alert-triangle" size="sm" /> Retirar</button>
                    <span v-else style="font-size: 11px; color: var(--color-ink-muted);">{{ target.resolved_at ? formatDate(target.resolved_at) : '—' }}</span>
                  </td>
                </tr>
                <tr v-if="machineTargets.length === 0"><td colspan="7" style="text-align: center; color: var(--color-ink-muted);">Sin máquinas afectadas.</td></tr>
              </tbody>
            </table>
          </div>

          <h4 style="font-family: var(--font-display); font-size: 13px; margin: 12px 0 5px 0;">Furgonetas y órdenes de carga</h4>
          <div data-testid="batch-recall-vans-wrapper" style="overflow-x: auto;">
            <table class="vg-table" data-testid="batch-recall-vans-table" style="min-width: 760px; width: 100%;">
              <thead>
                <tr><th>Tipo</th><th>Reponedor / Orden</th><th>Detectadas</th><th>Retiradas</th><th>Estado</th><th>Acción</th></tr>
              </thead>
              <tbody>
                <tr v-for="target in vanTargets" :key="'van-' + target.id">
                  <td>{{ target.target_type_label }}</td>
                  <td>{{ target.restocker_name_snapshot }}<template v-if="target.loading_order_code_snapshot"> · {{ target.loading_order_code_snapshot }}</template></td>
                  <td>{{ formatNumber(target.detected_qty) }}</td>
                  <td>{{ formatNumber(target.withdrawn_units_count) }}</td>
                  <td>{{ target.status_label || target.status }}</td>
                  <td>
                    <button
                      v-if="target.target_type === 'VAN_STOCK' && target.status === 'PENDING'"
                      type="button"
                      class="vg-btn vg-btn-ghost-danger vg-btn-sm"
                      :data-testid="'batch-recall-execute-van-' + target.id"
                      :disabled="!canExecuteVan(target)"
                      :title="canExecuteVan(target) ? 'Retirar la furgoneta de ' + (target.restocker_name_snapshot || 'su reponedor titular') : 'El objetivo no tiene un reponedor titular que pueda ejecutar la retirada'"
                      @click="openVanExecution(target)"
                    ><VgIcon name="alert-triangle" size="sm" /> Retirar furgoneta</button>
                    <button
                      v-else-if="target.target_type === 'LOADING_ORDER_ITEM' && target.status === 'PENDING'"
                      type="button"
                      class="vg-btn vg-btn-ghost-danger vg-btn-sm"
                      :data-testid="'batch-recall-purge-' + target.id"
                      @click="openPurge(target)"
                    ><VgIcon name="trash" size="sm" /> Depurar línea</button>
                    <span v-else style="font-size: 11px; color: var(--color-ink-muted);">—</span>
                  </td>
                </tr>
                <tr v-if="vanTargets.length === 0"><td colspan="6" style="text-align: center; color: var(--color-ink-muted);">Sin furgonetas ni órdenes afectadas.</td></tr>
              </tbody>
            </table>
          </div>
          <p v-if="pendingVanStockTargets.length > 0" data-testid="batch-recall-van-executor-note" style="font-size: 11px; color: var(--color-ink-muted); margin: 6px 0 0 0;">
            La retirada de furgoneta la ejecuta el reponedor titular; Coordinación la registra en su nombre.
          </p>

          <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px;">
            <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" :data-testid="'batch-recall-detail-report'" @click="openReport(detailCampaign)"><VgIcon name="file-text" size="sm" /> Informe A4</button>
            <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" :data-testid="'batch-recall-detail-csv'" @click="exportCsv(detailCampaign)"><VgIcon name="download" size="sm" /> CSV BOM</button>
            <button v-if="detailCampaign?.status === 'ACTIVE'" type="button" class="vg-btn vg-btn-primary vg-btn-sm" data-testid="batch-recall-open-close" :disabled="!detailCanClose" :title="closeBlockedReason" @click="openClose">Cerrar campaña</button>
            <button v-if="detailCanCancel" type="button" class="vg-btn vg-btn-ghost-danger vg-btn-sm" data-testid="batch-recall-open-cancel" @click="openCancel">Anular por falsa alarma</button>
          </div>
          <p v-if="closeBlockedReason" data-testid="batch-recall-close-blocked" style="font-size: 11px; color: var(--color-ink-muted); margin: 8px 0 0 0;">
            {{ closeBlockedReason }}
          </p>
        </div>

        <template #footer>
          <button type="button" class="vg-btn vg-btn-secondary" @click="closeDetail">Cerrar</button>
        </template>
      </ModalDialog>

      <ModalDialog v-model="showPurgeModal" title="Depurar línea retirada" subtitle="Q2=A: la línea M33 se desactiva y la orden se cancela si no quedan líneas activas." size="md">
        <p style="font-size: 12px; color: var(--color-ink-muted); margin-top: 0;">
          {{ purgeTarget?.loading_order_code_snapshot || 'Orden de carga' }} · {{ purgeTarget?.restocker_name_snapshot }}
        </p>
        <label style="display: block; font-size: 12px; font-weight: 600;">
          Motivo de depuración (20–500 caracteres)
          <textarea v-model="purgeReason" class="vg-input" rows="3" maxlength="500" data-testid="batch-recall-purge-reason" style="width: 100%; margin-top: 4px;"></textarea>
        </label>
        <p v-if="purgeError" class="vg-alert vg-alert-error" role="alert" style="margin-top: 8px;">{{ purgeError }}</p>
        <template #footer>
          <button type="button" class="vg-btn vg-btn-secondary" @click="showPurgeModal = false">Cancelar</button>
          <button type="button" class="vg-btn vg-btn-ghost-danger" data-testid="batch-recall-purge-confirm" :disabled="isPurging" @click="submitPurge">
            {{ isPurging ? 'Depurando…' : 'Depurar línea' }}
          </button>
        </template>
      </ModalDialog>

      <ModalDialog v-model="showCloseModal" title="Cerrar campaña de retirada" subtitle="El cierre consolida el expediente y solo se permite sin objetivos pendientes." size="md">
        <label style="display: block; font-size: 12px; font-weight: 600;">
          Notas de cierre (opcional, máximo 500 caracteres)
          <textarea v-model="closeNotes" class="vg-input" rows="3" maxlength="500" data-testid="batch-recall-close-notes" style="width: 100%; margin-top: 4px;"></textarea>
        </label>
        <p v-if="closeError" class="vg-alert vg-alert-error" role="alert" style="margin-top: 8px;">{{ closeError }}</p>
        <template #footer>
          <button type="button" class="vg-btn vg-btn-secondary" @click="showCloseModal = false">Cancelar</button>
          <button type="button" class="vg-btn vg-btn-primary" data-testid="batch-recall-close-confirm" :disabled="isClosing" @click="closeCampaign">
            {{ isClosing ? 'Cerrando…' : 'Cerrar campaña' }}
          </button>
        </template>
      </ModalDialog>

      <ModalDialog v-model="showCancelModal" title="Anular por falsa alarma" subtitle="Solo sin objetivos resueltos. El stock se restituye y no se envían correos extra." size="md">
        <label style="display: block; font-size: 12px; font-weight: 600;">
          Motivo de la anulación (20–500 caracteres)
          <textarea v-model="cancelReason" class="vg-input" rows="3" maxlength="500" data-testid="batch-recall-cancel-reason" style="width: 100%; margin-top: 4px;"></textarea>
        </label>
        <p v-if="cancelError" class="vg-alert vg-alert-error" role="alert" style="margin-top: 8px;">{{ cancelError }}</p>
        <template #footer>
          <button type="button" class="vg-btn vg-btn-secondary" @click="showCancelModal = false">Volver</button>
          <button type="button" class="vg-btn vg-btn-ghost-danger" data-testid="batch-recall-cancel-confirm" :disabled="isCancelling" @click="cancelCampaign">
            {{ isCancelling ? 'Anulando…' : 'Anular campaña' }}
          </button>
        </template>
      </ModalDialog>

      <BatchRecallExecutionModal
        v-model="showExecutionModal"
        :mode="executionMode"
        :machine="executionMachine"
        :targets="executionTargets"
        :target="executionVanTarget"
        user-role="COORDINATOR"
        :executor-user-id="executionExecutorId"
        :photo-uploader="uploadEvidencePhoto"
        @completed="handleExecutionCompleted"
      />

      <BatchRecallReportModal
        v-model="showReportModal"
        :campaign-id="reportCampaignId"
      />
    </section>
  `
};

export default CoordinatorBatchRecallSubTab;
