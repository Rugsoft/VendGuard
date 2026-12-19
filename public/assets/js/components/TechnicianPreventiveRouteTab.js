/**
 * VendGuard - TechnicianPreventiveRouteTab (TechnicianPreventiveRouteTab.js)
 * 
 * Componente móvil Vue 3 ESM para la gestión de ruta preventiva del Técnico de Campo (RF-PREV-02).
 * 
 * Características:
 * 1. Mobile-first layout táctil vertical optimizado para smartphone (RNF-01).
 * 2. Visualización y agrupación de inspecciones preventivas asignadas (SCHEDULED, IN_INSPECTION, EXPIRED).
 * 3. Visita Oportunista (EARS 2.3): Destaca órdenes preventivas pendientes (PENDING_ASSIGNMENT)
 *    en la sede física donde el técnico se encuentra trabajando y permite su autoasignación inmediata con un solo toque.
 * 4. Control de inicio de inspección in situ (transición formal a IN_INSPECTION).
 * 5. Señalización higiénica prioritaria para máquinas de alimentos perecederos (Art. II).
 * 6. Bloqueo explícito del reclamo libre cuando el dispositivo está sin conexión
 *    (EARS 03.2, D1): la operación exige red en vivo y no se encola.
 * 
 * Dogma Vanilla: Vue 3 Options API vía ES Modules (cero dependencias externas).
 * Dualismo Lingüístico: Código en inglés, interfaz y mensajes en español.
 */

import { api } from '../api.js';
import { store } from '../store.js';
import { graceRemainingMinutes, graceWindowLocations } from '../utils/OpportunisticContext.js';
import {
  UsageWearOfflineQueue,
  USAGE_WEAR_PENDING
} from '../utils/UsageWearOfflineQueue.js';
import { getWearAlertStageBadge, getWearItemOutcomeBadge } from '../utils/PreventiveLabels.js';
import { ModalDialog } from './ModalDialog.js';
import { VgIcon } from './VgIcon.js';

const USAGE_WEAR_MIN_NOTES = 20;

