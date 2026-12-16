/**
 * VendGuard - CoordinatorPreventiveOrdersTab (CoordinatorPreventiveOrdersTab.js)
 * 
 * Componente Vue 3 ESM para la gestión de Órdenes de Mantenimiento Preventivo (RF-PREV-02).
 * 
 * Características:
 * 1. Tabla reactiva de órdenes de inspección con filtros por estado, sede y búsqueda de texto.
 * 2. Visualización clara de estados (PENDING_ASSIGNMENT, SCHEDULED, IN_INSPECTION, COMPLETED, EXPIRED, CANCELLED).
 * 3. Distintivo higiénico para máquinas de alimentos perecederos (Art. II Constitución).
 * 4. Modal de Asignación Técnica con selector de técnico y fecha programada.
 * 5. Modal de Cancelación Lógica Justificada (Art. III: Soft Delete sin borrado destructivo).
 * 6. Modal de Creación Manual o Extraordinaria de orden preventiva.
 * 7. Botón de Generación Rápida de Preventivos Inminentes (horizonte de 5 días).
 * 
 * Dogma Vanilla: Cero dependencias externas (Vue 3 ESM nativo).
 * Dualismo Lingüístico: Código en inglés, interfaz y mensajes en español.
 */

import { api } from '../api.js';

import { CoordinatorPreventiveOrderDetailModal } from './CoordinatorPreventiveOrderDetailModal.js';
import { VgIcon } from './VgIcon.js';
import {
  getOrderResultBadge,
  getOrderStatusBadge,
  getOrderTypeLabel
} from '../utils/PreventiveLabels.js';

