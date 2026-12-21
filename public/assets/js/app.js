/**
 * VendGuard - Main Frontend Application Root (app.js)
 * 
 * Root Vue 3 Application orchestrating the 3 profile views:
 * 1. LocationPortalView - Portal del Responsable de Sede (RF-01, RF-02, RF-03)
 * 2. CoordinatorDashboardView - Panel de Coordinación y Triaje 24/7 (RF-05, RF-06, RF-11)
 * 3. TechnicianRouteView - Vista Móvil de Ruta del Técnico (RF-07, RF-08, RNF-01)
 * 
 * Dogma Vanilla: Native Vue 3 Composition/Options API via ES Modules (zero npm build step).
 */

import { createApp } from './vendor/vue.esm-browser.prod.js';
import { store, restoreSession } from './store.js';
import { AppNavbar } from './components/AppNavbar.js';
import { ConnectionStateBanner } from './components/ConnectionStateBanner.js';
import { VgIcon } from './components/VgIcon.js';
import { LocationPortalView } from './views/LocationPortalView.js';
import { CoordinatorDashboardView } from './views/CoordinatorDashboardView.js?v=26';
import { TechnicianRouteView } from './views/TechnicianRouteView.js';
import { RestockerRouteView } from './components/RestockerRouteView.js';
import { QrReportView } from './views/QrReportView.js';
import { PublicRefundTrackingView } from './views/PublicRefundTrackingView.js';
import { mountChatWidget, unmountChatWidget } from './utils/n8nChat.js';

