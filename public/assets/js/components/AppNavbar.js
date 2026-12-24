/**
 * VendGuard - AppNavbar Component (AppNavbar.js)
 * 
 * Top application navigation bar providing:
 * - Brand logo and title with Estudio Cálido Design Tokens (Inter & DM Sans, var(--color-primary)).
 * - Contextual session badges (Site code badge for Location Responsible, Role badge for Coordinator/Technician).
 * - Accessible logout action invoking store.clearSession() and emitting 'logout'.
 * - Global network loading indicator bar.
 * - Guardia de cierre de sesión con la bandeja sin conexión viva (Módulo 24,
 *   RF-06.1 y RF-06.5, D4): con acciones pendientes o en conflicto el botón
 *   bloquea la salida y muestra el recuento; con la bandeja vacía limpia la
 *   copia local del técnico para dejar el dispositivo listo para otro operario.
 * - Iconografía SVG lineal mediante VgIcon (cero emojis y cero literales hex).
 */

import { store } from '../store.js';
import { OfflineStorage } from '../utils/OfflineStorage.js';
import { OFFLINE_QUEUE_EVENT } from '../utils/OfflineSyncManager.js';
import { FieldOfflineQueueGuard } from '../utils/FieldOfflineQueueGuard.js';
import { VgIcon } from './VgIcon.js';