export const CoordinatorPreventiveOrdersTab = {
  name: 'CoordinatorPreventiveOrdersTab',
  components: {
    CoordinatorPreventiveOrderDetailModal,
    VgIcon
  },
  emits: ['order-assigned', 'order-cancelled', 'order-created', 'open-incident-detail'],
  data() {
    return {
      orders: [],
      locations: [],
      technicians: [],
      machines: [],
      isLoading: false,
      isActionLoading: false,
      errorMessage: '',
      successMessage: '',

      // Filtros
      filterStatus: '',
      filterLocationId: '',
      filterSearch: '',
      page: 1,
      perPage: 50,
      totalCount: 0,

      // Modal de Asignación
      showAssignModal: false,
      selectedOrderToAssign: null,
      assignForm: {
        technician_id: '',
        scheduled_date: ''
      },
      assignError: '',
      assignReassignmentReason: '',

      // Modal de Detalle Integral de la Orden (RF-PD-01, solo consulta)
      showDetailModal: false,
      detailOrderId: null,

      // Modal de Cancelación (Art. III)
      showCancelModal: false,
      selectedOrderToCancel: null,
      cancelForm: {
        reason: ''
      },
      cancelError: '',

      // Modal de Creación Manual
      showCreateModal: false,
      createForm: {
        machine_id: '',
        order_type: 'MANUAL_EXTRA',
        scheduled_date: '',
        due_date: '',
        assigned_technician_id: '',
        notes: ''
      },
      createError: ''
    };
  },
  computed: {
    filteredOrders() {
      return this.orders.filter(order => {
        // Filtro por estado
        if (this.filterStatus && order.status !== this.filterStatus) {
          return false;
        }

        // Filtro por sede
        if (this.filterLocationId && Number(order.location_id) !== Number(this.filterLocationId)) {
          return false;
        }

        // Filtro por texto
        if (this.filterSearch.trim()) {
          const q = this.filterSearch.trim().toLowerCase();
          const matchCode = (order.order_code || '').toLowerCase().includes(q);
          const machData = order.machine || {};
          const matchMachCode = (machData.code || '').toLowerCase().includes(q);
          const matchMachModel = (machData.model || '').toLowerCase().includes(q);
          const locData = order.location || {};
          const matchLoc = (locData.name || '').toLowerCase().includes(q);
          const techData = order.technician || {};
          const matchTech = (techData.name || '').toLowerCase().includes(q);

          if (!matchCode && !matchMachCode && !matchMachModel && !matchLoc && !matchTech) {
            return false;
          }
        }

        return true;
      });
    }
  },
  mounted() {
    this.loadInitialData();
  },
  methods: {
    async loadInitialData() {
      await Promise.all([
        this.loadOrders(),
        this.loadLocations(),
        this.loadTechnicians(),
        this.loadMachines()
      ]);
    },

    /**
     * Carga el listado de órdenes preventivas desde la API
     */
    async loadOrders() {
      this.isLoading = true;
      this.errorMessage = '';

      try {
        const filters = {
          page: this.page,
          per_page: this.perPage
        };
        if (this.filterStatus) filters.status = this.filterStatus;
        if (this.filterLocationId) filters.location_id = this.filterLocationId;
        if (this.filterSearch.trim()) filters.search = this.filterSearch.trim();

        const res = await api.coordinator.getPreventiveOrders(filters);
        this.orders = Array.isArray(res) ? res : (res?.data || []);
      } catch (err) {
        this.errorMessage = err.message || 'Error al cargar el listado de órdenes preventivas.';
      } finally {
        this.isLoading = false;
      }
    },

    /**
     * Carga el catálogo de sedes
     */
    async loadLocations() {
      try {
        const res = await api.coordinator.getLocations();
        this.locations = Array.isArray(res) ? res : (res?.data || []);
      } catch (err) {
        console.warn('No se pudieron cargar las sedes para filtros:', err);
      }
    },

    /**
     * Carga el personal técnico activo disponible (EARS 3.9: el personal dado de baja
     * queda excluido de las listas de asignación). Sin listas simuladas.
     */
    async loadTechnicians() {
      try {
        const getter = api.coordinator.getUsers || api.admin.getUsers;
        const res = await getter({ status: 'active', role: 'TECHNICIAN' });
        this.technicians = Array.isArray(res) ? res : (res?.data || []);
      } catch (err) {
        console.warn('No se pudieron cargar los técnicos:', err);
      }
    },

    /**
     * Carga el parque de máquinas para asignaciones y creación manual
     */
    async loadMachines() {
      try {
        const getter = api.coordinator.getMachines || api.admin.getMachines;
        const res = await getter();
        this.machines = Array.isArray(res) ? res : (res?.data || []);
      } catch (err) {
        console.warn('No se pudieron cargar las máquinas:', err);
      }
    },

    /**
     * Generar órdenes para máquinas próximas a vencer (RF-PREV-02)
     */
    async handleGenerateDue() {
      this.isActionLoading = true;
      this.errorMessage = '';
      this.successMessage = '';

      try {
        const res = await api.coordinator.generateDuePreventiveOrders(5);
        const count = res?.data?.orders_generated_count ?? res?.orders_generated_count ?? 0;
        this.successMessage = `Se han generado ${count} nuevas órdenes preventivas inminentes.`;
        await this.loadOrders();
      } catch (err) {
        this.errorMessage = err.message || 'Error al generar las órdenes preventivas.';
      } finally {
        this.isActionLoading = false;
      }
    },

    // =========================================================================
    // MODAL DE ASIGNACIÓN
    // =========================================================================

    openAssignModal(order) {
      this.selectedOrderToAssign = order;
      this.assignForm.technician_id = order.assigned_technician_id || '';
      this.assignForm.scheduled_date = order.scheduled_date || new Date().toISOString().split('T')[0];
      this.assignError = '';
      this.assignReassignmentReason = '';
      this.showAssignModal = true;
    },

    closeAssignModal() {
      this.showAssignModal = false;
      this.selectedOrderToAssign = null;
      this.assignError = '';
      this.assignReassignmentReason = '';
    },

    async submitAssignOrder() {
      if (!this.assignForm.technician_id) {
        this.assignError = 'Debe seleccionar un técnico de ruta.';
        return;
      }
      if (!this.assignForm.scheduled_date) {
        this.assignError = 'Debe indicar la fecha programada de inspección.';
        return;
      }

      const isReassignment = this.hasAssignedTechnician(this.selectedOrderToAssign);
      const requiresReason = this.isAssignReassignment();

      // EARS 2.6: cambiar de técnico una orden programada exige motivo justificado; se valida
      // antes de llamar a la API para no dejar la orden en un estado ambiguo.
      if (requiresReason) {
        if (!String(this.assignReassignmentReason || '').trim()) {
          this.assignError = 'El cambio de técnico de una orden programada exige un motivo justificado de la reasignación (EARS 2.6).';
          return;
        }
        if (this.assignReassignmentReasonLength() < 10) {
          this.assignError = 'El motivo de la reasignación debe contener al menos 10 caracteres.';
          return;
        }
      }

      this.isActionLoading = true;
      this.assignError = '';

      try {
        await api.coordinator.assignPreventiveOrder(
          this.selectedOrderToAssign.id,
          this.assignForm.technician_id,
          this.assignForm.scheduled_date,
          requiresReason ? String(this.assignReassignmentReason).trim() : null
        );

        this.successMessage = `Orden ${this.selectedOrderToAssign.order_code} ${isReassignment ? 'reasignada' : 'asignada'} correctamente.`;
        this.closeAssignModal();
        await this.loadOrders();
        this.$emit('order-assigned');
      } catch (err) {
        this.assignError = err.message || (isReassignment
          ? 'No fue posible reasignar la orden preventiva.'
          : 'No fue posible asignar la orden preventiva.');
      } finally {
        this.isActionLoading = false;
      }
    },

    // =========================================================================
    // MODAL DE CANCELACIÓN LÓGICA (Art. III)
    // =========================================================================

    openCancelModal(order) {
      this.selectedOrderToCancel = order;
      this.cancelForm.reason = '';
      this.cancelError = '';
      this.showCancelModal = true;
    },

    closeCancelModal() {
      this.showCancelModal = false;
      this.selectedOrderToCancel = null;
      this.cancelError = '';
    },

    async submitCancelOrder() {
      const reason = this.cancelForm.reason.trim();
      if (!reason) {
        this.cancelError = 'Debe indicar obligatoriamente el motivo justificado de cancelación (Art. III).';
        return;
      }

      this.isActionLoading = true;
      this.cancelError = '';

      try {
        await api.coordinator.cancelPreventiveOrder(this.selectedOrderToCancel.id, reason);
        this.successMessage = `Orden ${this.selectedOrderToCancel.order_code} cancelada lógicamente (Art. III).`;
        this.closeCancelModal();
        await this.loadOrders();
        this.$emit('order-cancelled');
      } catch (err) {
        this.cancelError = err.message || 'No fue posible cancelar la orden preventiva.';
      } finally {
        this.isActionLoading = false;
      }
    },

    // =========================================================================
    // MODAL DE CREACIÓN MANUAL
    // =========================================================================

    async openCreateModal() {
      this.createForm = {
        machine_id: '',
        order_type: 'MANUAL_EXTRA',
        scheduled_date: new Date().toISOString().split('T')[0],
        due_date: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
        assigned_technician_id: '',
        notes: ''
      };
      this.createError = '';
      this.showCreateModal = true;

      // Cargar máquinas si no están cargadas
      if (this.machines.length === 0) {
        await this.loadMachines();
      }
    },

    closeCreateModal() {
      this.showCreateModal = false;
      this.createError = '';
    },

    async submitCreateOrder() {
      if (!this.createForm.machine_id) {
        this.createError = 'Debe seleccionar una máquina.';
        return;
      }

      this.isActionLoading = true;
      this.createError = '';

      try {
        const payload = {
          machine_id: Number(this.createForm.machine_id),
          order_type: this.createForm.order_type,
          scheduled_date: this.createForm.scheduled_date || undefined,
          due_date: this.createForm.due_date || undefined,
          notes: this.createForm.notes || undefined
        };
        if (this.createForm.assigned_technician_id) {
          payload.assigned_technician_id = Number(this.createForm.assigned_technician_id);
        }

        await api.coordinator.createPreventiveOrder(payload);
        this.successMessage = 'Orden preventiva creada con éxito.';
        this.closeCreateModal();
        await this.loadOrders();
        this.$emit('order-created');
      } catch (err) {
        this.createError = err.message || 'No se pudo crear la orden preventiva.';
      } finally {
        this.isActionLoading = false;
      }
    },

    // =========================================================================
    // HELPERS VISUALES
    // =========================================================================

    /**
     * Delegado en el util compartido: la pestaña y la ficha de detalle muestran
     * exactamente las mismas etiquetas y colores (fuente única, RF-PD-02).
     */
    getStatusBadge(status) {
      return getOrderStatusBadge(status);
    },

    getResultBadge(result) {
      return getOrderResultBadge(result);
    },

    getOrderTypeLabel(type) {
      return getOrderTypeLabel(type);
    },

    /**
     * True cuando la orden ya tiene técnico responsable vivo. La fila no debe
     * ofrecer una "Asignación" inicial que en realidad sería una reasignación:
     * RF-PREV-02 cubre asignación y reasignación, y el rótulo lo refleja.
     */
    hasAssignedTechnician(order) {
      return Boolean(order && (order.technician?.name || order.assigned_technician_id));
    },

    /**
     * Responsable vivo de la orden, leyendo el identificador o el objeto técnico de la fila.
     */
    currentAssignTechnicianId(order) {
      if (!order) return null;
      const raw = order.assigned_technician_id !== null && order.assigned_technician_id !== undefined
        ? order.assigned_technician_id
        : (order.technician ? order.technician.id : null);
      if (raw === null || raw === undefined || raw === '') return null;
      const numeric = Number(raw);
      return Number.isFinite(numeric) ? numeric : null;
    },

    /**
     * EARS 2.6: sólo es reasignación (y por tanto exige motivo) si el técnico elegido difiere
     * del responsable vivo; la asignación inicial y la reprogramación de fecha quedan exentas.
     */
    isAssignReassignment() {
      if (!this.assignForm || !this.assignForm.technician_id) return false;
      const currentOwner = this.currentAssignTechnicianId(this.selectedOrderToAssign);
      if (currentOwner === null) return false;
      return Number(this.assignForm.technician_id) !== currentOwner;
    },

    /** Real characters (Unicode code points) of the reassignment reason (EARS 2.6). */
    assignReassignmentReasonLength() {
      return Array.from(String(this.assignReassignmentReason || '').trim()).length;
    },

    /**
     * Abre la ficha integral de la orden seleccionada (RF-PD-01.1). Es una lectura:
     * no altera la orden ni sus dependencias de escritura de la fila.
     */
    openDetailModal(order) {
      if (!order) {
        return;
      }
      this.detailOrderId = order.id ?? order.order_code ?? null;
      this.showDetailModal = true;
    },

    closeDetailModal() {
      this.showDetailModal = false;
      this.detailOrderId = null;
    },

    /**
     * La ficha preventiva solicita el salto a la avería correctiva vinculada
     * (RF-PD-07.2): la vista de Coordinación abre el modal de detalle de incidencias.
     */
    handleOpenIncidentDetail(incidentId) {
      this.$emit('open-incident-detail', incidentId);
    }
  },
  template: `
    <div class="vg-preventive-orders-tab" style="display: flex; flex-direction: column; gap: 20px;">
      <!-- 1. Cabecera y Barra de Filtros / Acciones -->
      <div class="vg-card" style="padding: 20px; background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); box-shadow: var(--shadow-card); display: flex; flex-direction: column; gap: 16px;">
        <div class="vg-subtab-header" style="margin-bottom: 0; align-items: center;">
          <div>
            <h3 class="vg-subtab-title">
              <VgIcon name="clipboard" size="lg" />
              <span>Órdenes de Mantenimiento Preventivo</span>
            </h3>
            <p class="vg-subtab-subtitle">
              Gestión centralizada de revisiones periódicas, asignación técnica y cancelaciones lógicas (RF-PREV-02, Art. III).
            </p>
          </div>

          <div class="vg-subtab-actions">
            <button
              type="button"
              class="vg-btn vg-btn-primary"
              :disabled="isActionLoading"
              @click="handleGenerateDue"
              data-testid="btn-orders-generate-due"
            >
              <VgIcon name="zap" size="sm" />
              <span>Generar Preventivos (5d)</span>
            </button>

            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              @click="openCreateModal"
              data-testid="btn-create-order"
            >
              <VgIcon name="plus" size="sm" />
              <span>Nueva Orden Manual</span>
            </button>

            <button
              type="button"
              class="vg-btn vg-btn-neutral"
              :disabled="isLoading"
              @click="loadOrders"
              title="Recargar órdenes"
            >
              <VgIcon name="refresh-cw" size="sm" />
            </button>
          </div>
        </div>

        <!-- Barra de Filtros -->
        <div class="vg-inline-note" style="display: flex; gap: 12px; flex-wrap: wrap; align-items: center; background-color: var(--color-surface-1); padding: 12px;">
          <!-- Filtro por Estado -->
          <div style="display: flex; flex-direction: column; gap: 4px; min-width: 170px;">
            <label style="font-size: 11px; font-weight: 700; color: var(--color-ink-muted); text-transform: uppercase;">Estado</label>
            <select
              v-model="filterStatus"
              @change="loadOrders"
              class="vg-input"
              data-testid="filter-status"
            >
              <option value="">Todos los estados</option>
              <option value="PENDING_ASSIGNMENT">Pendiente Asignación</option>
              <option value="SCHEDULED">Programada</option>
              <option value="IN_INSPECTION">En Inspección</option>
              <option value="COMPLETED">Completada</option>
              <option value="EXPIRED">Vencida</option>
              <option value="CANCELLED">Cancelada</option>
            </select>
          </div>

          <!-- Filtro por Sede -->
          <div style="display: flex; flex-direction: column; gap: 4px; min-width: 180px;">
            <label style="font-size: 11px; font-weight: 700; color: var(--color-ink-muted); text-transform: uppercase;">Sede / Edificio</label>
            <select
              v-model="filterLocationId"
              @change="loadOrders"
              class="vg-input"
              data-testid="filter-location"
            >
              <option value="">Todas las sedes</option>
              <option v-for="loc in locations" :key="loc.id" :value="loc.id">
                {{ loc.site_code }} - {{ loc.name }}
              </option>
            </select>
          </div>

          <!-- Buscador por Texto -->
          <div style="display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 200px;">
            <label style="font-size: 11px; font-weight: 700; color: var(--color-ink-muted); text-transform: uppercase;">Búsqueda</label>
            <input
              type="text"
              v-model="filterSearch"
              placeholder="Buscar por código (PREV-, VEND-), modelo, sede..."
              class="vg-input"
              @keyup.enter="loadOrders"
              data-testid="filter-search"
            />
          </div>
        </div>
      </div>

      <!-- Alertas de éxito y error -->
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

      <p class="vg-table-scroll-hint" data-testid="orders-scroll-hint">Desliza horizontalmente para ver más columnas →</p>

      <!-- 2. Tabla de Órdenes Preventivas -->
      <div class="vg-table-wrap vg-preventive-orders-wrap" style="box-shadow: var(--shadow-card);">
        <div v-if="isLoading" style="text-align: center; padding: 40px; color: var(--color-ink-muted); display: flex; flex-direction: column; align-items: center; gap: 8px;">
          <VgIcon name="clock" size="lg" />
          <span>Cargando órdenes preventivas...</span>
        </div>

        <div v-else-if="filteredOrders.length === 0" class="vg-empty-state" data-testid="orders-empty">
          <span class="vg-empty-state__icon"><VgIcon name="clipboard" size="lg" /></span>
          <p class="vg-empty-state__title">Sin órdenes preventivas</p>
          <p class="vg-empty-state__desc">No se encontraron órdenes preventivas que coincidan con los filtros seleccionados.</p>
        </div>

        <div v-else>
          <table class="vg-table vg-preventive-orders-table" style="width: 100%; border-collapse: collapse; font-size: 13px; text-align: left;" data-testid="orders-table">
            <thead>
              <tr style="background: var(--color-surface-1); border-bottom: 2px solid var(--color-hairline-soft); color: var(--color-ink-secondary); font-weight: 700;">
                <th style="padding: 12px 16px;">Código</th>
                <th style="padding: 12px 16px;">Máquina / Tipo</th>
                <th style="padding: 12px 16px;">Sede / Ubicación</th>
                <th style="padding: 12px 16px;">Estado</th>
                <th style="padding: 12px 16px;">Tipo Orden</th>
                <th style="padding: 12px 16px;">Programada / Límite</th>
                <th style="padding: 12px 16px;">Técnico Asignado</th>
                <th style="padding: 12px 16px;">Dictamen</th>
                <th style="padding: 12px 16px; text-align: right;">Acciones</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="order in filteredOrders"
                :key="order.id"
                style="border-bottom: 1px solid var(--color-hairline); transition: background 0.15s ease;"
                :style="{ background: order.status === 'EXPIRED' ? 'var(--color-error-bg)' : order.is_quarantine_triggered ? 'var(--color-error-bg)' : 'var(--color-surface-card)' }"
                data-testid="order-row"
              >
                <!-- Código de Orden -->
                <td class="font-monospace" style="padding: 12px 16px; font-weight: 700; color: var(--color-ink);">
                  {{ order.order_code }}
                </td>

                <!-- Máquina / Tipo -->
                <td style="padding: 12px 16px;">
                  <div style="font-weight: 600; color: var(--color-ink);">
                    {{ order.machine?.code || ('ID #' + order.machine_id) }}
                  </div>
                  <div style="font-size: 12px; color: var(--color-ink-muted);">
                    {{ order.machine?.model || '' }}
                  </div>
                  <!-- Distintivo Perecedero (Art. II) -->
                  <span
                    v-if="order.machine?.is_perishable || order.machine?.machine_type === 'PERISHABLE_FOOD'"
                    style="display: inline-flex; align-items: center; gap: 4px; font-size: 10px; font-weight: bold; background: var(--color-error-bg); color: var(--color-error-text); border: 1px solid var(--color-error-border); padding: 1px 6px; border-radius: var(--radius-badge); margin-top: 2px;"
                    title="Alimento Perecedero - Prioridad Máxima (Art. II)"
                  >
                    <VgIcon name="snowflake" size="sm" />
                    <span>Perecedero</span>
                  </span>
                </td>

                <!-- Sede / Ubicación -->
                <td style="padding: 12px 16px;">
                  <div style="font-weight: 500; color: var(--color-ink);">
                    {{ order.location?.name || ('Sede #' + order.location_id) }}
                  </div>
                  <div style="font-size: 12px; color: var(--color-ink-muted);">
                    {{ order.location?.floor_wing || order.machine?.floor_wing || '' }}
                  </div>
                </td>

                <!-- Estado -->
                <td style="padding: 12px 16px;">
                  <span
                    :style="{
                      background: getStatusBadge(order.status).bg,
                      color: getStatusBadge(order.status).color,
                      padding: '4px 8px',
                      borderRadius: 'var(--radius-badge)',
                      fontSize: '11px',
                      fontWeight: '700',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px'
                    }"
                  >
                    <VgIcon v-if="getStatusBadge(order.status).vgIcon" :name="getStatusBadge(order.status).vgIcon" size="sm" />
                    <span>{{ getStatusBadge(order.status).label }}</span>
                  </span>
                </td>

                <!-- Tipo Orden -->
                <td style="padding: 12px 16px; color: var(--color-ink-secondary);">
                  {{ getOrderTypeLabel(order.order_type) }}
                </td>

                <!-- Fechas -->
                <td style="padding: 12px 16px; font-size: 12px;">
                  <div style="display: inline-flex; align-items: center; gap: 4px;">
                    <VgIcon name="calendar" size="sm" />
                    <span>{{ order.scheduled_date || 'Sin fecha' }}</span>
                  </div>
                  <div style="color: var(--color-ink-muted); display: inline-flex; align-items: center; gap: 4px;">
                    <VgIcon name="clock" size="sm" />
                    <span>Límite: {{ order.due_date || 'N/A' }}</span>
                  </div>
                </td>

                <!-- Técnico Asignado -->
                <td style="padding: 12px 16px;">
                  <div v-if="order.technician?.name || order.assigned_technician_id" style="font-weight: 500; color: var(--color-ink); display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap;">
                    <VgIcon name="user" size="sm" />
                    <span>{{ order.technician?.name || ('Técnico #' + order.assigned_technician_id) }}</span>
                    <span v-if="order.technician?.operator_code" style="font-size: 11px; color: var(--color-ink-muted); margin-left: 4px;">
                      ({{ order.technician.operator_code }})
                    </span>
                  </div>
                  <div v-else style="font-style: italic; color: var(--color-ink-muted); font-size: 12px;">
                    Sin asignar
                  </div>
                </td>

                <!-- Dictamen / Resultado -->
                <td style="padding: 12px 16px;">
                  <span
                    v-if="getResultBadge(order.result)"
                    :style="{
                      background: getResultBadge(order.result).bg,
                      color: getResultBadge(order.result).color,
                      padding: '3px 8px',
                      borderRadius: 'var(--radius-badge)',
                      fontSize: '11px',
                      fontWeight: '700',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px'
                    }"
                  >
                    <VgIcon v-if="getResultBadge(order.result).vgIcon" :name="getResultBadge(order.result).vgIcon" size="sm" />
                    <span>{{ getResultBadge(order.result).label }}</span>
                  </span>
                  <span v-else style="color: var(--color-ink-muted); font-size: 12px;">—</span>
                </td>

                <!-- Acciones: grupo envolvente. La celda forzaba una sola línea
                     (white-space: nowrap) y separaba los botones a mano con
                     margin-right: con tres controles la fila se estrechaba y los
                     botones acababan saliendo de la tarjeta. Ahora el grupo
                     envuelve y cada botón conserva su ancho natural. -->
                <td style="padding: 12px 16px; text-align: right;">
                  <div class="vg-row-actions">
                  <!-- Botón Ver detalle (RF-PD-01): lectura pura, disponible en cualquier estado -->
                  <button
                    type="button"
                    class="vg-btn vg-btn-sm vg-btn-info-soft"
                    @click.stop="openDetailModal(order)"
                    title="Abrir la ficha integral de la orden preventiva"
                    data-testid="btn-view-order-detail"
                  >
                    <VgIcon name="search" size="sm" />
                    <span>Ver detalle</span>
                  </button>

                  <!-- Botón Asignar / Reasignar (RF-PREV-02): una orden con técnico vivo
                       no ofrece una asignación inicial, sino la reasignación -->
                  <button
                    v-if="['PENDING_ASSIGNMENT', 'SCHEDULED', 'EXPIRED'].includes(order.status)"
                    type="button"
                    class="vg-btn vg-btn-sm vg-btn-neutral"
                    @click="openAssignModal(order)"
                    :title="hasAssignedTechnician(order) ? 'Reasignar técnica o reprogramar la fecha de la orden' : 'Asignar o reprogramar técnico'"
                    data-testid="btn-assign-order"
                  >
                    <VgIcon :name="hasAssignedTechnician(order) ? 'refresh-cw' : 'user'" size="sm" />
                    <span>{{ hasAssignedTechnician(order) ? 'Reasignar' : 'Asignar' }}</span>
                  </button>

                  <!-- Botón Cancelar Lógico (Art. III) -->
                  <button
                    v-if="!['COMPLETED', 'CANCELLED'].includes(order.status)"
                    type="button"
                    class="vg-btn vg-btn-sm vg-btn-danger-soft"
                    @click="openCancelModal(order)"
                    title="Cancelar orden con justificación histórica"
                    data-testid="btn-cancel-order"
                  >
                    <VgIcon name="x" size="sm" />
                    <span>Cancelar</span>
                  </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- ================================================================= -->
      <!-- MODAL: ASIGNACIÓN TÉCNICA (RF-PREV-02, EARS 2.2)                   -->
      <!-- ================================================================= -->
      <!-- ================================================================= -->
      <!-- MODAL: FICHA INTEGRAL DE LA ORDEN (RF-PD-01, solo consulta)         -->
      <!-- ================================================================= -->
      <CoordinatorPreventiveOrderDetailModal
        :is-open="showDetailModal"
        :order-id="detailOrderId"
        @close="closeDetailModal"
        @open-incident-detail="handleOpenIncidentDetail"
      />

      <div
        v-if="showAssignModal"
        style="position: fixed; inset: 0; background: rgba(15, 23, 42, 0.6); display: flex; align-items: center; justify-content: center; z-index: 1000; padding: 16px;"
        data-testid="modal-assign"
      >
        <div class="vg-modal-section" style="background-color: var(--color-surface-card); width: 100%; max-width: 480px; padding: 24px; box-shadow: var(--shadow-modal); display: flex; flex-direction: column; gap: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
            <h3 style="margin: 0; font-size: 18px; color: var(--color-ink); display: inline-flex; align-items: center; gap: 6px;">
              <VgIcon :name="hasAssignedTechnician(selectedOrderToAssign) ? 'refresh-cw' : 'user'" size="md" />
              <span>{{ hasAssignedTechnician(selectedOrderToAssign) ? 'Reasignar Orden Preventiva' : 'Asignar Orden Preventiva' }}</span>
            </h3>
            <button
              type="button"
              class="vg-btn vg-btn-icon vg-btn-ghost vg-btn-ghost-muted"
              @click="closeAssignModal"
              title="Cerrar el diálogo"
              aria-label="Cerrar el diálogo"
            ><VgIcon name="x" size="sm" /></button>
          </div>

          <p style="margin: 0; font-size: 13px; color: var(--color-ink-muted);">
            {{ hasAssignedTechnician(selectedOrderToAssign) ? 'Reasignación' : 'Asignación' }} de la orden
            <strong>{{ selectedOrderToAssign?.order_code }}</strong> para la máquina
            <strong>{{ selectedOrderToAssign?.machine?.code || ('ID #' + selectedOrderToAssign?.machine_id) }}</strong>.
          </p>

          <div v-if="assignError" class="vg-inline-note" style="background-color: var(--color-error-bg); border-color: var(--color-error-border); color: var(--color-error-text); display: flex; align-items: center; gap: 6px;">
            <VgIcon name="alert-triangle" size="sm" />
            <span>{{ assignError }}</span>
          </div>

          <!-- Selector de Técnico -->
          <div style="display: flex; flex-direction: column; gap: 6px;">
            <label style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary);">Técnico de Ruta Responsable *</label>
            <select
              v-model="assignForm.technician_id"
              class="vg-input"
              data-testid="select-assign-tech"
            >
              <option value="">Seleccione un técnico...</option>
              <option v-for="tech in technicians" :key="tech.id" :value="tech.id">
                {{ tech.name }} ({{ tech.operator_code || ('ID #' + tech.id) }})
              </option>
            </select>
          </div>

          <!-- Fecha Programada -->
          <div style="display: flex; flex-direction: column; gap: 6px;">
            <label style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary);">Fecha de Visita Programada *</label>
            <input
              type="date"
              v-model="assignForm.scheduled_date"
              class="vg-input"
              data-testid="input-assign-date"
            />
          </div>

          <!-- Motivo de la reasignación (EARS 2.6): obligatorio sólo al cambiar de técnico -->
          <div v-if="isAssignReassignment()" style="display: flex; flex-direction: column; gap: 6px;">
            <label for="assign-reassignment-reason" style="font-size: 13px; font-weight: 600; color: var(--color-error-text);">
              Motivo justificado de la reasignación * <span style="font-weight: 400;">(queda en el historial inmutable, Art. III)</span>
            </label>
            <textarea
              id="assign-reassignment-reason"
              v-model="assignReassignmentReason"
              class="vg-input"
              rows="2"
              placeholder="Ej: Baja médica de la técnica previa; el recorrido se reasigna para no retrasar la inspección sanitaria."
              style="resize: vertical;"
              data-testid="assign-reassignment-reason"
            ></textarea>
            <small style="font-size: 11px; color: var(--color-ink-muted);">Mínimo 10 caracteres reales (EARS 2.6).</small>
          </div>

          <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 8px;">
            <button
              type="button"
              class="vg-btn vg-btn-neutral"
              @click="closeAssignModal"
            >
              Cancelar
            </button>

            <button
              type="button"
              class="vg-btn vg-btn-primary"
              :disabled="isActionLoading"
              @click="submitAssignOrder"
              data-testid="btn-confirm-assign"
            >
              <span v-if="isActionLoading">{{ hasAssignedTechnician(selectedOrderToAssign) ? 'Reasignando...' : 'Asignando...' }}</span>
              <span v-else>{{ hasAssignedTechnician(selectedOrderToAssign) ? 'Confirmar Reasignación' : 'Confirmar Asignación' }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- ================================================================= -->
      <!-- MODAL: CANCELACIÓN LÓGICA (Art. III Constitución)                 -->
      <!-- ================================================================= -->
      <div
        v-if="showCancelModal"
        style="position: fixed; inset: 0; background: rgba(15, 23, 42, 0.6); display: flex; align-items: center; justify-content: center; z-index: 1000; padding: 16px;"
        data-testid="modal-cancel"
      >
        <div class="vg-modal-section" style="background-color: var(--color-surface-card); width: 100%; max-width: 480px; padding: 24px; box-shadow: var(--shadow-modal); display: flex; flex-direction: column; gap: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
            <h3 style="margin: 0; font-size: 18px; color: var(--color-error-text); display: inline-flex; align-items: center; gap: 6px;">
              <VgIcon name="x" size="md" />
              <span>Cancelar Orden Preventiva</span>
            </h3>
            <button
              type="button"
              class="vg-btn vg-btn-icon vg-btn-ghost vg-btn-ghost-muted"
              @click="closeCancelModal"
              title="Cerrar el diálogo"
              aria-label="Cerrar el diálogo"
            ><VgIcon name="x" size="sm" /></button>
          </div>

          <div class="vg-inline-note" style="background-color: var(--color-info-bg); border-color: var(--color-info-border); color: var(--color-info-text); display: flex; align-items: flex-start; gap: 6px;">
            <VgIcon name="info" size="sm" />
            <span><strong>Inviolabilidad de Datos (Art. III):</strong> La orden no se eliminará físicamente de la base de datos.
            Quedará registrada lógicamente como <code>CANCELLED</code> preservando su trazabilidad histórica completa.</span>
          </div>

          <div v-if="cancelError" class="vg-inline-note" style="background-color: var(--color-error-bg); border-color: var(--color-error-border); color: var(--color-error-text); display: flex; align-items: center; gap: 6px;">
            <VgIcon name="alert-triangle" size="sm" />
            <span>{{ cancelError }}</span>
          </div>

          <!-- Motivo de cancelación obligatorio -->
          <div style="display: flex; flex-direction: column; gap: 6px;">
            <label style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary);">
              Motivo Justificado de Cancelación * (ej: traslado físico de máquina, baja de centro)
            </label>
            <textarea
              v-model="cancelForm.reason"
              rows="3"
              class="vg-input"
              style="resize: vertical;"
              placeholder="Describa de forma detallada el motivo por el cual se anula esta orden preventiva..."
              data-testid="input-cancel-reason"
            ></textarea>
          </div>

          <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 8px;">
            <button
              type="button"
              class="vg-btn vg-btn-neutral"
              @click="closeCancelModal"
            >
              Volver
            </button>

            <button
              type="button"
              class="vg-btn vg-btn-danger"
              :disabled="isActionLoading"
              @click="submitCancelOrder"
              data-testid="btn-confirm-cancel"
            >
              <span v-if="isActionLoading">Cancelando...</span>
              <span v-else>Confirmar Cancelación Lógica</span>
            </button>
          </div>
        </div>
      </div>

      <!-- ================================================================= -->
      <!-- MODAL: CREACIÓN MANUAL EXTRAORDINARIA                             -->
      <!-- ================================================================= -->
      <div
        v-if="showCreateModal"
        style="position: fixed; inset: 0; background: rgba(15, 23, 42, 0.6); display: flex; align-items: center; justify-content: center; z-index: 1000; padding: 16px;"
        data-testid="modal-create"
      >
        <div class="vg-modal-section" style="background-color: var(--color-surface-card); width: 100%; max-width: 500px; padding: 24px; box-shadow: var(--shadow-modal); display: flex; flex-direction: column; gap: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
            <h3 style="margin: 0; font-size: 18px; color: var(--color-ink); display: inline-flex; align-items: center; gap: 6px;">
              <VgIcon name="plus" size="md" />
              <span>Nueva Orden Preventiva Manual</span>
            </h3>
            <button
              type="button"
              class="vg-btn vg-btn-icon vg-btn-ghost vg-btn-ghost-muted"
              @click="closeCreateModal"
              title="Cerrar el diálogo"
              aria-label="Cerrar el diálogo"
            ><VgIcon name="x" size="sm" /></button>
          </div>

          <div v-if="createError" class="vg-inline-note" style="background-color: var(--color-error-bg); border-color: var(--color-error-border); color: var(--color-error-text); display: flex; align-items: center; gap: 6px;">
            <VgIcon name="alert-triangle" size="sm" />
            <span>{{ createError }}</span>
          </div>

          <!-- Selector de Máquina -->
          <div style="display: flex; flex-direction: column; gap: 6px;">
            <label style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary);">Máquina Dispensadora *</label>
            <select
              v-model="createForm.machine_id"
              class="vg-input"
              data-testid="select-create-machine"
            >
              <option value="">Seleccione una máquina...</option>
              <option v-for="m in machines" :key="m.id" :value="m.id">
                {{ m.code }} - {{ m.model }} ({{ m.machine_type }})
              </option>
            </select>
          </div>

          <!-- Tipo de Orden -->
          <div style="display: flex; flex-direction: column; gap: 6px;">
            <label style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary);">Tipo de Orden</label>
            <select
              v-model="createForm.order_type"
              class="vg-input"
            >
              <option value="MANUAL_EXTRA">Extraordinaria</option>
              <option value="ROUTINE">Rutinaria</option>
              <option value="REINSPECTION">Reinspección</option>
            </select>
          </div>

          <!-- Fechas -->
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
            <div style="display: flex; flex-direction: column; gap: 6px;">
              <label style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary);">Fecha Programada</label>
              <input
                type="date"
                v-model="createForm.scheduled_date"
                class="vg-input"
              />
            </div>
            <div style="display: flex; flex-direction: column; gap: 6px;">
              <label style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary);">Fecha Límite</label>
              <input
                type="date"
                v-model="createForm.due_date"
                class="vg-input"
              />
            </div>
          </div>

          <!-- Técnico Asignado (Opcional) -->
          <div style="display: flex; flex-direction: column; gap: 6px;">
            <label style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary);">Técnico Asignado (Opcional)</label>
            <select
              v-model="createForm.assigned_technician_id"
              class="vg-input"
            >
              <option value="">Dejar pendiente de asignación</option>
              <option v-for="t in technicians" :key="t.id" :value="t.id">
                {{ t.name }}
              </option>
            </select>
          </div>

          <!-- Notas -->
          <div style="display: flex; flex-direction: column; gap: 6px;">
            <label style="font-size: 13px; font-weight: 600; color: var(--color-ink-secondary);">Notas Operativas</label>
            <textarea
              v-model="createForm.notes"
              rows="2"
              class="vg-input"
              style="resize: vertical;"
              placeholder="Instrucciones especiales para la inspección preventiva..."
            ></textarea>
          </div>

          <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 8px;">
            <button
              type="button"
              class="vg-btn vg-btn-neutral"
              @click="closeCreateModal"
            >
              Cancelar
            </button>

            <button
              type="button"
              class="vg-btn vg-btn-primary"
              :disabled="isActionLoading"
              @click="submitCreateOrder"
              data-testid="btn-confirm-create"
            >
              <span v-if="isActionLoading">Creando...</span>
              <span v-else>Crear Orden</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  `
};
export default CoordinatorPreventiveOrdersTab;