export const App = {
  name: 'VendGuardApp',
  components: {
    AppNavbar,
    ConnectionStateBanner,
    VgIcon,
    LocationPortalView,
    CoordinatorDashboardView,
    TechnicianRouteView,
    RestockerRouteView,
    QrReportView,
    PublicRefundTrackingView
  },
  data() {
    return {
      currentView: 'portal', // 'portal' | 'coordinator' | 'technician' | 'restocker' | 'qr' | 'tracking'
      trackingToken: '',
      siteCode: 'SEDE-BCN-01',
      // H-40-UI-05: en móvil el andamiaje de demo no debe ocupar la primera
      // pantalla. El panel de credenciales nace plegado en anchos estrechos y
      // sigue abierto por defecto en escritorio; el botón permite abrirlo.
      showCredentialsGuide: typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        ? window.matchMedia('(min-width: 701px)').matches
        : true,
      credentialsMediaQuery: null,
      qrMachineCode: '',
      qrSiteCode: '',
      deepLinkTicket: ''
    };
  },
  computed: {
    user() {
      return store.state.user;
    },
    location() {
      return store.state.location;
    },
    isAuthenticated() {
      return store.isAuthenticated;
    },
    /** Solo la sesión interna de Coordinación usa la cáscara única sin barras apiladas. */
    isCoordinatorAuthenticated() {
      return Boolean(store.isCoordinator && store.state.user !== null);
    },
    /** Sesión de Sede autenticada: oculta la barra demo y consolida la cáscara (M46, Q1). */
    isSiteAuthenticated() {
      return Boolean(store.isSiteSession && store.state.location !== null);
    },
    /** Sesión de Técnico autenticada: oculta la barra demo y consolida la cáscara (M47, Q1). */
    isTechnicianAuthenticated() {
      return Boolean(store.state.user && store.state.user.role === 'TECHNICIAN' && store.state.token);
    },
    /** Sesión de Reponedor autenticada: oculta la barra demo y consolida la cáscara (M48, D1). */
    isRestockerAuthenticated() {
      return Boolean(store.state.user && store.state.user.role === 'RESTOCKER' && store.state.token);
    },
    chatToken() {
      return store.state.chatToken;
    },
    flashMessage() {
      return store.state.flashMessage;
    }
  },
  watch: {
    // H-47-UI-02: al iniciar sesión en cualquier perfil se pliega la guía demo.
    isAuthenticated(authenticated) {
      if (authenticated) {
        this.showCredentialsGuide = false;
      }
    },
    chatToken: {
      immediate: true,
      handler(token) {
        if (token && this.user) {
          mountChatWidget(token, this.user);
        } else {
          unmountChatWidget();
        }
      }
    }
  },
  created() {
    /** ¿La URL apunta al Portal de Sede desde el correo de seguimiento? */
    let siteDeepLink = false;

    // 1. Seguimiento público por token (?track=...), antes de restaurar cualquier sesión.
    if (typeof window !== 'undefined' && window.location) {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.has('track')) {
        this.currentView = 'tracking';
        this.trackingToken = (urlParams.get('track') || '').trim();
        return;
      }

      // 2. Detección de Deep Link QR (?qr=... o ?code=...) (RF-03, RNF-02 / EARS 3.1)
      const qrParam = urlParams.get('qr') || urlParams.get('code');
      if (qrParam && qrParam.trim() !== '') {
        this.currentView = 'qr';
        this.qrMachineCode = qrParam.trim();
        this.qrSiteCode = (urlParams.get('site') || urlParams.get('site_code') || '').trim();
        return;
      }

      // 3. Deep Link al aviso de asignación del técnico (Módulo 15, RF-TG-08):
      //    `/?tech=1&ticket=INC-…`. El enlace NO autentica: abre la vista del
      //    técnico y, si no hay sesión, pide acceso; el ticket queda en la URL y se
      //    aplica cuando la ruta se carga. Un enlace reenviado no es una credencial.
      if (urlParams.has('tech')) {
        this.currentView = 'technician';
        this.deepLinkTicket = (urlParams.get('ticket') || '').trim();
      }

      // 3b. Deep Link a la vista del reponedor (Módulo 31, RF-04.1):
      //     `/?restocker=1` o `/?repo=1`.
      if (urlParams.has('restocker') || urlParams.has('repo')) {
        this.currentView = 'restocker';
      }

      // 4. Deep Link al Portal de Sede desde el correo de seguimiento
      //    (/?site=SEDE-BCN-01&ticket=INC-2026-...). El botón del aviso tiene que
      //    aterrizar en el portal de ESA sede, no en el formulario vacío: el
      //    código queda prellenado y, tras identificarse con la clave de centro,
      //    el expediente citado abre su hilo de conversación.
      const siteParam = (urlParams.get('site') || urlParams.get('site_code') || '').trim();
      if (siteParam !== '') {
        this.currentView = 'portal';
        this.siteCode = siteParam;
        this.deepLinkTicket = (urlParams.get('ticket') || '').trim();
        siteDeepLink = true;
      }
    }

    // 5. Restauración de sesión si no es acceso público por QR o seguimiento
    const restored = restoreSession();
    if (restored) {
      if (store.state.location) {
        // Sesión de sede ya abierta: se reutiliza si es la sede del enlace.
        if (!siteDeepLink || store.state.location.site_code === this.siteCode) {
          this.currentView = 'portal';
          this.siteCode = store.state.location.site_code;
        } else {
          // El enlace cita otra sede: manda el enlace, no la sesión anterior.
          store.clearSession();
        }
      } else if (siteDeepLink) {
        // El correo pedía el Portal de Sede: la sesión interna no lo secuestra.
        this.currentView = 'portal';
      } else if (store.state.user?.role === 'COORDINATOR') {
        this.currentView = 'coordinator';
      } else if (store.state.user?.role === 'TECHNICIAN') {
        this.currentView = 'technician';
      } else if (store.state.user?.role === 'RESTOCKER') {
        this.currentView = 'restocker';
      }
    }
    // H-47-UI-02: la guía de credenciales demo es ayuda de acceso, no parte de
    // la cáscara autenticada. Una sesión restaurada (Técnico, Sede o Reponedor)
    // nace con la guía plegada y el usuario puede abrirla con el botón.
    if (store.isAuthenticated) {
      this.showCredentialsGuide = false;
    }
  },
  mounted() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    this.credentialsMediaQuery = window.matchMedia('(min-width: 701px)');
    const query = this.credentialsMediaQuery;
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', this.handleCredentialsBreakpoint);
    } else if (typeof query.addListener === 'function') {
      query.addListener(this.handleCredentialsBreakpoint);
    }
  },
  beforeUnmount() {
    const query = this.credentialsMediaQuery;
    if (!query) return;

    if (typeof query.removeEventListener === 'function') {
      query.removeEventListener('change', this.handleCredentialsBreakpoint);
    } else if (typeof query.removeListener === 'function') {
      query.removeListener(this.handleCredentialsBreakpoint);
    }
  },
  methods: {
    handleCredentialsBreakpoint(event) {
      if (!event.matches) {
        this.showCredentialsGuide = false;
      }
    },
    switchView(view) {
      // El selector de perfil es un atajo de demo, no un cambio de rol: arrastrar
      // la sesión de Coordinación a la pestaña del técnico dejaba la cabecera, la
      // navegación y el contenido en desacuerdo —la pestaña se marcaba y la vista
      // no cambiaba—. Cambiar de perfil con una sesión de otro rol la cierra para
      // que el perfil destino pida sus propias credenciales.
      const sessionView = this.sessionView();

      if (sessionView !== null && sessionView !== view) {
        store.clearSession();
      }

      this.showCredentialsGuide = false;
      this.currentView = view;
    },

    /** Vista que corresponde a la sesión activa, o `null` si no hay sesión. */
    sessionView() {
      if (store.state.location) {
        return 'portal';
      }

      if (store.state.user?.role === 'COORDINATOR') {
        return 'coordinator';
      }

      if (store.state.user?.role === 'TECHNICIAN') {
        return 'technician';
      }

      if (store.state.user?.role === 'RESTOCKER') {
        return 'restocker';
      }

      return null;
    },

    handleLogout() {
      unmountChatWidget();
      store.clearSession();
      this.showCredentialsGuide = false;
    },
    dismissFlash() {
      store.state.flashMessage = null;
    }
  },
  template: `
    <div style="min-height: 100vh; display: flex; flex-direction: column; background-color: var(--color-canvas);">
      <!--
        Banner flotante global del estado de conexión (RF-04.3, RF-04.4, RNF-06; T-HYBRID-18).
        Se monta en la RAÍZ y sin guarda de vista a propósito: tiene que existir en las cinco
        vistas —Sede, Coordinador, Técnico, Portal QR y seguimiento público—, incluidas las dos
        públicas que ocultan cabecera, selector de perfil y pie. No cambia la navegación
        ordinaria porque en estado 'idle' no pinta nada y su capa no captura clics
        (pointer-events: none), y no ocupa hueco en el flujo: su capa es position: fixed.
      -->
      <ConnectionStateBanner />

      <!-- Global Top Navbar (Oculto en las vistas públicas QR y seguimiento y en la cáscara de Coordinación autenticada) -->
      <AppNavbar v-if="currentView !== 'qr' && currentView !== 'tracking' && !(currentView === 'coordinator' && isCoordinatorAuthenticated)" :current-view="currentView" :show-credentials-guide="showCredentialsGuide" @switch-view="switchView" @toggle-credentials="showCredentialsGuide = !showCredentialsGuide" @logout="handleLogout" @navigate-home="currentView = 'portal'" />

      <!-- Collapsible Credentials Guide (bajo la barra superior consolidada, Q1) -->
      <div
        v-if="showCredentialsGuide && currentView !== 'qr' && currentView !== 'tracking' && !(currentView === 'coordinator' && isCoordinatorAuthenticated)"
        id="profile-credentials-guide"
        class="vg-profile-guide"
        style="max-width: 1200px; margin: 8px auto 0 auto; background-color: var(--color-surface-1); border-radius: var(--radius-interactive); padding: 8px 12px; font-size: 12px; color: var(--color-slate); display: flex; flex-wrap: wrap; gap: 16px; align-items: center;"
      >
        <div>
          <strong style="display: inline-flex; align-items: center; gap: 4px;"><VgIcon name="building" size="sm" /> Responsable Sede:</strong> Código <code>SEDE-BCN-01</code> o <code>SEDE-BCN-02</code>
        </div>
        <div>
          <strong style="display: inline-flex; align-items: center; gap: 4px;"><VgIcon name="bar-chart" size="sm" /> Coordinador:</strong> <code>coordinacion@vendguard.internal</code> / <code>Password123!</code>
        </div>
        <div>
          <strong style="display: inline-flex; align-items: center; gap: 4px;"><VgIcon name="user" size="sm" /> Técnico de Ruta:</strong> <code>jordi.ruta@vendguard.internal</code> / <code>Password123!</code>
        </div>
        <div>
          <strong style="display: inline-flex; align-items: center; gap: 4px;"><VgIcon name="shopping-bag" size="sm" /> Reponedor:</strong> <code>lucia.repostaje@vendguard.internal</code> / <code>Password123!</code>
        </div>
      </div>

      <!-- Profile Selector Bar (Oculto en las vistas públicas QR y seguimiento, en la cáscara de Coordinación autenticada, en el Portal de Sede autenticado y en la cáscara del Técnico autenticado) -->
      <div
        v-if="currentView !== 'qr' && currentView !== 'tracking' && !(currentView === 'coordinator' && isCoordinatorAuthenticated) && !(currentView === 'portal' && isSiteAuthenticated) && !(currentView === 'technician' && isTechnicianAuthenticated) && !(currentView === 'restocker' && isRestockerAuthenticated)"
        class="vg-profile-bar"
        style="background-color: var(--color-surface-card); border-bottom: 1px solid var(--color-hairline); padding: 8px 16px;"
      >
        <div class="vg-profile-bar__inner">
          <!-- Profile Tabs -->
          <div class="vg-profile-tabs">
            <span class="vg-profile-tabs__label">
              Perfil activo:
            </span>
            <!-- H-40-UI-05: en móvil los cuatro perfiles se eligen en un único
                 control nativo; los botones siguen siendo la vista de escritorio. -->
            <select
              class="vg-input vg-profile-tabs__select"
              :value="currentView"
              aria-label="Perfil activo"
              data-testid="profile-view-select"
              @change="switchView($event.target.value)"
            >
              <option value="portal">1. Responsable Sede</option>
              <option value="coordinator">2. Coordinador</option>
              <option value="technician">3. Técnico Móvil</option>
              <option value="restocker">4. Reponedor</option>
            </select>
            <div class="vg-profile-tabs__buttons">
              <button
                type="button"
                class="vg-btn"
                :class="currentView === 'portal' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                style="height: 32px; font-size: 13px; padding: 0 12px; border-radius: var(--radius-interactive); display: inline-flex; align-items: center; gap: 6px;"
                @click="switchView('portal')"
              >
                <VgIcon name="building" size="sm" />
                1. Responsable Sede
              </button>
              <button
                type="button"
                class="vg-btn"
                :class="currentView === 'coordinator' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                style="height: 32px; font-size: 13px; padding: 0 12px; border-radius: var(--radius-interactive); display: inline-flex; align-items: center; gap: 6px;"
                @click="switchView('coordinator')"
              >
                <VgIcon name="bar-chart" size="sm" />
                2. Coordinador
              </button>
              <button
                type="button"
                class="vg-btn"
                :class="currentView === 'technician' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                style="height: 32px; font-size: 13px; padding: 0 12px; border-radius: var(--radius-interactive); display: inline-flex; align-items: center; gap: 6px;"
                @click="switchView('technician')"
              >
                <VgIcon name="user" size="sm" />
                3. Técnico Móvil
              </button>
              <button
                type="button"
                class="vg-btn"
                :class="currentView === 'restocker' ? 'vg-btn-primary' : 'vg-btn-secondary'"
                style="height: 32px; font-size: 13px; padding: 0 12px; border-radius: var(--radius-interactive); display: inline-flex; align-items: center; gap: 6px;"
                @click="switchView('restocker')"
              >
                <VgIcon name="shopping-bag" size="sm" />
                4. Reponedor
              </button>
            </div>
          </div>

          <!-- Quick Test Credentials Helper Toggle -->
          <div class="vg-profile-bar__credentials">
            <button
              type="button"
              class="vg-btn vg-btn-secondary vg-profile-bar__credentials-btn"
              data-testid="profile-credentials-toggle"
              :aria-expanded="showCredentialsGuide ? 'true' : 'false'"
              aria-controls="profile-credentials-guide"
              @click="showCredentialsGuide = !showCredentialsGuide"
            >
              {{ showCredentialsGuide ? 'Ocultar credenciales demo' : 'Ver credenciales demo' }}
            </button>
          </div>
        </div>
      </div>

      <!-- Flash Message Toast -->
      <div
        v-if="flashMessage && currentView !== 'tracking'"
        style="max-width: 1200px; margin: 12px auto 0 auto; padding: 0 16px; width: 100%;"
      >
        <div
          :style="{
            backgroundColor: flashMessage.type === 'error' ? 'var(--color-error-bg)' : 'var(--color-success-bg)',
            borderColor: flashMessage.type === 'error' ? 'var(--color-error-border)' : 'var(--color-success-border)',
            color: flashMessage.type === 'error' ? 'var(--color-error-text)' : 'var(--color-success-text)'
          }"
          style="border: 1px solid; border-radius: var(--radius-interactive); padding: 10px 14px; font-size: 13px; display: flex; justify-content: space-between; align-items: center;"
        >
          <span>{{ flashMessage.text }}</span>
          <button type="button" @click="dismissFlash" aria-label="Cerrar aviso" style="background: none; border: none; cursor: pointer; font-size: 14px;">&times;</button>
        </div>
      </div>

      <!-- Main Content Area: Dynamic View -->
      <main :style="{ flex: 1, padding: currentView === 'qr' || currentView === 'tracking' ? '0' : '16px 0' }">
        <PublicRefundTrackingView
          v-if="currentView === 'tracking'"
          :token="trackingToken"
        />
        <QrReportView
          v-else-if="currentView === 'qr'"
          :code="qrMachineCode"
          :site="qrSiteCode"
          @go-home="switchView('portal')"
        />
        <LocationPortalView
          v-else-if="currentView === 'portal'"
          :initial-site-code="siteCode"
          :initial-ticket-code="deepLinkTicket"
          @authenticated="siteCode = $event"
        />
        <CoordinatorDashboardView
          v-else-if="currentView === 'coordinator'"
          :current-view="currentView"
          :show-credentials-guide="showCredentialsGuide"
          @switch-view="switchView"
          @toggle-credentials="showCredentialsGuide = !showCredentialsGuide"
          @logout="handleLogout"
        />
        <TechnicianRouteView
          v-else-if="currentView === 'technician'"
          :initial-ticket-code="deepLinkTicket"
        />
        <RestockerRouteView
          v-else-if="currentView === 'restocker'"
        />
      </main>

      <!-- Footer (Oculto en las vistas públicas QR y seguimiento) -->
      <footer v-if="currentView !== 'qr' && currentView !== 'tracking'" :class="{ 'vg-app-footer--technician': currentView === 'technician', 'vg-app-footer--restocker': currentView === 'restocker' && isRestockerAuthenticated }" style="background-color: var(--color-surface-card); border-top: 1px solid var(--color-hairline); padding: 12px 16px; text-align: center; font-size: 12px; color: var(--color-ink-muted);">
        VendGuard MVP v1.0.0 · Sistema de Gestión de Incidencias de Vending · Sistema de Diseño «Estudio Cálido»
      </footer>
    </div>
  `
};

if (typeof document !== 'undefined') {
  createApp(App).mount('#app');
}

export default App;