const createUsageWearMutationId = () => {
  try {
    if (typeof globalThis !== 'undefined' && typeof globalThis.crypto?.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
  } catch (error) {
    // El identificador de respaldo sigue siendo válido sin Web Crypto.
  }

  return `UWM-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

export const TechnicianPreventiveRouteTab = {
  name: 'TechnicianPreventiveRouteTab',
  components: {
    ModalDialog,
    VgIcon
  },
  props: {
    currentLocationId: {
      type: [Number, String],
      default: null
    },
    /**
     * Sedes habilitadas para intervenir in situ (Módulo 16, RF-01.2). La pestaña
     * preventiva no las pide por su cuenta: las recibe de la vista de ruta, que es
     * la dueña del contexto oportunista de la jornada.
     */
    enabledLocations: {
      type: Array,
      default: () => []
    },
    /**
     * El dispositivo está sin conexión (EARS 03.2, Decisión D1). Reclamar una
     * orden preventiva libre exige verificar en vivo la unicidad de titularidad
     * (Art. V.3): no se puede encolar y no debe intentarse contra la API.
     */
    isOffline: {
      type: Boolean,
      default: false
    },
    /** Técnico autenticado, dueño único de la cola Offline M24 (Art. V.4). */
    currentUserId: {
      type: [Number, String],
      default: 0
    },
    /** Cola compartida con la vista de ruta para el cierre de sesión seguro. */
    usageWearQueue: {
      type: Object,
      default: null
    }
  },
  emits: [
    'open-checklist',
    'order-claimed',
    'inspection-started',
    'refresh',
    'open-opportunistic',
    'usage-wear-queued'
  ],
  data() {
    return {
      orders: [],
      selectedLocationId: this.currentLocationId ? Number(this.currentLocationId) : null,
      isLoading: false,
      actionLoadingId: null,
      errorMessage: '',
      successMessage: '',

      // Flujo móvil USAGE_WEAR y captura manual (Módulo 40, T-UWM-13).
      localUsageWearQueue: null,
      pendingUsageWearMutations: [],
      usageWearQueueSequence: 0,
      isSyncingUsageWear: false,
      usageWearSyncMessage: '',
      usageWearSyncError: '',
      showUsageWearModal: false,
      usageWearOrder: null,
      usageWearItems: [],
      usageWearPermissions: {},
      usageWearDecisions: {},
      usageWearCompletionNotes: '',
      usageWearLoading: false,
      usageWearSubmitting: false,
      usageWearError: '',
      usageWearSuccess: '',
      usageWearReading: {
        counter_value: '',
        is_counter_reset: false,
        counter_reset_notes: ''
      },
      usageWearReadingSubmitting: false,
      usageWearReadingMessage: '',
      usageWearReadingError: ''
    };
  },
  computed: {
    /**
     * Sedes seleccionables para el trabajo in situ (EARS 2.3).
     *
     * El selector no pide sedes por su cuenta: la pestaña se monta en la sesión
     * de un técnico y `/api/coordinator/locations` está cerrado a COORDINATOR,
     * así que pedirlo devolvía 403 y dejaba el desplegable vacío. La lista que
     * importa es la que la ruta ya habilitó para este técnico —paradas activas
     * más la ventana de gracia de 30 minutos (RF-01.2)—, que llega como prop
     * desde `TechnicianRouteView`.
     */
    locations() {
      return (this.enabledLocations || [])
        .map((location) => ({
          id: Number(location?.location_id),
          name: String(location?.location_name ?? ''),
          address: String(location?.location_address ?? '')
        }))
        .filter((location) => location.id > 0 && location.name !== '');
    },

    /**
     * Órdenes asignadas directamente al técnico autenticado
     */
    assignedOrders() {
      return this.orders.filter(o => 
        ['SCHEDULED', 'IN_INSPECTION', 'EXPIRED'].includes(o.status)
      );
    },

    /**
     * Órdenes pendientes en la sede actual disponibles para Visita Oportunista (EARS 2.3)
     */
    opportunisticOrders() {
      return this.orders.filter(o => 
        o.status === 'PENDING_ASSIGNMENT'
      );
    },

    /**
     * Sedes que solo siguen habilitadas por la ventana de gracia de 30 minutos
     * (RF-01.2): son las que ganan la tarjeta temporal «Sede recién visitada».
     */
    recentLocations() {
      return graceWindowLocations(this.enabledLocations);
    },

    /**
     * Métricas de resumen para la cabecera móvil
     */
    metrics() {
      const assignedList = this.assignedOrders || [];
      const assigned = assignedList.length;
      const inInspection = assignedList.filter(o => o.status === 'IN_INSPECTION').length;
      const opportunistic = (this.opportunisticOrders || []).length;
      const expired = assignedList.filter(o => o.status === 'EXPIRED').length;

      return { assigned, inInspection, opportunistic, expired };
    },

    /** Propietario de la cola local; nunca se acepta un id ajeno (Art. V.4). */
    usageWearUserId() {
      return Number(this.currentUserId || store.state.user?.id || 0) || null;
    },

    usageWearEditableItems() {
      return (this.usageWearItems || []).filter((item) => String(item?.outcome || '') === 'PENDING');
    },

    usageWearResolvedItems() {
      return (this.usageWearItems || []).filter((item) => String(item?.outcome || '') !== 'PENDING');
    },

    usageWearPendingCount() {
      return (this.pendingUsageWearMutations || []).filter((item) => item.status === USAGE_WEAR_PENDING).length;
    },
    usageWearDraftIsDirty() {
      if (!this.showUsageWearModal) return false;
      if (String(this.usageWearCompletionNotes || '').trim() !== '') return true;
      const decisions = this.usageWearDecisions || {};
      if (Object.values(decisions).some((decision) => (
        String(decision?.outcome || '') !== ''
          || String(decision?.technician_notes || '').trim() !== ''
      ))) {
        return true;
      }
      const reading = this.usageWearReading || {};
      return String(reading.counter_value ?? '').trim() !== ''
        || reading.is_counter_reset === true
        || String(reading.counter_reset_notes || '').trim() !== '';
    }
  },
  watch: {
    currentLocationId(newVal) {
      if (newVal) {
        this.selectedLocationId = Number(newVal);
        this.loadRoute();
      }
    }
  },
  mounted() {
    this.loadInitialData();
    this.loadPendingUsageWear();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this.usageWearOnlineHandler = () => this.syncPendingUsageWear();
      window.addEventListener('online', this.usageWearOnlineHandler);
    }
  },
  beforeUnmount() {
    if (typeof window !== 'undefined'
      && typeof window.removeEventListener === 'function'
      && this.usageWearOnlineHandler) {
      window.removeEventListener('online', this.usageWearOnlineHandler);
    }
  },
  methods: {
    async loadInitialData() {
      await this.loadRoute();
    },

    /**
     * Carga la ruta de preventivos del técnico, opcionalmente filtrando por sede in situ (EARS 2.3)
     */
    async loadRoute() {
      this.isLoading = true;
      this.errorMessage = '';

      try {
        const res = await api.technician.getPreventiveRoute(this.selectedLocationId);
        this.orders = res?.data || (Array.isArray(res) ? res : []);
      } catch (err) {
        this.errorMessage = err.message || 'Error al cargar la ruta preventiva.';
      } finally {
        this.isLoading = false;
      }
    },

    /**
     * Cambia la sede in situ seleccionada y recarga la ruta
     */
    onLocationChange() {
      this.loadRoute();
    },

    /**
     * Autoasignación inmediata con un solo toque (Visita Oportunista, EARS 2.3)
     */
    async claimOrder(order) {
      this.errorMessage = '';
      this.successMessage = '';
      const wear = this.isUsageWear(order);

      // Bloqueo en vivo (EARS 03.2): el reclamo de una orden libre no está en
      // la cola sin conexión porque el servidor debe verificar la titularidad
      // en el momento (Art. V.3). Se avisa, no se envía la petición.
      if (this.isOffline) {
        this.errorMessage = wear
          ? 'Reclamar una orden de desgaste requiere conexión en vivo con el servidor para '
            + 'verificar la titularidad. Conéctate y vuelve a intentarlo.'
          : 'Reclamar una orden preventiva libre requiere conexión en vivo con el '
            + 'servidor para verificar la titularidad. Conéctate y vuelve a intentarlo.';
        return;
      }

      this.actionLoadingId = order.id;

      try {
        await api.technician.claimPreventiveOrder(order.id);
        this.successMessage = wear
          ? `¡Orden de desgaste ${order.order_code} incorporada a tu ruta!`
          : `¡Visita oportunista confirmada! Orden ${order.order_code} incorporada a tu ruta.`;
        this.$emit('order-claimed', order);
        await this.loadRoute();
      } catch (err) {
        this.errorMessage = err.message || 'No fue posible autoasignar la orden preventiva.';
      } finally {
        this.actionLoadingId = null;
      }
    },

    /** Una orden `USAGE_WEAR` nunca se confunde con el check-list sanitario M05. */
    isUsageWear(order) {
      return String(order?.order_type || '') === 'USAGE_WEAR';
    },

    orderWearItems(order) {
      return Array.isArray(order?.wear_items) ? order.wear_items : [];
    },

    wearItemPercent(item) {
      const limit = Number(item?.cycle_limit_snapshot);
      const cycles = Number(item?.cycles_at_trigger);
      if (!Number.isFinite(limit) || limit <= 0 || !Number.isFinite(cycles)) return 0;

      return Math.max(0, Math.min(999, Math.round((cycles / limit) * 100)));
    },

    wearItemStockLabel(item) {
      if (item?.spare_part_id_snapshot === null || item?.spare_part_id_snapshot === undefined) {
        return '';
      }
      const quantity = Number(item?.van_stock_quantity);
      return `${Number.isFinite(quantity) ? quantity : 0} uds en furgoneta`;
    },

    wearStageBadge(item) {
      return getWearAlertStageBadge(item?.trigger_stage);
    },

    wearOutcomeBadge(item) {
      return getWearItemOutcomeBadge(item?.outcome);
    },

    ensureUsageWearQueue() {
      if (this.usageWearQueue) return this.usageWearQueue;
      if (!this.localUsageWearQueue) {
        this.localUsageWearQueue = new UsageWearOfflineQueue();
      }
      return this.localUsageWearQueue;
    },

    async loadPendingUsageWear() {
      const owner = this.usageWearUserId;
      if (!(owner > 0)) {
        this.pendingUsageWearMutations = [];
        return;
      }
      try {
        this.pendingUsageWearMutations = await this.ensureUsageWearQueue().list(owner);
      } catch (error) {
        this.pendingUsageWearMutations = [];
        this.usageWearSyncError = error?.message || 'No se pudo leer la cola offline de desgaste.';
      }
    },

    async enqueueUsageWear(operation, payload, target = {}) {
      const owner = this.usageWearUserId;
      if (!(owner > 0)) {
        throw new Error('Inicia sesión como técnico para guardar el trabajo de desgaste.');
      }
      const sequence = Date.now() * 1000 + (Number(this.usageWearQueueSequence || 0) % 1000);
      this.usageWearQueueSequence = (Number(this.usageWearQueueSequence || 0) + 1) % 1000;

      return this.ensureUsageWearQueue().enqueue({
        client_mutation_id: payload.client_mutation_id,
        user_id: owner,
        actor_role: 'TECHNICIAN',
        operation_type: operation,
        machine_id: target.machine_id ?? null,
        order_id: target.order_id ?? null,
        payload,
        created_at: new Date().toISOString(),
        sequence_order: sequence
      });
    },

    dispatchUsageWearMutation(item) {
      const operation = String(item?.operation_type || '');
      if (operation === 'RECORD_MANUAL_USAGE_READING') {
        return item.actor_role === 'RESTOCKER'
          ? api.restocker.recordUsageReading(item.machine_id, item.payload)
          : api.technician.recordUsageReading(item.machine_id, item.payload);
      }
      if (operation === 'START_USAGE_WEAR_ORDER') {
        return api.technician.startUsageWearOrder(item.order_id, item.payload);
      }
      if (operation === 'COMPLETE_USAGE_WEAR_ORDER') {
        return api.technician.completeUsageWearOrder(item.order_id, item.payload);
      }

      return Promise.reject(new Error(`Operación offline de desgaste desconocida: ${operation}`));
    },

    async syncPendingUsageWear() {
      const owner = this.usageWearUserId;
      if (!(owner > 0) || this.isSyncingUsageWear) return;
      // La prop `isOffline` puede llegar un instante después del evento `online`
      // del navegador: la cobertura real manda para drenar la cola, y un 401
      // posterior conservará el trabajo como PENDING.
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }

      this.isSyncingUsageWear = true;
      this.usageWearSyncError = '';
      try {
        const summary = await this.ensureUsageWearQueue().replay(
          owner,
          (item) => this.dispatchUsageWearMutation(item),
          {
            onConflict: (conflicted) => {
              this.usageWearSyncError = conflicted?.conflict?.message
                || 'Una operación de desgaste ha quedado en conflicto.';
            }
          }
        );
        this.pendingUsageWearMutations = await this.ensureUsageWearQueue().list(owner);
        if (summary.applied + summary.replayed > 0) {
          this.usageWearSyncMessage = `Desgaste sincronizado: ${summary.applied} aplicada(s) y `
            + `${summary.replayed} replay(s) idempotente(s).`;
          await this.loadRoute();
          this.$emit('refresh');
        }
        if (summary.interrupted) {
          this.usageWearSyncError = summary.interrupted.message
            || 'Sin conexión: el trabajo de desgaste sigue en la cola.';
        }
      } catch (error) {
        this.usageWearSyncError = error?.message || 'No se pudo sincronizar la cola de desgaste.';
      } finally {
        this.isSyncingUsageWear = false;
      }
    },

    isUsageWearNetworkFailure(error) {
      return this.isOffline
        || error?.status === 0
        || error?.code === 'NETWORK_ERROR'
        || error?.code === 'REQUEST_TIMEOUT';
    },

    upsertUsageWearOrder(order) {
      if (!order?.id) return;
      const index = this.orders.findIndex((row) => Number(row.id) === Number(order.id));
      if (index >= 0) {
        this.orders.splice(index, 1, { ...this.orders[index], ...order });
      } else {
        this.orders.push(order);
      }
    },

    applyUsageWearStatus(orderId, status) {
      const index = this.orders.findIndex((row) => Number(row.id) === Number(orderId));
      if (index >= 0) {
        this.orders[index] = { ...this.orders[index], status };
      }
      if (this.usageWearOrder && Number(this.usageWearOrder.id) === Number(orderId)) {
        this.usageWearOrder = { ...this.usageWearOrder, status };
      }
    },

    setUsageWearOrder(order, items = null) {
      this.usageWearOrder = order ? { ...order } : null;
      this.usageWearItems = Array.isArray(items)
        ? items
        : this.orderWearItems(order);
      this.usageWearDecisions = {};
      for (const item of this.usageWearItems) {
        if (String(item?.outcome || '') === 'PENDING') {
          this.usageWearDecisions[item.id] = {
            outcome: '',
            technician_notes: item?.technician_notes || ''
          };
        }
      }
      this.usageWearCompletionNotes = '';
      this.usageWearError = '';
      this.usageWearSuccess = '';
      this.usageWearReadingError = '';
      this.usageWearReadingMessage = '';
      this.usageWearReading = { counter_value: '', is_counter_reset: false, counter_reset_notes: '' };
    },

    openUsageWearLocal(order, items = null) {
      this.setUsageWearOrder(order, items);
      this.upsertUsageWearOrder(order);
      this.showUsageWearModal = true;
      this.usageWearLoading = false;
    },

    async openUsageWear(order) {
      this.openUsageWearLocal(order);
      if (this.isOffline || !(Number(order?.id) > 0)) return;

      this.usageWearLoading = true;
      try {
        const response = await api.technician.getUsageWearOrder(order.id);
        const data = response?.data && typeof response.data === 'object' ? response.data : (response || {});
        const detail = data?.order ? { ...order, ...data.order } : order;
        this.setUsageWearOrder(detail, Array.isArray(data?.wear_items) ? data.wear_items : null);
        this.usageWearPermissions = data?.permissions && typeof data.permissions === 'object'
          ? data.permissions
          : {};
        this.upsertUsageWearOrder(detail);
      } catch (error) {
        this.usageWearError = error?.message || 'No se pudo cargar el detalle de desgaste.';
      } finally {
        this.usageWearLoading = false;
      }
    },

    handleUsageWearVisibility(value) {
      if (value === false) {
        this.closeUsageWear();
      }
    },

    closeUsageWear() {
      this.showUsageWearModal = false;
      this.usageWearOrder = null;
      this.usageWearItems = [];
      this.usageWearDecisions = {};
      this.usageWearError = '';
      this.usageWearSuccess = '';
      this.usageWearReadingError = '';
      this.usageWearReadingMessage = '';
    },

    async startUsageWear(order) {
      if (!this.isUsageWear(order)) return;
      this.errorMessage = '';
      this.successMessage = '';
      this.actionLoadingId = order.id;
      const mutationId = createUsageWearMutationId();
      const payload = { client_mutation_id: mutationId };

      try {
        if (this.isOffline) {
          await this.enqueueUsageWear('START_USAGE_WEAR_ORDER', payload, { order_id: order.id });
          const started = { ...order, status: 'IN_INSPECTION' };
          this.upsertUsageWearOrder(started);
          this.openUsageWearLocal(started);
          this.successMessage = 'Inicio de desgaste guardado en la cola offline. Se enviará al recuperar cobertura.';
          this.$emit('usage-wear-queued', { operation: 'START_USAGE_WEAR_ORDER', order_id: order.id });
          return;
        }

        const response = await api.technician.startUsageWearOrder(order.id, payload);
        const data = response?.data && typeof response.data === 'object' ? response.data : (response || {});
        const started = {
          ...order,
          ...(data?.order || {}),
          status: data?.order?.status || 'IN_INSPECTION',
          wear_items: Array.isArray(data?.wear_items) ? data.wear_items : order.wear_items
        };
        this.upsertUsageWearOrder(started);
        this.openUsageWearLocal(started);
        this.$emit('inspection-started', started);
        this.successMessage = `Orden de desgaste ${started.order_code} iniciada. Dictamina cada componente.`;
        await this.loadRoute();
      } catch (error) {
        if (this.isUsageWearNetworkFailure(error)) {
          try {
            await this.enqueueUsageWear('START_USAGE_WEAR_ORDER', payload, { order_id: order.id });
            const started = { ...order, status: 'IN_INSPECTION' };
            this.upsertUsageWearOrder(started);
            this.openUsageWearLocal(started);
            this.successMessage = 'Inicio de desgaste guardado en la cola offline. Se enviará al recuperar cobertura.';
            this.$emit('usage-wear-queued', { operation: 'START_USAGE_WEAR_ORDER', order_id: order.id });
          } catch (queueError) {
            this.errorMessage = queueError?.message || 'No se pudo guardar el inicio de desgaste.';
          }
        } else {
          this.errorMessage = error?.message || 'No se pudo iniciar la orden de desgaste.';
        }
      } finally {
        this.actionLoadingId = null;
      }
    },

    validateUsageWearDecisions() {
      const editable = this.usageWearEditableItems;
      if (editable.length === 0) {
        return { error: 'La orden no tiene componentes pendientes de dictamen.' };
      }

      const items = [];
      for (const item of editable) {
        const decision = this.usageWearDecisions[item.id] || {};
        const outcome = String(decision.outcome || '').toUpperCase();
        if (outcome !== 'SERVICED_OR_REPLACED' && outcome !== 'DEFERRED') {
          return { error: `Selecciona un dictamen para cada componente pendiente (${item.component_name_snapshot || item.component_code_snapshot || 'componente'}).` };
        }
        const notes = String(decision.technician_notes || '').trim();
        if (outcome === 'DEFERRED' && notes.length < USAGE_WEAR_MIN_NOTES) {
          return { error: `El motivo del diferimiento debe tener al menos ${USAGE_WEAR_MIN_NOTES} caracteres.` };
        }
        items.push({
          item_id: Number(item.id),
          outcome,
          technician_notes: notes === '' ? null : notes
        });
      }

      return { items };
    },

    buildUsageWearCompletionPayload(items) {
      return {
        items,
        notes: String(this.usageWearCompletionNotes || '').trim() || null,
        completed_at: new Date().toISOString(),
        client_mutation_id: createUsageWearMutationId()
      };
    },

    async queueUsageWearCompletion(payload) {
      await this.enqueueUsageWear('COMPLETE_USAGE_WEAR_ORDER', payload, {
        order_id: this.usageWearOrder?.id
      });
      this.applyUsageWearStatus(this.usageWearOrder?.id, 'COMPLETED');
      this.pendingUsageWearMutations = await this.ensureUsageWearQueue().list(this.usageWearUserId);
      this.showUsageWearModal = false;
      this.successMessage = 'Cierre de desgaste guardado en la cola offline. Se enviará al recuperar cobertura.';
      this.$emit('usage-wear-queued', {
        operation: 'COMPLETE_USAGE_WEAR_ORDER',
        order_id: this.usageWearOrder?.id
      });
    },

    async submitUsageWearCompletion() {
      if (!this.usageWearOrder?.id) return;
      this.usageWearError = '';
      this.usageWearSuccess = '';
      const validation = this.validateUsageWearDecisions();
      if (validation.error) {
        this.usageWearError = validation.error;
        return;
      }

      const orderId = this.usageWearOrder.id;
      const payload = this.buildUsageWearCompletionPayload(validation.items);
      this.usageWearSubmitting = true;
      try {
        if (this.isOffline) {
          await this.queueUsageWearCompletion(payload);
          return;
        }

        let response;
        try {
          response = await api.technician.completeUsageWearOrder(orderId, payload);
        } catch (error) {
          if (!this.isUsageWearNetworkFailure(error)) throw error;
          await this.queueUsageWearCompletion(payload);
          return;
        }

        const data = response?.data && typeof response.data === 'object' ? response.data : (response || {});
        const completed = {
          ...this.usageWearOrder,
          ...(data?.order || {}),
          status: data?.order?.status || 'COMPLETED'
        };
        this.upsertUsageWearOrder(completed);
        this.showUsageWearModal = false;
        this.successMessage = data?.idempotent_replay === true
          ? 'Cierre de desgaste ya registrado: replay idempotente confirmado.'
          : `Orden de desgaste ${completed.order_code || ''} cerrada con dictamen.`;
        await this.loadRoute();
      } catch (error) {
        this.usageWearError = error?.message || 'No se pudo cerrar la orden de desgaste.';
      } finally {
        this.usageWearSubmitting = false;
      }
    },

    validateUsageWearReading() {
      const raw = this.usageWearReading?.counter_value;
      if (raw === '' || raw === null || raw === undefined) {
        return { error: 'Introduce el contador global en unidades.' };
      }
      const counter = Number(raw);
      if (!Number.isInteger(counter) || counter < 0 || counter > 999999999) {
        return { error: 'El contador debe ser un número entero entre 0 y 999999999 unidades.' };
      }
      const isReset = this.usageWearReading?.is_counter_reset === true;
      const notes = String(this.usageWearReading?.counter_reset_notes || '').trim();
      if (isReset && notes.length < USAGE_WEAR_MIN_NOTES) {
        return { error: `El motivo del reseteo debe tener al menos ${USAGE_WEAR_MIN_NOTES} caracteres.` };
      }

      return {
        payload: {
          counter_value: counter,
          is_counter_reset: isReset,
          counter_reset_notes: notes === '' ? null : notes,
          captured_at: new Date().toISOString(),
          client_mutation_id: createUsageWearMutationId()
        }
      };
    },

    queueUsageWearReading(payload) {
      return this.enqueueUsageWear('RECORD_MANUAL_USAGE_READING', payload, {
        machine_id: this.usageWearOrder?.machine_id
      });
    },

    async submitUsageWearReading() {
      if (!this.usageWearOrder?.machine_id) return;
      this.usageWearReadingError = '';
      this.usageWearReadingMessage = '';
      const validation = this.validateUsageWearReading();
      if (validation.error) {
        this.usageWearReadingError = validation.error;
        return;
      }

      this.usageWearReadingSubmitting = true;
      try {
        if (this.isOffline) {
          await this.queueUsageWearReading(validation.payload);
          this.usageWearReadingMessage = 'Lectura guardada en la cola offline. Se enviará al recuperar cobertura.';
          return;
        }

        let response;
        try {
          response = await api.technician.recordUsageReading(
            this.usageWearOrder.machine_id,
            validation.payload
          );
        } catch (error) {
          if (!this.isUsageWearNetworkFailure(error)) throw error;
          await this.queueUsageWearReading(validation.payload);
          this.usageWearReadingMessage = 'Lectura guardada en la cola offline. Se enviará al recuperar cobertura.';
          return;
        }

        const data = response?.data && typeof response.data === 'object' ? response.data : (response || {});
        this.usageWearReadingMessage = data?.idempotent_replay === true
          ? 'Lectura ya registrada: replay idempotente confirmado.'
          : 'Lectura manual de contador registrada en unidades.';
        this.usageWearReading = { counter_value: '', is_counter_reset: false, counter_reset_notes: '' };
      } catch (error) {
        this.usageWearReadingError = error?.message || 'No se pudo registrar la lectura manual.';
      } finally {
        this.usageWearReadingSubmitting = false;
      }
    },

    /**
     * Inicia formalmente la inspección in situ transicionando a IN_INSPECTION
     */
    async startInspection(order) {
      this.actionLoadingId = order.id;
      this.errorMessage = '';

      try {
        await api.technician.startPreventiveInspection(order.id);
        this.$emit('inspection-started', order);
        this.$emit('open-checklist', { ...order, status: 'IN_INSPECTION' });
        await this.loadRoute();
      } catch (err) {
        this.errorMessage = err.message || 'Error al iniciar la inspección in situ.';
      } finally {
        this.actionLoadingId = null;
      }
    },

    /**
     * Abre el checklist normativo (si ya está IN_INSPECTION)
     */
    openChecklist(order) {
      this.$emit('open-checklist', order);
    },

    /**
     * Abre el catálogo oportunista de la sede de la inspección en curso (Módulo 16,
     * RF-01.2, RNF-02): la vista de ruta monta el modal con su contexto de sedes.
     *
     * @param {{location?: Object}|null} order Orden preventiva activa.
     */
    openOpportunisticForOrder(order = null) {
      const locationId = Number(order?.location?.id ?? order?.location_id ?? 0);

      if (!(locationId > 0)) {
        return;
      }

      this.$emit('open-opportunistic', {
        location_id: locationId,
        location_name: order?.location?.name ?? ''
      });
    },

    /**
     * Texto de la tarjeta temporal «Sede recién visitada» (RF-01.2).
     *
     * @param {Object} location Sede habilitada por ventana de gracia.
     * @returns {string}
     */
    graceWindowLabel(location) {
      const minutes = graceRemainingMinutes(location);
      if (minutes <= 0) {
        return 'Sede recién visitada · ventana de gracia agotada';
      }

      return `Sede recién visitada · disponible ${minutes} min más`;
    },

    /**
     * Formatea el estado de la orden
     */
    getStatusChip(status) {
      const map = {
        PENDING_ASSIGNMENT: { label: 'Pendiente en Sede', bg: 'var(--color-warning-bg)', color: 'var(--color-warning-text)', icon: 'clock' },
        SCHEDULED: { label: 'Programada', bg: 'var(--color-primary-subtle)', color: 'var(--color-primary)', icon: 'calendar' },
        IN_INSPECTION: { label: 'En Inspección', bg: 'var(--color-info-bg)', color: 'var(--color-info-text)', icon: 'search' },
        EXPIRED: { label: 'Vencida Prioritaria', bg: 'var(--color-error-bg)', color: 'var(--color-error-text)', icon: 'alert-triangle' }
      };
      return map[status] || { label: status, bg: 'var(--color-canvas)', color: 'var(--color-slate)', icon: 'info' };
    }
  },
  template: `
    <div class="vg-technician-preventive-tab" style="display: flex; flex-direction: column; gap: 14px;">
      <!-- 1. Selector de Sede Actual / In Situ (EARS 2.3) -->
      <div style="background: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 12px 14px; box-shadow: 0 1px 3px rgba(0,0,0,0.04); display: flex; flex-direction: column; gap: 8px;">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <span style="font-size: 12px; font-weight: 700; color: var(--color-ink); text-transform: uppercase; display: flex; align-items: center; gap: 6px;">
            <VgIcon name="map-pin" size="sm" /> Tu Ubicación Actual (In Situ)
          </span>
          <button
            type="button"
            class="vg-btn"
            style="background: var(--color-canvas); border: 1px solid var(--color-hairline); min-height: 44px; min-width: 44px; padding: 0 10px; display: inline-flex; align-items: center; justify-content: center; gap: 4px; font-size: 12px; border-radius: var(--radius-interactive); cursor: pointer;"
            @click="loadRoute"
            :disabled="isLoading"
            title="Recargar ruta"
          >
            <VgIcon name="refresh-cw" size="sm" /> Actualizar
          </button>
        </div>

        <select
          v-model="selectedLocationId"
          @change="onLocationChange"
          class="vg-input"
          style="width: 100%; height: 44px; padding: 0 10px; border-radius: var(--radius-interactive); border: 1px solid var(--color-hairline); font-size: 16px; font-weight: 500; background: var(--color-canvas);"
          data-testid="select-tech-location"
        >
          <option :value="null">Todas las sedes (Ruta asignada general)</option>
          <option v-for="loc in locations" :key="loc.id" :value="loc.id">
            {{ loc.name }}{{ loc.address ? ' — ' + loc.address : '' }}
          </option>
        </select>
        <small style="font-size: 11px; color: var(--color-ink-muted);">
          Selecciona el edificio donde te encuentras para descubrir preventivos pendientes y autoasignártelos (Visita Oportunista).
        </small>
      </div>

      <!-- Alertas en pantalla -->
      <div v-if="successMessage" style="background: var(--color-success-bg); border: 1px solid var(--color-success-border); color: var(--color-success-text); padding: 10px 12px; border-radius: var(--radius-interactive); font-size: 13px; display: flex; justify-content: space-between; align-items: center;">
        <span style="display: inline-flex; align-items: center; gap: 6px;"><VgIcon name="check-circle" size="sm" /> {{ successMessage }}</span>
        <button type="button" @click="successMessage = ''" style="background: none; border: none; font-size: 14px; cursor: pointer; color: var(--color-success-text);" aria-label="Cerrar aviso"><VgIcon name="x" size="sm" /></button>
      </div>

      <div v-if="errorMessage" style="background: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px 12px; border-radius: var(--radius-interactive); font-size: 13px; display: flex; justify-content: space-between; align-items: center;">
        <span style="display: inline-flex; align-items: center; gap: 6px;"><VgIcon name="alert-triangle" size="sm" /> {{ errorMessage }}</span>
        <button type="button" @click="errorMessage = ''" style="background: none; border: none; font-size: 14px; cursor: pointer; color: var(--color-error-text);" aria-label="Cerrar aviso"><VgIcon name="x" size="sm" /></button>
      </div>

      <!-- 2. Resumen rápido de chips de ruta móvil -->
      <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;">
        <div style="background: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 8px; text-align: center;">
          <span style="font-size: 10px; font-weight: 700; color: var(--color-ink-muted); text-transform: uppercase; display: block;">Asignadas</span>
          <strong style="font-size: 18px; color: var(--color-ink);">{{ metrics.assigned }}</strong>
        </div>

        <div style="background: var(--color-success-bg); border: 1px solid var(--color-success-border); border-radius: var(--radius-card); padding: 8px; text-align: center;">
          <span style="font-size: 10px; font-weight: 700; color: var(--color-success-text); text-transform: uppercase; display: block;">En Curso</span>
          <strong style="font-size: 18px; color: var(--color-success-text);">{{ metrics.inInspection }}</strong>
        </div>

        <div style="background: var(--color-warning-bg); border: 1px solid var(--color-warning-border); border-radius: var(--radius-card); padding: 8px; text-align: center;">
          <span style="font-size: 10px; font-weight: 700; color: var(--color-warning-text); text-transform: uppercase; display: block;">Oportunistas</span>
          <strong style="font-size: 18px; color: var(--color-warning-text);">{{ metrics.opportunistic }}</strong>
        </div>
      </div>

      <!-- 3. SECCIÓN DESTACADA: VISITAS OPORTUNISTAS (EARS 2.3) -->
      <div
        v-if="opportunisticOrders.length > 0"
        style="background: var(--color-warning-bg); border: 2px dashed var(--color-warning); border-radius: var(--radius-card); padding: 14px; display: flex; flex-direction: column; gap: 10px;"
        data-testid="opportunistic-section"
      >
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <div style="display: flex; align-items: center; gap: 6px;">
            <VgIcon name="zap" size="md" />
            <strong style="font-size: 14px; color: var(--color-warning-text);">
              Visita Oportunista in situ ({{ opportunisticOrders.length }})
            </strong>
          </div>
          <span style="font-size: 10px; font-weight: bold; background: var(--color-warning-bg); color: var(--color-warning-text); padding: 2px 6px; border-radius: var(--radius-badge);">
            EARS 2.3
          </span>
        </div>

        <p style="margin: 0; font-size: 12px; color: var(--color-warning-text);">
          Hay máquinas pendientes de revisión en este mismo edificio. Aprovecha tu estancia para autoasignártelas inmediatamente:
        </p>

        <!-- Tarjetas de órdenes oportunistas -->
        <div style="display: flex; flex-direction: column; gap: 8px;">
          <div
            v-for="order in opportunisticOrders"
            :key="order.id"
            style="background: var(--color-surface-card); border: 1px solid var(--color-warning-border); border-radius: var(--radius-card); padding: 12px; display: flex; flex-direction: column; gap: 8px;"
            data-testid="opportunistic-card"
          >
            <div style="display: flex; justify-content: space-between; align-items: baseline;">
              <div>
                <strong style="font-size: 14px; color: var(--color-ink);">{{ order.machine?.code || ('ID #' + order.machine_id) }}</strong>
                <span style="font-size: 12px; color: var(--color-ink-muted); margin-left: 6px;">{{ order.machine?.model }}</span>
              </div>
              <span
                v-if="order.machine?.is_perishable || order.machine?.machine_type === 'PERISHABLE_FOOD'"
                style="background: var(--color-error-bg); color: var(--color-error-text); font-size: 10px; font-weight: bold; padding: 1px 6px; border-radius: var(--radius-badge);"
              >
                <VgIcon name="snowflake" size="sm" /> Perecedero
              </span>
            </div>

            <div style="font-size: 12px; color: var(--color-slate);">
              <VgIcon name="map-pin" size="sm" /> {{ order.location?.name }} — {{ order.machine?.floor_wing || 'Ubicación general' }}
            </div>
            <div
              v-if="isUsageWear(order)"
              data-testid="usage-wear-badge"
              style="font-size: 11px; font-weight: 700; color: var(--color-info-text);"
            >
              <VgIcon name="wrench" size="sm" /> Desgaste por Uso (USAGE_WEAR) · {{ orderWearItems(order).length }} componente(s)
            </div>
            <div
              v-if="isUsageWear(order)"
              data-testid="usage-wear-card-summary"
              style="display: flex; flex-direction: column; gap: 5px; padding: 8px 9px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-surface-1);"
            >
              <div
                v-for="item in orderWearItems(order)"
                :key="'opportunistic-wear-' + item.id"
                data-testid="usage-wear-component"
                style="display: flex; flex-direction: column; gap: 2px; font-size: 11px; color: var(--color-slate);"
              >
                <strong style="font-size: 12px; color: var(--color-ink);">{{ item.component_name_snapshot || item.component_code_snapshot }}</strong>
                <span>{{ wearItemPercent(item) }} % · {{ item.cycles_at_trigger }} / {{ item.cycle_limit_snapshot }} ciclos</span>
                <span
                  v-if="wearItemStockLabel(item)"
                  data-testid="usage-wear-stock"
                  style="color: var(--color-primary); font-weight: 600;"
                ><VgIcon name="package" size="sm" /> {{ wearItemStockLabel(item) }}</span>
              </div>
            </div>

            <div style="display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: var(--color-warning-text);">
              <span><VgIcon name="clock" size="sm" /> Límite sanitario: <strong>{{ order.due_date }}</strong></span>
            </div>

            <!-- Botón de autoasignación inmediata con un solo toque (EARS 2.3) -->
            <button
              type="button"
              class="vg-btn"
              style="width: 100%; min-height: 44px; background: var(--color-primary); color: var(--color-on-primary); font-weight: 700; font-size: 13px; border-radius: var(--radius-interactive); border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px; margin-top: 2px;"
              :disabled="actionLoadingId === order.id"
              @click="claimOrder(order)"
              data-testid="btn-claim-order"
            >
              <span v-if="actionLoadingId === order.id" style="display: inline-flex; align-items: center; gap: 6px;"><VgIcon name="clock" size="sm" /> Autoasignando...</span>
              <span v-else style="display: inline-flex; align-items: center; gap: 6px;"><VgIcon name="zap" size="sm" /> Autoasignar in situ (1 toque)</span>
            </button>
          </div>
        </div>
      </div>

      <!-- 3-bis. Tarjeta temporal de sede recién visitada (Módulo 16, RF-01.2):
           la inspección preventiva también habilita la avería oportunista. -->
      <div
        v-for="recent in recentLocations"
        :key="'recent-preventive-location-' + recent.location_id"
        class="vg-card vg-recent-location-card"
        data-testid="preventive-recent-location-card"
        style="border-left: 4px solid var(--color-primary); background: var(--color-surface-card); border-radius: var(--radius-card); padding: 12px 14px; display: flex; flex-direction: column; gap: 6px;"
      >
        <strong style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 14px; color: var(--color-ink);">
          <VgIcon name="building" size="sm" /> Sede recién visitada (30 min) · {{ recent.location_name }}
        </strong>
        <span style="font-size: 12px; color: var(--color-ink-muted);">
          {{ graceWindowLabel(recent) }} por si surge otra avería in situ.
        </span>
        <button
          type="button"
          class="vg-btn vg-btn-primary"
          style="width: 100%; min-height: 44px; font-size: 14px; font-weight: 600; border-radius: 4px;"
          data-testid="btn-preventive-recent-location-catalog"
          @click="openOpportunisticForOrder({ location: { id: recent.location_id, name: recent.location_name } })"
        >
          <VgIcon name="plus" size="sm" /> Otra máquina en esta sede
        </button>
      </div>

      <!-- 4. LISTADO PRINCIPAL: MIS INSPECCIONES ASIGNADAS -->
      <div style="display: flex; flex-direction: column; gap: 10px;">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <h4 style="margin: 0; font-size: 14px; font-weight: 700; color: var(--color-ink); text-transform: uppercase;">
            <VgIcon name="clipboard" size="sm" /> Mis Inspecciones en Ruta ({{ assignedOrders.length }})
          </h4>
        </div>

        <div v-if="isLoading" style="text-align: center; padding: 30px; color: var(--color-ink-muted); font-size: 13px;">
          <VgIcon name="clock" size="sm" /> Cargando ruta preventiva...
        </div>

        <div v-else-if="assignedOrders.length === 0" style="background: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 30px 16px; text-align: center; color: var(--color-ink-muted);">
          <span style="display: inline-flex; align-items: center; gap: 6px; justify-content: center;"><VgIcon name="check-circle" size="md" /> No tienes inspecciones preventivas pendientes de realización en esta ruta.</span>
        </div>

        <!-- Tarjetas de órdenes asignadas -->
        <div v-else style="display: flex; flex-direction: column; gap: 10px;">
          <div
            v-for="order in assignedOrders"
            :key="order.id"
            style="background: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 14px; box-shadow: 0 1px 3px rgba(0,0,0,0.04); display: flex; flex-direction: column; gap: 10px;"
            :style="{
              borderLeft: order.status === 'EXPIRED' ? '4px solid var(--color-error)' : order.status === 'IN_INSPECTION' ? '4px solid var(--color-primary)' : '4px solid var(--color-success)'
            }"
            data-testid="assigned-order-card"
          >
            <!-- Cabecera de la tarjeta -->
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
              <div>
                <div style="display: flex; align-items: center; gap: 6px;">
                  <strong style="font-size: 15px; color: var(--color-ink);">{{ order.machine?.code || ('ID #' + order.machine_id) }}</strong>
                  <span
                    v-if="order.machine?.is_perishable || order.machine?.machine_type === 'PERISHABLE_FOOD'"
                    style="background: var(--color-error-bg); color: var(--color-error-text); font-size: 10px; font-weight: bold; padding: 1px 6px; border-radius: var(--radius-badge);"
                  >
                    <VgIcon name="snowflake" size="sm" /> Perecedero
                  </span>
                </div>
                <div style="font-size: 12px; color: var(--color-ink-muted);">{{ order.machine?.model }}</div>
                <span
                  v-if="isUsageWear(order)"
                  data-testid="usage-wear-badge"
                  style="display: inline-flex; align-items: center; gap: 4px; margin-top: 5px; padding: 3px 7px; font-size: 10px; font-weight: 700; border-radius: var(--radius-interactive); background-color: var(--color-info-bg); color: var(--color-info-text);"
                ><VgIcon name="wrench" size="sm" /> Desgaste por Uso (USAGE_WEAR)</span>
              </div>

              <!-- Chip de Estado -->
              <span
                :style="{
                  background: getStatusChip(order.status).bg,
                  color: getStatusChip(order.status).color,
                  padding: '3px 8px',
                  borderRadius: '12px',
                  fontSize: '11px',
                  fontWeight: '700'
                }"
              >
                <VgIcon :name="getStatusChip(order.status).icon" size="sm" /> {{ getStatusChip(order.status).label }}
              </span>
            </div>

            <!-- Ubicación -->
            <div style="font-size: 13px; color: var(--color-slate); display: flex; align-items: center; gap: 6px;">
              <VgIcon name="building" size="sm" />
              <span><strong>{{ order.location?.name }}</strong> — {{ order.machine?.floor_wing || 'Planta general' }}</span>
            </div>

            <!-- Componentes de desgaste y stock M18 en unidades, sin importes -->
            <div
              v-if="isUsageWear(order)"
              data-testid="usage-wear-card-summary"
              style="display: flex; flex-direction: column; gap: 6px; padding: 9px 10px; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); background-color: var(--color-surface-1);"
            >
              <div
                v-for="item in orderWearItems(order)"
                :key="'wear-summary-' + item.id"
                data-testid="usage-wear-component"
                style="display: flex; flex-direction: column; gap: 2px; font-size: 11px; color: var(--color-slate);"
              >
                <strong style="font-size: 12px; color: var(--color-ink);">{{ item.component_name_snapshot || item.component_code_snapshot }}</strong>
                <span>{{ wearItemPercent(item) }} % del límite · {{ item.cycles_at_trigger }} / {{ item.cycle_limit_snapshot }} ciclos · {{ item.days_since_reset_at_trigger }} días</span>
                <span
                  v-if="wearItemStockLabel(item)"
                  data-testid="usage-wear-stock"
                  style="color: var(--color-primary); font-weight: 600;"
                ><VgIcon name="package" size="sm" /> {{ wearItemStockLabel(item) }}</span>
              </div>
            </div>

            <!-- Datos de programación y orden -->
            <div style="background: var(--color-canvas); padding: 8px 10px; border-radius: var(--radius-interactive); font-size: 12px; display: flex; justify-content: space-between; align-items: center; color: var(--color-slate);">
              <span>Orden: <strong>{{ order.order_code }}</strong></span>
              <span :style="{ color: order.status === 'EXPIRED' ? 'var(--color-error-text)' : 'var(--color-slate)', fontWeight: order.status === 'EXPIRED' ? '700' : 'normal' }">
                Límite: {{ order.due_date }}
              </span>
            </div>

            <!-- Botones de Acción Móviles (Targets táctiles >= 44px, RNF-01) -->
            <div style="display: flex; gap: 8px; margin-top: 4px;">
              <!-- USAGE_WEAR: inicio y dictamen propios, jamás el check-list sanitario M05 -->
              <button
                v-if="isUsageWear(order)"
                type="button"
                class="vg-btn"
                style="flex: 1; min-height: 44px; background: var(--color-primary); color: var(--color-on-primary); font-weight: 700; font-size: 14px; border-radius: var(--radius-interactive); border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px;"
                :disabled="actionLoadingId === order.id"
                @click="order.status === 'IN_INSPECTION' ? openUsageWear(order) : startUsageWear(order)"
                :data-testid="order.status === 'IN_INSPECTION' ? 'btn-open-usage-wear' : 'btn-start-usage-wear'"
              >
                <span v-if="actionLoadingId === order.id" style="display: inline-flex; align-items: center; gap: 6px;"><VgIcon name="clock" size="sm" /> Guardando...</span>
                <span v-else-if="order.status === 'IN_INSPECTION'" style="display: inline-flex; align-items: center; gap: 6px;"><VgIcon name="wrench" size="sm" /> Dictaminar Componentes</span>
                <span v-else style="display: inline-flex; align-items: center; gap: 6px;"><VgIcon name="wrench" size="sm" /> Iniciar Desgaste</span>
              </button>

              <!-- Caso 1: Orden SCHEDULED o EXPIRED -> Iniciar Inspección -->
              <button
                v-else-if="['SCHEDULED', 'EXPIRED'].includes(order.status)"
                type="button"
                class="vg-btn"
                style="flex: 1; min-height: 44px; background: var(--color-primary); color: var(--color-on-primary); font-weight: 700; font-size: 14px; border-radius: var(--radius-interactive); border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px;"
                :disabled="actionLoadingId === order.id"
                @click="startInspection(order)"
                data-testid="btn-start-inspection"
              >
                <span v-if="actionLoadingId === order.id" style="display: inline-flex; align-items: center; gap: 6px;"><VgIcon name="clock" size="sm" /> Iniciando...</span>
                <span v-else style="display: inline-flex; align-items: center; gap: 6px;"><VgIcon name="play" size="sm" /> Iniciar Inspección</span>
              </button>

              <!-- Caso 2: Orden ya IN_INSPECTION -> Continuar Checklist -->
              <button
                v-else-if="order.status === 'IN_INSPECTION'"
                type="button"
                class="vg-btn"
                style="flex: 1; min-height: 44px; background: var(--color-success); color: var(--color-on-primary); font-weight: 700; font-size: 14px; border-radius: var(--radius-interactive); border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px;"
                @click="openChecklist(order)"
                data-testid="btn-open-checklist"
              >
                <VgIcon name="clipboard" size="sm" /> Completar Checklist Sanitario
              </button>
            </div>

            <!-- Entrada oportunista desde la inspección en curso (Módulo 16, RF-01.2) -->
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              style="width: 100%; min-height: 44px; font-size: 13px; font-weight: 600; border-radius: 4px; display: flex; align-items: center; justify-content: center; gap: 6px;"
              data-testid="btn-preventive-opportunistic"
              @click="openOpportunisticForOrder(order)"
            >
              <VgIcon name="plus" size="sm" /> Otra máquina en esta sede
            </button>
          </div>
        </div>
      </div>

      <!-- 5. Modal de ejecución USAGE_WEAR en hoja móvil protegida -->
      <ModalDialog
        :model-value="showUsageWearModal"
        :mobile-sheet="true"
        :close-on-backdrop="!usageWearDraftIsDirty"
        :close-on-escape="!usageWearDraftIsDirty"
        :show-close-button="!usageWearDraftIsDirty"
        title="Desgaste por Uso (USAGE_WEAR)"
        :subtitle="(usageWearOrder?.machine?.code || ('Máquina #' + (usageWearOrder?.machine_id || '—'))) + ' · ' + (usageWearOrder?.order_code || '—')"
        size="md"
        @update:model-value="handleUsageWearVisibility"
      >
        <div data-testid="modal-usage-wear" style="display: flex; flex-direction: column; gap: 10px;">

          <p
            v-if="isOffline"
            data-testid="usage-wear-offline"
            style="margin: 10px 0 0 0; padding: 8px 10px; font-size: 12px; border-radius: var(--radius-interactive); background-color: var(--color-warning-bg); color: var(--color-warning-text);"
          >
            Sin cobertura: el inicio, el dictamen y la lectura se guardan en la cola del dispositivo y se reenviarán con la misma mutación idempotente.
          </p>

          <p
            v-if="usageWearError"
            data-testid="usage-wear-error"
            style="margin: 10px 0 0 0; padding: 8px 10px; font-size: 12px; border-radius: var(--radius-interactive); background-color: var(--color-error-bg); color: var(--color-error-text);"
          >{{ usageWearError }}</p>
          <p
            v-if="usageWearSuccess"
            data-testid="usage-wear-success"
            style="margin: 10px 0 0 0; padding: 8px 10px; font-size: 12px; border-radius: var(--radius-interactive); background-color: var(--color-success-bg); color: var(--color-success-text);"
          >{{ usageWearSuccess }}</p>

          <p v-if="usageWearLoading" style="margin: 12px 0 0 0; font-size: 13px; color: var(--color-ink-muted);">
            Cargando los componentes de la orden…
          </p>

          <div v-else style="display: flex; flex-direction: column; gap: 10px; margin-top: 12px;">
            <p style="margin: 0; font-size: 11px; color: var(--color-ink-muted);">
              Cada componente PENDING exige SERVICED_OR_REPLACED o DEFERRED; RESOLVED_EXTERNALLY se muestra en solo lectura.
            </p>
            <article
              v-for="item in usageWearItems"
              :key="'wear-decision-' + item.id"
              data-testid="usage-wear-decision"
              style="display: flex; flex-direction: column; gap: 8px; padding: 10px; border: 1px solid var(--color-hairline); border-radius: var(--radius-card);"
            >
              <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;">
                <div style="min-width: 0;">
                  <strong style="display: block; font-size: 13px; color: var(--color-ink);">
                    {{ item.component_name_snapshot || item.component_code_snapshot }}
                  </strong>
                  <span style="display: block; font-size: 11px; color: var(--color-ink-muted);">
                    {{ wearItemPercent(item) }} % · {{ item.cycles_at_trigger }} / {{ item.cycle_limit_snapshot }} ciclos · {{ item.days_since_reset_at_trigger }} días desde el reseteo
                  </span>
                </div>
                <span
                  :style="{
                    padding: '2px 7px',
                    borderRadius: 'var(--radius-interactive)',
                    fontSize: '10px',
                    fontWeight: '700',
                    backgroundColor: wearStageBadge(item).bg,
                    color: wearStageBadge(item).color
                  }"
                >{{ wearStageBadge(item).icon }} {{ wearStageBadge(item).label }}</span>
              </div>

              <div style="display: flex; flex-wrap: wrap; gap: 5px; font-size: 10px; color: var(--color-slate);">
                <span
                  v-if="item.spare_part_name_snapshot || item.spare_part_code_snapshot"
                  style="padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-surface-1);"
                ><VgIcon name="package" size="sm" /> {{ item.spare_part_name_snapshot || item.spare_part_code_snapshot }}</span>
                <span
                  v-if="wearItemStockLabel(item)"
                  data-testid="usage-wear-stock"
                  style="padding: 2px 6px; border-radius: var(--radius-interactive); background-color: var(--color-primary-subtle); color: var(--color-primary); font-weight: 600;"
                ><VgIcon name="package" size="sm" /> {{ wearItemStockLabel(item) }}</span>
                <span
                  :style="{
                    padding: '2px 6px',
                    borderRadius: 'var(--radius-interactive)',
                    backgroundColor: wearOutcomeBadge(item).bg,
                    color: wearOutcomeBadge(item).color,
                    fontWeight: '600'
                  }"
                >{{ wearOutcomeBadge(item).icon }} {{ wearOutcomeBadge(item).label }}</span>
              </div>

              <template v-if="item.outcome === 'PENDING'">
                <label style="display: flex; flex-direction: column; gap: 4px; font-size: 11px; font-weight: 600; color: var(--color-slate);">
                  Dictamen obligatorio
                  <select
                    v-model="usageWearDecisions[item.id].outcome"
                    class="vg-select"
                    style="min-height: 44px; width: 100%; border-radius: var(--radius-interactive); border: 1px solid var(--color-hairline); background-color: var(--color-surface-card); color: var(--color-slate);"
                  >
                    <option value="">Selecciona un dictamen…</option>
                    <option value="SERVICED_OR_REPLACED">Intervenido o sustituido</option>
                    <option value="DEFERRED">Diferido</option>
                  </select>
                </label>
                <label style="display: flex; flex-direction: column; gap: 4px; font-size: 11px; font-weight: 600; color: var(--color-slate);">
                  Motivo / notas del técnico <span style="font-weight: 400; color: var(--color-ink-muted);">(obligatorio al diferir, 20–500 caracteres)</span>
                  <textarea
                    v-model="usageWearDecisions[item.id].technician_notes"
                    rows="2"
                    maxlength="500"
                    style="min-height: 44px; width: 100%; box-sizing: border-box; resize: vertical; padding: 8px; border-radius: var(--radius-interactive); border: 1px solid var(--color-hairline); background-color: var(--color-surface-card); color: var(--color-slate); font-family: var(--font-body); font-size: 12px;"
                  ></textarea>
                </label>
              </template>
              <p
                v-else
                style="margin: 0; padding: 7px 8px; font-size: 11px; border-radius: var(--radius-interactive); background-color: var(--color-info-bg); color: var(--color-info-text);"
              >
                {{ wearOutcomeBadge(item).label }} · no editable (resuelto antes del cierre)
                <template v-if="item.technician_notes"> · {{ item.technician_notes }}</template>
              </p>
            </article>

            <label style="display: flex; flex-direction: column; gap: 4px; font-size: 11px; font-weight: 600; color: var(--color-slate);">
              Notas generales del cierre <span style="font-weight: 400; color: var(--color-ink-muted);">(opcional)</span>
              <textarea
                v-model="usageWearCompletionNotes"
                rows="2"
                maxlength="500"
                style="min-height: 44px; width: 100%; box-sizing: border-box; resize: vertical; padding: 8px; border-radius: var(--radius-interactive); border: 1px solid var(--color-hairline); background-color: var(--color-surface-card); color: var(--color-slate); font-family: var(--font-body); font-size: 12px;"
              ></textarea>
            </label>

            <button
              type="button"
              class="vg-btn vg-btn-primary"
              style="width: 100%; min-height: 44px; font-size: 14px; font-weight: 700; border-radius: var(--radius-interactive);"
              data-testid="btn-complete-usage-wear"
              :disabled="usageWearSubmitting || usageWearEditableItems.length === 0"
              @click="submitUsageWearCompletion"
            >
              <template v-if="usageWearSubmitting"><VgIcon name="clock" size="sm" /><span>Cerrando…</span></template><template v-else><VgIcon name="check" size="sm" /><span>Dictaminar y cerrar orden</span></template>
            </button>

            <section
              data-testid="usage-wear-reading"
              style="display: flex; flex-direction: column; gap: 8px; padding: 10px; border: 1px solid var(--color-hairline); border-radius: var(--radius-card); background-color: var(--color-surface-1);"
            >
              <div>
                <strong style="display: block; font-size: 12px; color: var(--color-ink);"><VgIcon name="clipboard" size="sm" /> Lectura manual opcional del contador</strong>
                <span style="display: block; font-size: 11px; color: var(--color-ink-muted);">En unidades, sin importes. Si el contador se ha reiniciado, declara el motivo.</span>
              </div>
              <label style="display: flex; flex-direction: column; gap: 4px; font-size: 11px; font-weight: 600; color: var(--color-slate);">
                Contador global (unidades)
                <input
                  v-model="usageWearReading.counter_value"
                  type="number"
                  inputmode="numeric"
                  min="0"
                  max="999999999"
                  step="1"
                  data-testid="input-usage-wear-counter"
                  style="min-height: 44px; width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: var(--radius-interactive); border: 1px solid var(--color-hairline); background-color: var(--color-surface-card); color: var(--color-slate); font-family: var(--font-body); font-size: 13px;"
                />
              </label>
              <label style="display: flex; align-items: center; gap: 8px; min-height: 44px; font-size: 12px; color: var(--color-slate);">
                <input v-model="usageWearReading.is_counter_reset" type="checkbox" />
                El contador se ha reiniciado
              </label>
              <label
                v-if="usageWearReading.is_counter_reset"
                style="display: flex; flex-direction: column; gap: 4px; font-size: 11px; font-weight: 600; color: var(--color-slate);"
              >
                Motivo del reseteo (20–500 caracteres)
                <textarea
                  v-model="usageWearReading.counter_reset_notes"
                  rows="2"
                  maxlength="500"
                  data-testid="input-usage-wear-reset-notes"
                  style="min-height: 44px; width: 100%; box-sizing: border-box; resize: vertical; padding: 8px; border-radius: var(--radius-interactive); border: 1px solid var(--color-hairline); background-color: var(--color-surface-card); color: var(--color-slate); font-family: var(--font-body); font-size: 12px;"
                ></textarea>
              </label>
              <button
                type="button"
                class="vg-btn vg-btn-secondary"
                style="width: 100%; min-height: 44px; font-size: 13px; font-weight: 600; border-radius: var(--radius-interactive);"
                data-testid="btn-submit-usage-wear-reading"
                :disabled="usageWearReadingSubmitting"
                @click="submitUsageWearReading"
              ><template v-if="usageWearReadingSubmitting"><VgIcon name="clock" size="sm" /><span>Enviando…</span></template><template v-else>Guardar lectura de contador</template></button>
              <p v-if="usageWearReadingError" style="margin: 0; font-size: 11px; color: var(--color-error-text);">{{ usageWearReadingError }}</p>
              <p v-if="usageWearReadingMessage" style="margin: 0; font-size: 11px; color: var(--color-success-text);">{{ usageWearReadingMessage }}</p>
            </section>
          </div>
        </div>
        <template #footer>
          <button
            type="button"
            class="vg-btn vg-btn-secondary"
            style="min-height: 48px;"
            data-testid="btn-close-usage-wear"
            @click="closeUsageWear"
          >Cerrar</button>
        </template>
      </ModalDialog>
    </div>
  `
};
export default TechnicianPreventiveRouteTab;
