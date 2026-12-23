/**
 * VendGuard - LocationPortalView (LocationPortalView.js)
 *
 * Portal for Location Responsible (RF-01, RF-02, RNF-02, T-34).
 * «Estudio Cálido» edition (M46, T-M46-03): zero hex literals, zero emojis,
 * line icons via VgIcon, editorial State A, single site header, underlined
 * section tabs, non-destructive refresh error banner and actionable empty state.
 *
 * Allows the informant/concierge to:
 * 1. Log in swiftly using site code (e.g. 'SEDE-BCN-01') and centre access code.
 * 2. View all machines installed in their building laid out in a card grid.
 * 3. Clearly differentiate between operational machines and those with active incidents.
 * 4. Filter by status (All, Active Incidents, Operational).
 * 5. Trigger report, comment or reopen workflows.
 * 6. Supervise sanitary certificates and hand over refund envelopes with the
 *    pickup PIN (RF-PREV-06, RF-PREV-07, RF-REF-06).
 * 7. Offer the optional informant mailbox on the report form, always with the
 *    site's official address as the copy that the centre never loses (RF-02.2,
 *    RF-02.3).
 */

import { api } from '../api.js';
import { store } from '../store.js';
import { VgIcon } from '../components/VgIcon.js';
import { MachineCard } from '../components/MachineCard.js';
import { IncidentCommentThreadModal } from '../components/IncidentCommentThreadModal.js';
import { IncidentReportModal } from '../components/IncidentReportModal.js';
import { ReopenTicketModal } from '../components/ReopenTicketModal.js';
import { SatisfactionSurveyModal } from '../components/SatisfactionSurveyModal.js';
import { SiteSanitaryStatusTab } from '../components/SiteSanitaryStatusTab.js';
import { SanitaryCertificateModal } from '../components/SanitaryCertificateModal.js';
import { SiteGlobalCertificateModal } from '../components/SiteGlobalCertificateModal.js';
import { LocationRefundsTab } from '../components/LocationRefundsTab.js';
import { LocationServiceHistoryTab } from '../components/LocationServiceHistoryTab.js';
import { ServiceSheetModal } from '../components/ServiceSheetModal.js';
import { isPendingInfoStatus, AMBER_TECHNICAL_TOKENS } from '../utils/IncidentStatusPermissions.js';
import { PAUSE_REASON_CATEGORIES } from '../components/PendingInfoPauseModal.js';