export const AppNavbar = {
  name: 'AppNavbar',
  components: { VgIcon },
  props: {
    /**
     * Optional custom title
     */
    appName: {
      type: String,
      default: 'VendGuard'
    },
    /** Vista activa compartida con la cáscara para el selector de perfil de Sede (M46, Q1). */
    currentView: {
      type: String,
      default: 'portal'
    },
    /** Estado del panel de credenciales demo desplegado bajo la barra (M46, Q1). */
    showCredentialsGuide: {
      type: Boolean,
      default: false
    }
  },
  emits: ['logout', 'navigate-home', 'logout-blocked', 'switch-view', 'toggle-credentials'],
  data() {
    return {
      /** Resumen de las colas del rol de campo para la guardia de salida (M24 / M51). */
      offlineQueue: { pending: 0, syncing: 0, conflicts: 0, total: 0 },
      logoutBlockedMessage: '',
      /** Adaptador de `IndexedDB` conservado por compatibilidad M24. */
      offlineStorage: new OfflineStorage(),
      /** Agregador unificado de colas de campo (Módulo 51, Q4). */
      fieldQueueGuard: new FieldOfflineQueueGuard(),
      /** Guarda generacional contra lecturas asíncronas obsoletas al cambiar de sesión. */
      offlineRefreshGeneration: 0
    };
  },
  mounted() {
    this.refreshOfflineQueue();

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener(OFFLINE_QUEUE_EVENT, this.handleOfflineQueueEvent);
      window.addEventListener('online', this.handleOfflineQueueEvent);
      window.addEventListener('offline', this.handleOfflineQueueEvent);
    }
  },
  beforeUnmount() {
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, this.handleOfflineQueueEvent);
      window.removeEventListener('online', this.handleOfflineQueueEvent);
      window.removeEventListener('offline', this.handleOfflineQueueEvent);
    }
  },
  computed: {
    isAuthenticated() {
      return store.isAuthenticated;
    },
    isSiteSession() {
      return store.isSiteSession;
    },
    location() {
      return store.state.location;
    },
    user() {
      return store.state.user;
    },
    isLoading() {
      return store.state.isLoading;
    },
    /** Solo el técnico de campo opera con la bandeja sin conexión (Módulo 24). */
    isTechnicianSession() {
      return Boolean(store.state.user && store.state.user.role === 'TECHNICIAN');
    },
    /** Sesión de Reponedor: comparte compactación móvil y controles de perfil (M48, D1). */
    isRestockerSession() {
      return Boolean(store.state.user && store.state.user.role === 'RESTOCKER');
    },
    /** En móvil la identidad de campo vive en la cabecera de su vista, no duplicada aquí. */
    isFieldSession() {
      const role = store.state.user?.role;
      return role === 'TECHNICIAN' || role === 'RESTOCKER';
    },
    /** Clave reactiva de la sesión de campo activa para refrescar colas sin recargar página. */
    fieldSessionKey() {
      if (!this.isFieldSession) return '';
      const userId = Number(this.user?.id ?? 0);
      return userId > 0 ? `${this.user.role}:${userId}` : '';
    },
    /** Operaciones que impiden cerrar sesión: pendientes, en envío o en conflicto. */
    pendingOfflineCount() {
      return Math.max(0, Number(this.offlineQueue?.total) || 0);
    },
    roleLabel() {
      if (!this.user?.role) return '';
      switch (this.user.role) {
        case 'COORDINATOR': return 'Coordinación';
        case 'TECHNICIAN': return 'Técnico de Ruta';
        case 'RESTOCKER': return 'Reponedor';
        default: return this.user.role;
      }
    },
    quickGuideUrl() {
      if (this.isSiteSession) {
        return '/docs/guia_rapida_por_rol_a4.html#guia-sede';
      }
      if (this.user?.role === 'COORDINATOR') {
        return '/docs/guia_rapida_por_rol_a4.html#guia-coordinacion';
      }
      if (this.user?.role === 'TECHNICIAN') {
        return '/docs/guia_rapida_por_rol_a4.html#guia-tecnico';
      }
      return '/docs/guia_rapida_por_rol_a4.html';
    }
  },
  watch: {
    /** Al iniciar sesión o cambiar de operario de campo se refrescan las colas al instante (M51). */
    fieldSessionKey() {
      this.offlineQueue = { pending: 0, syncing: 0, conflicts: 0, total: 0 };
      this.logoutBlockedMessage = '';
      this.refreshOfflineQueue();
    }
  },
  methods: {
    /**
     * Guardia de salida (Módulo 24, `RF-06.1`, `EARS 06.1`).
     *
     * Con trabajo vivo en el dispositivo no se cierra la sesión: se muestra el
     * recuento y se deja la bandeja accesible. Sin pendientes se limpia la copia
     * local del técnico —paradas, inventario y cola— antes de salir, para que un
     * dispositivo compartido no se quede con la ruta del operario anterior
     * (`EARS 06.5`, Art. V.4).
     */
    handleLogout() {
      const total = Math.max(0, Number(this.offlineQueue?.total) || 0);
      const role = String(this.user?.role || (this.isTechnicianSession ? 'TECHNICIAN' : (this.isRestockerSession ? 'RESTOCKER' : ''))).trim().toUpperCase();
      const isField = Boolean(this.isFieldSession || this.isTechnicianSession || this.isRestockerSession || role === 'TECHNICIAN' || role === 'RESTOCKER');

      if (isField && total > 0) {
        const pending = Math.max(0, Number(this.offlineQueue?.pending) || 0);
        const conflicts = Math.max(0, Number(this.offlineQueue?.conflicts) || 0);
        this.logoutBlockedMessage = `No puedes cerrar sesión: ${total} operación(es) sin sincronizar `
          + `(${pending} pendiente(s), ${conflicts} en conflicto). Sincroniza y vuelca los conflictos `
          + 'desde tu ruta antes de salir.';
        this.$emit('logout-blocked', { total, pending, conflicts });
        return;
      }

      // Limpieza de la copia local con la bandeja vacía (EARS 06.5 / EARS-51.3). Se lanza
      // sin esperar: cerrar sesión no puede depender de la latencia del disco.
      try {
        const userId = Number(this.user?.id ?? 0);
        if (userId > 0) {
          if (this.fieldQueueGuard && typeof this.fieldQueueGuard.clearForRole === 'function') {
            Promise.resolve(this.fieldQueueGuard.clearForRole(role, userId)).catch(() => {});
          } else if (this.offlineStorage && typeof this.offlineStorage.clearTechnician === 'function') {
            Promise.resolve(this.offlineStorage.clearTechnician(userId)).catch(() => {});
          }
        }
      } catch (error) {
        // La sesión se cierra igualmente: el dato local ya no tiene utilidad
        // para nadie sin la cuenta que lo generó.
      }

      store.clearSession();
      this.$emit('logout');
    },
    handleBrandClick() {
      this.$emit('navigate-home');
    },
    /** Relee las colas del operario de campo autenticado (aisladas por rol e ID). */
    async refreshOfflineQueue() {
      const generation = (Number(this.offlineRefreshGeneration) || 0) + 1;
      this.offlineRefreshGeneration = generation;

      const role = String(this.user?.role || (this.isTechnicianSession ? 'TECHNICIAN' : (this.isRestockerSession ? 'RESTOCKER' : ''))).trim().toUpperCase();
      const isField = Boolean(this.isFieldSession || this.isTechnicianSession || this.isRestockerSession || role === 'TECHNICIAN' || role === 'RESTOCKER');
      const userId = Number(this.user?.id ?? 0);

      if (!isField || !(userId > 0)) {
        this.offlineQueue = { pending: 0, syncing: 0, conflicts: 0, total: 0 };
        this.logoutBlockedMessage = '';
        return;
      }

      try {
        let summary;
        if (this.fieldQueueGuard && typeof this.fieldQueueGuard.summarize === 'function') {
          summary = await this.fieldQueueGuard.summarize(role, userId);
        } else {
          const items = await this.offlineStorage.listMutations(userId);
          const count = (status) => items.filter((item) => item?.status === status).length;
          summary = {
            pending: count('PENDING'),
            syncing: count('SYNCING'),
            conflicts: count('CONFLICT'),
            total: items.length
          };
        }

        if (generation !== this.offlineRefreshGeneration) {
          return;
        }

        this.offlineQueue = summary;
        if (summary.total === 0) {
          this.logoutBlockedMessage = '';
        }
      } catch (error) {
        // Sin `IndexedDB` legible no hay cola demostrable que bloquee la salida.
      }
    },
    handleOfflineQueueEvent() {
      this.refreshOfflineQueue();
    }
  },
  template: `
    <header
      class="vg-navbar"
      :class="{ 'vg-navbar--field-session': isFieldSession, 'vg-navbar--site-session': isSiteSession, 'vg-navbar--technician-session': isTechnicianSession, 'vg-navbar--restocker-session': isRestockerSession }"
      style="background-color: var(--color-surface-card); border-bottom: 1px solid var(--color-hairline); position: sticky; top: 0; z-index: 100; box-shadow: var(--shadow-card);"
    >
      <!-- Loading progress indicator bar -->
      <div
        v-if="isLoading"
        style="height: 3px; background: linear-gradient(90deg, var(--color-primary) 0%, var(--color-success) 50%, var(--color-primary) 100%); background-size: 200% 100%; animation: vg-progress-animation 1.5s infinite linear; position: absolute; top: 0; left: 0; right: 0;"
      ></div>

      <div class="vg-navbar__inner">
        <!-- Brand / Logo -->
        <div
          class="vg-navbar__brand"
          style="cursor: pointer; user-select: none;"
          @click="handleBrandClick"
        >
          <div
            style="width: 32px; height: 32px; border-radius: var(--radius-interactive); background-color: var(--color-primary); display: flex; align-items: center; justify-content: center; color: var(--color-surface-card); font-weight: 700; font-size: 16px; font-family: var(--font-display, 'DM Sans', sans-serif);"
          >
            V
          </div>
          <div style="display: flex; flex-direction: column;">
            <span
              style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 17px; font-weight: 700; color: var(--color-ink); letter-spacing: -0.02em; line-height: 1.1;"
            >
              {{ appName }}
            </span>
            <span
              style="font-family: var(--font-body, Inter, sans-serif); font-size: 11px; color: var(--color-ink-muted); line-height: 1;"
            >
              Gestión de Incidencias
            </span>
          </div>
        </div>

        <!-- Session Identity & Actions -->
        <div
          v-if="isAuthenticated"
          class="vg-navbar__actions"
        >
          <!-- Consolidated Shell Compact Controls (Q1: site and technician sessions share profile selector + credentials; site identity lives once in the portal header) -->
          <div
            v-if="(isSiteSession && location) || isTechnicianSession || isRestockerSession"
            class="vg-navbar__site-controls"
            :data-site-code="location ? location.site_code : ''"
          >
            <select
              class="vg-input vg-navbar__profile-select"
              :value="currentView"
              aria-label="Perfil activo"
              data-testid="profile-view-select"
              @change="$emit('switch-view', $event.target.value)"
            >
              <option value="portal">1. Responsable Sede</option>
              <option value="coordinator">2. Coordinador</option>
              <option value="technician">3. Técnico Móvil</option>
              <option value="restocker">4. Reponedor</option>
            </select>
            <button
              type="button"
              class="vg-btn vg-btn-secondary vg-navbar__action-btn"
              data-testid="profile-credentials-toggle"
              :aria-expanded="showCredentialsGuide ? 'true' : 'false'"
              aria-controls="profile-credentials-guide"
              aria-label="Credenciales demo"
              :title="showCredentialsGuide ? 'Ocultar credenciales demo' : 'Ver credenciales demo'"
              @click="$emit('toggle-credentials')"
            >
              <VgIcon name="key" size="sm" />
              <span class="vg-navbar__compact-label">{{ showCredentialsGuide ? 'Ocultar credenciales demo' : 'Ver credenciales demo' }}</span>
            </button>
          </div>

          <!-- Internal User Context (Coordinator / Field Technician) -->
          <div
            v-else-if="user"
            class="vg-navbar__session"
            style="background-color: var(--color-surface-1); padding: 4px 10px; border-radius: var(--radius-interactive); border: 1px solid var(--color-hairline);"
          >
            <span
              class="vg-navbar__session-role"
              style="font-family: var(--font-body, Inter, sans-serif); font-size: 11px; font-weight: 700; padding: 2px 6px; border-radius: var(--radius-badge);"
              :style="{
                backgroundColor: user.role === 'COORDINATOR' ? 'var(--color-pastel-lavender-bg)' : 'var(--color-success-bg)',
                color: user.role === 'COORDINATOR' ? 'var(--color-pastel-lavender-text)' : 'var(--color-success-text)',
                border: '1px solid ' + (user.role === 'COORDINATOR' ? 'var(--color-pastel-lavender-border)' : 'var(--color-success-border)')
              }"
            >
              {{ roleLabel }}
            </span>
            <span
              class="vg-navbar__session-label vg-navbar__session-label--user"
              style="font-family: var(--font-body, Inter, sans-serif); font-size: 13px; font-weight: 500; color: var(--color-slate); max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"
              :title="user.email"
            >
              {{ user.name || user.email }}
            </span>
          </div>

          <!-- Role Quick Guide Link -->
          <a
            :href="quickGuideUrl"
            target="_blank"
            rel="noopener"
            class="vg-btn vg-btn-secondary vg-navbar__action-btn"
            :title="'Abrir guía rápida para ' + (isSiteSession ? 'Responsable de Sede' : roleLabel)"
            aria-label="Abrir guía rápida por rol en formato A4"
            data-testid="navbar-btn-role-guide"
          >
            <VgIcon name="book-open" size="sm" />
            <span class="vg-navbar__compact-label">Ayuda</span>
          </a>

          <!-- Logout Button (8px interactive radius) -->
          <button
            type="button"
            class="vg-btn vg-btn-secondary vg-navbar__action-btn"
            data-testid="navbar-logout"
            @click="handleLogout"
            title="Cerrar sesión activa"
          >
            <VgIcon name="log-out" size="sm" />
            <span
              v-if="(isTechnicianSession || isRestockerSession) && pendingOfflineCount > 0"
              data-testid="navbar-offline-queue-badge"
              style="display: inline-flex; align-items: center; gap: 4px; background-color: var(--color-warning-bg); border: 1px solid var(--color-warning-border); color: var(--color-warning-text); border-radius: var(--radius-interactive); padding: 1px 6px; font-family: var(--font-body); font-size: 11px; font-weight: 700;"
              :title="'Acciones pendientes de sincronizar: ' + pendingOfflineCount"
            >
              <VgIcon name="alert-triangle" size="sm" /> {{ pendingOfflineCount }}
            </span>
            <span>Salir</span>
          </button>
        </div>
      </div>

      <!-- Guardia de cierre de sesión con trabajo vivo en el dispositivo (Módulo 24,
           RF-06.1 / EARS 06.1): el recuento exacto se anuncia bajo la cabecera. -->
      <div
        v-if="logoutBlockedMessage"
        role="alert"
        data-testid="navbar-offline-logout-blocked"
        style="max-width: 1200px; margin: 0 auto; padding: 8px 16px 10px 16px;"
      >
        <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; background-color: var(--color-warning-bg); border: 1px solid var(--color-warning-border); color: var(--color-warning-text); border-radius: var(--radius-interactive); padding: 8px 12px; font-family: var(--font-body); font-size: 12px; line-height: 1.4;">
          <span style="display: inline-flex; align-items: flex-start; gap: 6px;"><VgIcon name="alert-triangle" size="sm" style="flex-shrink: 0; margin-top: 2px;" /><span>{{ logoutBlockedMessage }}</span></span>
          <button
            type="button"
            style="background: none; border: none; color: var(--color-warning-text); font-size: 14px; cursor: pointer;"
            aria-label="Descartar aviso"
            @click="logoutBlockedMessage = ''"
          >
            &times;
          </button>
        </div>
      </div>
    </header>
  `
};

export default AppNavbar;