export const LocationPortalView = {
  name: 'LocationPortalView',
  components: {
    VgIcon,
    MachineCard,
    IncidentCommentThreadModal,
    IncidentReportModal,
    ReopenTicketModal,
    SiteSanitaryStatusTab,
    SanitaryCertificateModal,
    SiteGlobalCertificateModal,
    LocationRefundsTab,
    LocationServiceHistoryTab,
    ServiceSheetModal,
    SatisfactionSurveyModal
  },
  emits: ['report-incident', 'open-comments', 'reopen-incident'],
  props: {
    /** Código de sede con el que aterriza el enlace de seguimiento del correo. */
    initialSiteCode: {
      type: String,
      default: ''
    },
    /** Expediente citado en el correo; abre su hilo tras identificarse. */
    initialTicketCode: {
      type: String,
      default: ''
    }
  },
  data() {
    return {
      siteCodeInput: '',
      deepLinkHandled: false,
      accessCodeInput: '',
      loginError: '',
      isLoggingIn: false,
      machines: [],
      isLoadingMachines: false,
      machinesError: '',
      activePortalTab: 'machines', // 'machines' | 'sanitary' | 'refunds' | 'history'
      activeFilter: 'all', // 'all' | 'incident' | 'operational'
      selectedMachine: null,
      showReportModal: false,
      showCommentsModal: false,
      showReopenModal: false,
      showSanitaryCertModal: false,
      showGlobalCertModal: false,
      selectedCertMachineCode: '',
      /** Episodios resueltos sin valorar de la sede (Módulo 20, RF-05.1). */
      pendingSurveys: [],
      /** Total real de pendientes: no se recorta al tope de 20 de la lista. */
      pendingSurveyTotal: 0,
      isLoadingSurveys: false,
      showSurveyModal: false,
      /** Albarán previo de una reapertura abierto desde la tarjeta (QA-1). */
      showPreviousSheetModal: false,
      previousSheetIncidentId: null
    };
  },
  computed: {
    isAuthenticated() {
      return store.isSiteSession && store.state.location !== null;
    },
    location() {
      return store.state.location;
    },
    /** Nivel contractual de la sede autenticada (Módulo 30, RF-07.3). */
    locationSlaLabel() {
      const direct = this.location?.sla_tier_label;
      if (typeof direct === 'string' && direct.trim() !== '') {
        return direct;
      }
      const labels = {
        STANDARD: 'Estándar',
        PRIORITY_CORPORATE: 'Prioritario Corporativo',
        CRITICAL_INFRASTRUCTURE_24_7: 'Infraestructura Crítica 24x7'
      };
      return labels[this.location?.sla_tier] || '';
    },
    filteredMachines() {
      if (this.activeFilter === 'incident') {
        return this.machines.filter(m => m.active_incident !== null);
      }
      if (this.activeFilter === 'operational') {
        return this.machines.filter(m => m.active_incident === null);
      }
      return this.machines;
    },
    totalCount() {
      return this.machines.length;
    },
    incidentCount() {
      return this.machines.filter(m => m.active_incident !== null).length;
    },
    operationalCount() {
      return this.machines.filter(m => m.active_incident === null).length;
    },
    /**
     * Máquinas de la sede con una avería en estado PENDING_INFO (RF-05.1).
     */
    pendingInfoMachines() {
      return this.machines.filter(m => m.active_incident && isPendingInfoStatus(m.active_incident.status));
    },
    /**
     * Primera máquina con avería en pausa de información para destacar en cabecera si existe.
     */
    firstPendingInfoMachine() {
      return this.pendingInfoMachines[0] || null;
    },
    /**
     * Etiqueta descriptiva de la causa de pausa de la primera máquina pausada.
     */
    firstPendingInfoReasonLabel() {
      const inc = this.firstPendingInfoMachine?.active_incident;
      if (!inc) return '';
      const direct = inc.pending_info_reason_category_label;
      if (direct && typeof direct === 'string' && direct.trim() !== '') {
        return direct;
      }
      const raw = inc.pending_info_reason_category;
      if (raw) {
        const found = PAUSE_REASON_CATEGORIES.find(c => c.value === raw);
        if (found) return found.label;
      }
      return 'Información pendiente de la sede';
    },
    amberTokens() {
      return AMBER_TECHNICAL_TOKENS;
    },
    /**
     * Avería activa cuya tarjeta abrió el hilo de conversación (Módulo 10).
     */
    activeCommentIncident() {
      return this.selectedMachine?.active_incident || null;
    },
    /**
     * Identificador numérico del expediente abierto en el hilo de conversación.
     */
    activeCommentIncidentId() {
      return this.activeCommentIncident?.id ?? null;
    },
    /**
     * Código de ticket visible del expediente abierto en el hilo.
     */
    activeCommentTicketCode() {
      return this.activeCommentIncident?.ticket_code ?? null;
    },
    /**
     * Aviso persistente de valoraciones pendientes (RF-05.2). Se construye con
     * el total real del servidor: con 25 pendientes dice 25, no el tope de 20
     * que devuelve la lista.
     */
    surveyNotice() {
      const total = Number(this.pendingSurveyTotal) || 0;
      if (total <= 0) return '';
      return `Tiene ${total} ${total === 1 ? 'servicio' : 'servicios'} por valorar`;
    }
  },
  created() {
    // El enlace del correo de seguimiento llega con la sede en la URL: el
    // formulario se abre con el código puesto y sólo falta la clave de centro
    // entregada en mano (RF-01). Sin deep link el campo queda vacío, como antes.
    const site = String(this.initialSiteCode || '').trim();
    if (site !== '') {
      this.siteCodeInput = site.toUpperCase();
    }
  },
  mounted() {
    if (this.isAuthenticated && this.location?.site_code) {
      this.loadMachines();
      this.loadPendingSurveys();
    }
  },
  methods: {
    /**
     * Authenticates the location responsible with the two site credentials (RF-01):
     * the site code identifies the centre and the access code — handed over in person
     * by coordination — is the credential that opens the portal.
     */
    async handleSiteLogin() {
      const code = this.siteCodeInput.trim().toUpperCase();
      if (!code) {
        this.loginError = 'Por favor, introduzca un código de sede válido (ej: SEDE-BCN-01).';
        this.focusLoginError();
        return;
      }

      const accessCode = this.accessCodeInput.trim();
      if (!accessCode) {
        this.loginError = 'Introduzca la clave de centro entregada por el servicio técnico.';
        this.focusLoginError();
        return;
      }

      this.loginError = '';
      this.isLoggingIn = true;
      store.setLoading(true);

      try {
        const response = await api.auth.siteLogin(code, accessCode);
        store.setSiteSession(response.location, response.token);
        this.siteCodeInput = '';
        this.accessCodeInput = '';
        await this.loadMachines();
        await this.loadPendingSurveys();
      } catch (err) {
        this.loginError = err.message || 'Código o clave no reconocidos. Contacte con el servicio técnico.';
        this.focusLoginError();
      } finally {
        this.isLoggingIn = false;
        store.setLoading(false);
      }
    },

    /** Lleva el foco al mensaje de error para que el lector de pantalla y el teclado lo alcancen. */
    focusLoginError() {
      const focusAlert = () => {
        const alert = this.$refs && this.$refs.siteLoginError;
        if (alert && typeof alert.focus === 'function') {
          alert.focus();
        }
      };

      if (typeof this.$nextTick === 'function') {
        this.$nextTick(focusAlert);
      } else {
        focusAlert();
      }
    },

    /** Plazo objetivo comprometido del aviso, en horas/minutos (RF-07.3). */
    slaTargetLabel(minutes) {
      const total = Number(minutes);
      if (!Number.isFinite(total) || total <= 0) {
        return '—';
      }
      const hours = Math.floor(total / 60);
      const rest = total % 60;
      return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
    },

    /** Fecha de vencimiento legible para el Responsable de Sede. */
    formatPortalDeadline(value) {
      const date = new Date(String(value ?? ''));
      if (Number.isNaN(date.getTime())) {
        return '';
      }
      return date.toLocaleString('es-ES', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    },

    /**
     * Loads machines for the current authenticated location
     */
    async loadMachines() {
      if (!this.location?.site_code) return;

      this.isLoadingMachines = true;
      this.machinesError = '';
      store.setLoading(true);

      try {
        const data = await api.locations.getMachines(this.location.site_code);
        this.machines = Array.isArray(data) ? data : [];
        this.openDeepLinkedIncident();
      } catch (err) {
        this.machinesError = err.message || 'Error al cargar las máquinas de la sede.';
      } finally {
        this.isLoadingMachines = false;
        store.setLoading(false);
      }
    },

    /**
     * Consulta los episodios resueltos sin valorar de la sede (RF-05.1, R3).
     *
     * Solo alimenta el aviso persistente y el modal: no abre la encuesta por sí
     * mismo. La persona decide cuándo valorar con «Valorar servicio», de modo que
     * un pendiente no interrumpe la primera visión del panel.
     */
    async loadPendingSurveys() {
      if (!this.isAuthenticated) return;

      this.isLoadingSurveys = true;
      try {
        const data = await api.satisfaction.getPending();
        this.pendingSurveys = Array.isArray(data?.items) ? data.items : [];
        this.pendingSurveyTotal = Number(data?.pending_total ?? this.pendingSurveys.length) || 0;
      } catch (err) {
        // La encuesta no puede tumbar el portal: sin listado no hay aviso.
        this.pendingSurveys = [];
        this.pendingSurveyTotal = 0;
      } finally {
        this.isLoadingSurveys = false;
      }
    },

    openSurveyModal() {
      this.showSurveyModal = true;
    },

    closeSurveyModal() {
      this.showSurveyModal = false;
    },

    /**
     * Una valoración enviada retira el episodio y vuelve a consultar el listado
     * (RF-05.5): el modal pasa al siguiente o queda en su estado vacío.
     */
    async onSurveySubmitted(payload) {
      const incidentId = payload?.incidentId ?? null;
      if (incidentId !== null) {
        this.pendingSurveys = this.pendingSurveys.filter(
          (episode) => Number(episode?.incident_id) !== Number(incidentId)
        );
      }
      await this.loadPendingSurveys();
    },

    /**
     * Abre el hilo del expediente citado en el correo de seguimiento.
     *
     * El botón «Abrir el Portal de Sede» lleva `?site=…&ticket=…`; una vez
     * identificado el centro, la tarjeta de esa máquina es la que el usuario
     * venía a leer. Se hace una sola vez por montaje: cerrar el hilo no debe
     * reabrirlo en la siguiente recarga de la lista.
     */
    openDeepLinkedIncident() {
      const ticket = String(this.initialTicketCode || '').trim();
      if (ticket === '' || this.deepLinkHandled) {
        return;
      }

      const machine = this.machines.find(
        m => m && m.active_incident && m.active_incident.ticket_code === ticket
      );
      if (!machine) {
        return;
      }

      this.deepLinkHandled = true;
      this.onOpenComments(machine);
    },

    setFilter(filter) {
      this.activeFilter = filter;
    },

    onReport(machine) {
      this.selectedMachine = machine;
      this.showReportModal = true;
      this.$emit('report-incident', machine);
    },

    /**
     * Abre el hilo de conversación del expediente activo desde la insignia de la
     * tarjeta (RF-01.1, RF-01.2). El modal se monta con el canal 'SITE_MANAGER':
     * al ser responsable de sede solo recibe y publica comentarios públicos
     * (RF-02.1, RF-03.2, Art. V.4).
     */
    onOpenComments(machine) {
      this.selectedMachine = machine;
      this.showCommentsModal = true;
      this.$emit('open-comments', machine);
    },

    /**
     * Cierre del hilo: libera la selección para que la próxima tarjeta pulsada
     * vuelva a fijar su expediente.
     */
    onCloseComments() {
      this.showCommentsModal = false;
      this.selectedMachine = null;
    },

    onReopen(machine) {
      this.selectedMachine = machine;
      this.showReopenModal = true;
      this.$emit('reopen-incident', machine);
    },

    onIncidentCreated() {
      this.loadMachines();
    },

    onCommentAdded() {
      this.loadMachines();
    },

    onIncidentReopened() {
      this.loadMachines();
    },

    onCreateNewTicketFromExpired(machine) {
      this.selectedMachine = machine;
      this.showReportModal = true;
    },

    setPortalTab(tab) {
      this.activePortalTab = tab;
    },

    onViewMachineCertificate(machineCode) {
      this.selectedCertMachineCode = machineCode;
      this.showSanitaryCertModal = true;
    },

    onViewGlobalCertificate() {
      this.showGlobalCertModal = true;
    },

    /**
     * Abre el albarán de la visita anterior de una reapertura (Módulo 43, QA-1).
     * La tarjeta solo ofrece la puerta cuando el servidor publica la hoja previa.
     */
    onPreviousServiceSheet(machine) {
      const incidentId = Number(machine?.active_incident?.id) || null;
      if (incidentId === null) {
        return;
      }
      this.previousSheetIncidentId = incidentId;
      this.showPreviousSheetModal = true;
    }
  },
  template: `
    <div class="vg-location-portal" style="max-width: 1200px; margin: 0 auto; padding: 24px 16px;">
      <!-- ================================================================= -->
      <!-- STATE A: UNAUTHENTICATED SITE LOGIN FORM (editorial card)         -->
      <!-- ================================================================= -->
      <div
        v-if="!isAuthenticated"
        class="vg-card vg-location-portal-login"
        style="max-width: 440px; margin: 40px auto; padding: 32px 24px;"
      >
        <div style="text-align: center; margin-bottom: 24px;">
          <div
            style="width: 48px; height: 48px; border-radius: var(--radius-interactive); background-color: var(--color-primary); display: inline-flex; align-items: center; justify-content: center; color: var(--color-surface-card); font-size: 24px; font-weight: 700; margin-bottom: 12px; font-family: var(--font-display);"
          >
            V
          </div>
          <h1 style="font-family: var(--font-display); font-size: 22px; font-weight: 700; color: var(--color-ink); margin: 0;">
            Portal del Responsable
          </h1>
          <p style="font-family: var(--font-body); font-size: 14px; color: var(--color-ink-muted); margin-top: 6px;">
            Introduce el código de tu sede y la clave de centro entregada por el servicio técnico.
          </p>
          <div style="margin-top: 10px;">
            <a
              href="/docs/guia_rapida_por_rol_a4.html#guia-sede"
              target="_blank"
              rel="noopener"
              class="vg-btn vg-btn-secondary vg-btn-sm"
              title="Abrir guía rápida del Responsable de Sede (A4 imprimible)"
              aria-label="Guía rápida del Responsable de Sede"
              data-testid="link-role-guide-login-sede"
            >
              <VgIcon name="book-open" size="sm" />
              <span>Guía rápida de sede</span>
            </a>
          </div>
        </div>

        <form @submit.prevent="handleSiteLogin">
          <!-- Site Code Input -->
          <div style="margin-bottom: 16px;">
            <label for="site-code-input" class="vg-label">
              Código de Sede / Edificio
            </label>
            <input
              id="site-code-input"
              v-model="siteCodeInput"
              type="text"
              class="vg-input"
              placeholder="Ej: SEDE-BCN-01"
              autocapitalize="characters"
              style="text-transform: uppercase; font-family: monospace; font-weight: 600; letter-spacing: 0.05em; font-variant-numeric: tabular-nums;"
              :disabled="isLoggingIn"
              required
            />
          </div>

          <!-- Access Code Input (S-4: centre credential handed over in person) -->
          <div style="margin-bottom: 16px;">
            <label for="access-code-input" class="vg-label">
              Clave de Centro
            </label>
            <input
              id="access-code-input"
              v-model="accessCodeInput"
              type="text"
              class="vg-input"
              placeholder="Ej: K7M4P-2QX9R"
              autocapitalize="characters"
              autocomplete="off"
              style="text-transform: uppercase; font-family: monospace; font-weight: 600; letter-spacing: 0.05em; font-variant-numeric: tabular-nums;"
              :disabled="isLoggingIn"
              required
            />
          </div>

          <!-- Error Alert -->
          <div
            v-if="loginError"
            ref="siteLoginError"
            tabindex="-1"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 10px 12px; border-radius: var(--radius-interactive); font-size: 13px; margin-bottom: 16px; font-family: var(--font-body);"
            role="alert"
          >
            {{ loginError }}
          </div>

          <!-- Submit Button -->
          <button
            type="submit"
            class="vg-btn vg-btn-primary vg-btn-lg"
            style="width: 100%;"
            :disabled="isLoggingIn"
          >
            <span v-if="!isLoggingIn">Acceder a mi sede</span>
            <span v-else>Verificando sede...</span>
          </button>
        </form>

        <div style="text-align: center; margin-top: 20px; font-size: 12px; color: var(--color-ink-muted); font-family: var(--font-body);">
          El código de centro aparece en la etiqueta frontal de cualquiera de las máquinas de vending. La clave de centro se entrega en mano: si no la tiene, solicítela al servicio técnico.
        </div>
      </div>

      <!-- ================================================================= -->
      <!-- STATE B: AUTHENTICATED LOCATION DASHBOARD                         -->
      <!-- ================================================================= -->
      <div v-else>
        <!-- Single editorial Location Header -->
        <div
          class="vg-card vg-location-portal-header"
          style="margin-bottom: 24px; padding: 20px 24px;"
        >
          <div class="vg-location-portal-header__identity">
            <div class="vg-location-portal-header__title">
              <span
                class="vg-location-portal-header__badge vg-num"
                style="background-color: var(--color-primary); color: var(--color-surface-card); font-family: var(--font-body); font-size: 12px; font-weight: 700; padding: 3px 8px; border-radius: var(--radius-badge);"
              >
                {{ location.site_code }}
              </span>
              <h1 class="vg-location-portal-header__name" style="font-family: var(--font-display); font-size: 20px; font-weight: 700; color: var(--color-ink); margin: 0;">
                {{ location.name }}
              </h1>
            </div>
            <p style="display: flex; align-items: center; gap: 6px; font-family: var(--font-body); font-size: 13px; color: var(--color-slate); margin: 0;">
              <VgIcon name="map-pin" size="sm" />
              <span>{{ location.address }} · Contacto: {{ location.contact_name || 'No especificado' }}</span>
            </p>
            <!-- Contrato de la propia sede (Módulo 30, RF-07.3): nunca datos de otras sedes. -->
            <div v-if="locationSlaLabel" class="vg-sla-contract-row" data-testid="location-portal-sla-tier" style="margin-top: 6px;">
              <span class="vg-sla-contract-badge">Contrato de sede: {{ locationSlaLabel }}</span>
            </div>
          </div>

          <div class="vg-location-portal-header__actions">
            <button
              type="button"
              class="vg-btn vg-btn-secondary vg-location-portal-header__action"
              :disabled="isLoadingMachines"
              @click="loadMachines"
            >
              <VgIcon name="refresh-cw" size="sm" />
              Actualizar estado
            </button>
          </div>
        </div>

        <!-- Portal Section Tabs: 4 underlined tabs (RF-PREV-06, RF-PREV-07) -->
        <div class="vg-location-portal-tabs">
          <button
            type="button"
            class="vg-btn vg-btn-tab"
            :class="{ 'vg-btn-tab-active': activePortalTab === 'machines' }"
            @click="setPortalTab('machines')"
          >
            <VgIcon name="clipboard" size="sm" />
            Máquinas e Incidencias
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-tab"
            :class="{ 'vg-btn-tab-active': activePortalTab === 'sanitary' }"
            @click="setPortalTab('sanitary')"
          >
            <VgIcon name="shield-check" size="sm" />
            Control Higiénico y Certificados
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-tab"
            :class="{ 'vg-btn-tab-active': activePortalTab === 'refunds' }"
            @click="setPortalTab('refunds')"
          >
            <VgIcon name="coins" size="sm" />
            Reintegros
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-tab"
            data-testid="location-portal-tab-history"
            :class="{ 'vg-btn-tab-active': activePortalTab === 'history' }"
            @click="setPortalTab('history')"
          >
            <VgIcon name="clock" size="sm" />
            Histórico y Albaranes
          </button>
        </div>

        <!-- TAB 1: Machines & Incidents View -->
        <div v-if="activePortalTab === 'machines'">
          <!-- M50 · T-M50-07: encabezado de sección accesible que cierra el salto h1 → h3 de MachineCard. -->
          <h2 class="sr-only">Máquinas e Incidencias</h2>
          <!-- Aviso persistente de valoraciones pendientes (RF-05.2, R3) -->
          <div
            v-if="surveyNotice"
            class="vg-portal-survey-notice"
            data-testid="location-portal-survey-notice"
            style="background-color: var(--color-info-bg); border: 1px solid var(--color-info-border); border-radius: var(--radius-card); padding: 12px 16px; margin-bottom: 20px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;"
          >
            <p style="display: flex; align-items: center; gap: 6px; font-family: var(--font-body); font-size: 13px; color: var(--color-info-text); margin: 0;">
              <VgIcon name="star" size="sm" />
              <span>{{ surveyNotice }}</span>
            </p>
            <button
              type="button"
              class="vg-btn vg-btn-secondary vg-btn-sm"
              @click="openSurveyModal"
            >
              Valorar servicio
            </button>
          </div>

          <!-- Global Amber Banner when at least one machine is in PENDING_INFO (RF-05.1, RF-05.2, RNF-04) -->
          <div
            v-if="pendingInfoMachines.length > 0"
            class="vg-portal-pending-info-alert"
            data-testid="location-portal-pending-info-alert"
            :style="{
              background: amberTokens.bg,
              border: '1px solid ' + amberTokens.border,
              padding: '12px 16px',
              borderRadius: 'var(--radius-card)',
              marginBottom: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px'
            }"
          >
            <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap;">
              <div>
                <div
                  :style="{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontFamily: 'var(--font-display)',
                    fontSize: '14px',
                    fontWeight: '700',
                    color: amberTokens.color
                  }"
                >
                  <VgIcon name="pause-circle" size="sm" />
                  <span>Intervención en Pausa: El servicio técnico requiere acceso o información</span>
                </div>
                <div
                  :style="{
                    fontFamily: 'var(--font-body)',
                    fontSize: '13px',
                    color: amberTokens.color,
                    marginTop: '2px'
                  }"
                >
                  Hay {{ pendingInfoMachines.length === 1 ? '1 máquina' : pendingInfoMachines.length + ' máquinas' }} en espera de respuesta en esta sede.
                  <span v-if="pendingInfoMachines.length === 1 && firstPendingInfoReasonLabel">
                    <strong>Causa:</strong> {{ firstPendingInfoReasonLabel }}.
                  </span>
                </div>
              </div>
              <button
                type="button"
                class="vg-btn vg-btn-primary vg-btn-sm"
                data-testid="location-portal-pending-info-action-btn"
                @click="onOpenComments(firstPendingInfoMachine)"
              >
                <VgIcon name="message-square" size="sm" />
                Aportar información / Responder al técnico
              </button>
            </div>
          </div>

          <!-- Filter Tabs & Stats -->
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px;">
            <div style="display: flex; flex-wrap: wrap; gap: 6px; background-color: var(--color-surface-1); padding: 4px; border-radius: var(--radius-interactive);">
              <button
                type="button"
                class="vg-btn vg-btn-sm"
                :class="activeFilter === 'all' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                @click="setFilter('all')"
              >
                Todas ({{ totalCount }})
              </button>
              <button
                type="button"
                class="vg-btn vg-btn-sm"
                :class="activeFilter === 'incident' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                @click="setFilter('incident')"
              >
                Con Avería ({{ incidentCount }})
              </button>
              <button
                type="button"
                class="vg-btn vg-btn-sm"
                :class="activeFilter === 'operational' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                @click="setFilter('operational')"
              >
                Operativas ({{ operationalCount }})
              </button>
            </div>

            <div style="font-family: var(--font-body); font-size: 13px; color: var(--color-ink-muted);">
              Mostrando {{ filteredMachines.length }} de {{ totalCount }} máquinas
            </div>
          </div>

          <!-- Q4 / E1: non-destructive inline refresh error (keeps loaded park and filters) -->
          <div
            v-if="machinesError && machines.length > 0"
            class="vg-portal-inline-error"
            data-testid="location-portal-inline-error"
            role="alert"
            style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 12px 16px; border-radius: var(--radius-card); margin-bottom: 20px;"
          >
            <p style="display: flex; align-items: center; gap: 8px; margin: 0; font-family: var(--font-body); font-size: 13px; color: var(--color-error-text);">
              <VgIcon name="alert-triangle" size="sm" />
              <span>{{ machinesError }}</span>
            </p>
            <button type="button" class="vg-btn vg-btn-secondary vg-btn-sm" @click="loadMachines">
              Reintentar
            </button>
          </div>

          <!-- Machines content states -->
          <div v-if="isLoadingMachines && machines.length === 0" style="text-align: center; padding: 48px;">
            <p style="font-family: var(--font-body); font-size: 15px; color: var(--color-slate);">
              Cargando el parque de máquinas del centro...
            </p>
          </div>

          <div
            v-else-if="machinesError && machines.length === 0"
            role="alert"
            style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); color: var(--color-error-text); padding: 16px; border-radius: var(--radius-card); margin-bottom: 24px; text-align: center;"
          >
            <p style="display: flex; align-items: center; justify-content: center; gap: 8px; margin: 0 0 10px 0;">
              <VgIcon name="alert-triangle" size="sm" />
              <span>{{ machinesError }}</span>
            </p>
            <button type="button" class="vg-btn vg-btn-secondary" @click="loadMachines">
              Reintentar
            </button>
          </div>

          <div
            v-else-if="filteredMachines.length === 0"
            class="vg-empty-state"
            data-testid="location-portal-empty-state"
          >
            <span class="vg-empty-state__icon" aria-hidden="true">
              <VgIcon name="search" size="md" />
            </span>
            <p class="vg-empty-state__title">
              {{ totalCount > 0 ? 'Filtro sin resultados' : 'Parque vacío' }}
            </p>
            <p class="vg-empty-state__desc">
              {{ totalCount > 0 ? 'No se han encontrado máquinas con el filtro seleccionado.' : 'Esta sede todavía no tiene máquinas registradas.' }}
            </p>
            <div v-if="totalCount > 0" class="vg-empty-state__action">
              <button
                type="button"
                class="vg-btn vg-btn-secondary"
                data-testid="btn-clear-machines-filter"
                @click="setFilter('all')"
              >
                Ver todas
              </button>
            </div>
          </div>

          <!-- Responsive Card Grid with token-based 12px radius cards -->
          <div
            v-else
            class="vg-machine-grid"
            style="display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px;"
          >
            <div v-for="m in filteredMachines" :key="m.id" class="vg-machine-card-wrap">
              <MachineCard
                :machine="m"
                @report="onReport"
                @open-comments="onOpenComments"
                @reopen="onReopen"
                @previous-sheet="onPreviousServiceSheet"
              >
                <!-- Plazo comprometido de cada aviso de la sede (Módulo 30, RF-07.3). -->
                <template #incident-sla>
                  <div
                    v-if="m.active_incident"
                    class="vg-sla-contract-row vg-portal-incident-sla"
                    data-testid="location-portal-incident-sla"
                  >
                    <span class="vg-sla-contract-badge">{{ m.active_incident.sla_tier_label || locationSlaLabel || 'Contrato de sede' }}</span>
                    <span>Plazo objetivo: <strong>{{ slaTargetLabel(m.active_incident.sla_target_minutes) }}</strong></span>
                    <span v-if="m.active_incident.sla_target_at" class="vg-sla-contract-deadline">
                      · Vence: {{ formatPortalDeadline(m.active_incident.sla_target_at) }}
                    </span>
                  </div>
                </template>
              </MachineCard>
            </div>
          </div>
        </div>

        <!-- TAB 2: Sanitary Status & Certificates Tab (RF-PREV-06, RF-PREV-07) -->
        <div v-else-if="activePortalTab === 'sanitary'">
          <SiteSanitaryStatusTab
            @view-certificate="onViewMachineCertificate"
            @view-global-certificate="onViewGlobalCertificate"
          />
        </div>

        <!-- TAB 3: Refunds Desk Tab (RF-REF-06, RF-REF-10, Art. V.4) -->
        <div v-else-if="activePortalTab === 'refunds'">
          <LocationRefundsTab />
        </div>

        <!-- TAB 4: Historia, SLA y Albaranes A4 (Módulo 43, RF-05) -->
        <div v-else-if="activePortalTab === 'history'">
          <LocationServiceHistoryTab />
        </div>

        <!-- Incident Report Modal. El buzón oficial de la sede viaja como prop para
             que el formulario pueda explicar quién recibe siempre copia (RF-02.3) y
             para que el correo opcional del informador (RF-02.2) tenga contexto: si
             escribe una dirección distinta, la Sede no pierde su trazabilidad. -->
        <IncidentReportModal
          v-model="showReportModal"
          :machine="selectedMachine"
          :official-contact-email="(location && location.contact_email) || ''"
          @created="onIncidentCreated"
          @commented="onCommentAdded"
        />

        <!-- Conversation Thread Modal (Módulo 10: canal SITE_MANAGER, RF-01.1) -->
        <IncidentCommentThreadModal
          :is-open="showCommentsModal"
          :incident-id="activeCommentIncidentId"
          :ticket-code="activeCommentTicketCode"
          role="SITE_MANAGER"
          @close="onCloseComments"
          @comment-added="onCommentAdded"
        />

        <!-- Reopen Ticket in Warranty Modal -->
        <ReopenTicketModal
          v-model="showReopenModal"
          :machine="selectedMachine"
          @reopened="onIncidentReopened"
          @create-new-ticket="onCreateNewTicketFromExpired"
        />

        <!-- Sanitary Individual Certificate Modal (RF-PREV-07, Art. V.4) -->
        <SanitaryCertificateModal
          v-model="showSanitaryCertModal"
          :machine-code="selectedCertMachineCode"
        />

        <!-- Site Global Consolidated Certificate Modal (RF-PREV-07, EARS 7.2) -->
        <SiteGlobalCertificateModal
          v-model="showGlobalCertModal"
        />

        <!-- Albarán previo de una reapertura, canal de sede (Módulo 43, QA-1) -->
        <ServiceSheetModal
          v-model="showPreviousSheetModal"
          :incident-id="previousSheetIncidentId"
          audience="site"
        />

        <!-- Post-resolution satisfaction survey (Módulo 20, RF-05.1–05.5, R3) -->
        <SatisfactionSurveyModal
          :is-open="showSurveyModal"
          :episodes="pendingSurveys"
          :loading="isLoadingSurveys"
          @submitted="onSurveySubmitted"
          @closed="closeSurveyModal"
        />
      </div>
    </div>
  `
};

export default LocationPortalView;
