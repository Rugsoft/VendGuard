/**
 * VendGuard - QrReportView (QrReportView.js)
 * 
 * Vista móvil pública para el escaneo de código QR y reporte directo de averías (RF-03, RF-04, RF-05).
 * 
 * Características principales:
 * 1. Acceso Contextual Efímero: Sin autenticación previa de sede (EARS 3.1).
 * 2. Máquina Bloqueada: Selección fijada en chip de sólo lectura (EARS 3.2).
 * 3. Mandato Sanitario Art. II: Banner de advertencia en alimentos perecederos (EARS 3.3).
 * 4. Confirmación Post-Envío: Pantalla con código de ticket sin saltar al portal privado (EARS 3.4).
 * 5. Blindaje de Privacidad Art. V.4: Modo ACTIVE_INCIDENT sin exponer datos de técnicos (EARS 4.1).
 * 6. Aportación de Comentarios Adicionales: Sobre averías activas preexistentes (EARS 4.2).
 * 7. Control de Garantía de 48h: Modo UNDER_WARRANTY con opción de reapertura (EARS 4.3).
 * 8. Manejo Amigable de Concurrencia: Unificación automática ante envíos casi simultáneos (EARS 4.5).
 * 9. Mensaje de Cortesía: Ante máquina inactiva o no encontrada (EARS 5.2).
 * 
 * Respeta el Dogma Vanilla y el Sistema de Diseño Docker (design-tokens.css).
 */

import { api } from '../api.js';
import { INCIDENT_CATEGORIES, INCIDENT_STATUSES, MACHINE_TYPE_VG_ICONS } from '../utils/IncidentStatusPermissions.js';
import { VgIcon } from '../components/VgIcon.js';
import { QrInactiveMachineNotice } from '../components/QrInactiveMachineNotice.js';
import { QrRefundRequestBlock } from '../components/QrRefundRequestBlock.js';
import { QrSanitaryQuarantineModal } from '../components/QrSanitaryQuarantineModal.js';
import { QrSeasonalPauseNotice } from '../components/QrSeasonalPauseNotice.js';

export { INCIDENT_CATEGORIES };

export const QrReportView = {
  name: 'QrReportView',
  components: {
    VgIcon,
    QrInactiveMachineNotice,
    QrRefundRequestBlock,
    QrSanitaryQuarantineModal,
    QrSeasonalPauseNotice
  },
  props: {
    code: {
      type: String,
      default: ''
    },
    site: {
      type: String,
      default: ''
    }
  },
  emits: ['close', 'go-home'],
  data() {
    return {
      // Estado de carga y resolución
      loading: true,
      loadError: '',
      statusMode: 'CAN_REPORT', // 'CAN_REPORT' | 'ACTIVE_INCIDENT' | 'UNDER_WARRANTY' | 'NOT_FOUND' | 'INACTIVE' | 'SANITARY_QUARANTINE' | 'SEASONAL_PAUSE'
      inactiveNoticeMessage: '',
      alertData: null,

      // Datos resueltos de la máquina y sede
      machine: null,
      location: null,
      activeIncident: null,
      resolvedIncident: null,

      // Formulario de nuevo reporte (CAN_REPORT)
      category: 'TEMPERATURE_COLD',
      description: '',
      refundClaim: { refund_requested: false },
      refundClaimValid: true,
      reporterName: '',
      reporterPhone: '',
      // Correo opcional del ciudadano (RF-02.2). Si lo facilita, recibe la
      // confirmación y los avisos de resolución o cancelación; si lo deja en
      // blanco, el aviso se registra igual y solo la Sede recibe su proyección
      // (RF-02.4). Nunca se publica en la vista pública.
      reporterEmail: '',
      photoFile: null,
      photoPreviewUrl: null,
      photoError: '',

      // Estado del botón Copiar PIN del resguardo de devolución (Q5, QA-17)
      pinCopied: false,
      pinCopyFeedback: '',
      pinCopyError: false,
      pinCopyTimer: null,

      // Formulario de comentario adicional (ACTIVE_INCIDENT / UNDER_WARRANTY)
      showCommentForm: false,
      commentText: '',
      commentReporterName: '',
      commentReporterPhone: '',
      commentReporterEmail: '',
      commentSubmitted: false,

      // Estados de envío y confirmación
      isSubmitting: false,
      submitError: '',
      submitted: false,
      submittedTicket: null
    };
  },
  computed: {
    effectiveMachineCode() {
      if (this.code) {
        return this.code.trim().toUpperCase();
      }
      if (typeof window !== 'undefined' && window.location) {
        const urlParams = new URLSearchParams(window.location.search);
        return (urlParams.get('qr') || urlParams.get('code') || '').trim().toUpperCase();
      }
      return '';
    },
    effectiveSiteCode() {
      if (this.site) {
        return this.site.trim().toUpperCase();
      }
      if (typeof window !== 'undefined' && window.location) {
        const urlParams = new URLSearchParams(window.location.search);
        return (urlParams.get('site') || urlParams.get('site_code') || '').trim().toUpperCase();
      }
      return '';
    },
    isPerishable() {
      return this.machine?.is_perishable === true || this.machine?.machine_type === 'PERISHABLE_FOOD';
    },
    categories() {
      return INCIDENT_CATEGORIES;
    },
    isDescriptionValid() {
      return this.description.trim().length >= 5;
    },
    formattedTicketCode() {
      if (!this.submittedTicket?.ticket_code) return '';
      const code = this.submittedTicket.ticket_code;
      return code.startsWith('#') ? code : `#${code}`;
    },
    /** Importe del resguardo con el formato es-ES de la vista de seguimiento (H-49-UI-08). */
    formattedRefundAmount() {
      const amount = Number(this.submittedTicket?.refund?.claimed_amount);
      return Number.isFinite(amount)
        ? new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(amount)
        : '—';
    },
    /** Cuerpo de LOAD_ERROR sin repetir el título de la tarjeta (H-49-UI-09). */
    loadErrorDetail() {
      const fallback = 'Revisa tu conexión e inténtalo de nuevo.';
      const raw = String(this.loadError || '').trim();
      if (!raw) return fallback;
      const stripped = raw.replace(/^No pudimos conectar con el servicio[.:]?\s*/i, '').trim();
      return stripped || fallback;
    },
    /** Cuerpo de NOT_FOUND sin repetir el título de la tarjeta (H-49-UI-09). */
    notFoundDetail() {
      const fallback = 'Temporalmente fuera de servicio. Si necesitas asistencia, contacta con el servicio técnico.';
      const raw = String(this.loadError || '').trim();
      if (!raw) return fallback;
      const prefix = /^Máquina no identificada(\s+o)?[.:]?\s*/i;
      if (!prefix.test(raw)) return raw;
      const stripped = raw.replace(prefix, '').trim();
      if (!stripped) return fallback;
      return stripped.charAt(0).toUpperCase() + stripped.slice(1);
    },
    refundRequested() {
      return this.refundClaim?.refund_requested === true;
    },
    machineTypeIcon() {
      return MACHINE_TYPE_VG_ICONS[this.machine?.machine_type] || 'package';
    },

    /**
     * Error de formato del correo opcional del reporte (RF-02.2). Dejarlo vacío no
     * es un error; escribirlo mal sí, y el servidor rechaza el alta con 422.
     */
    reporterEmailError() {
      return this.describeEmailError(this.reporterEmail);
    },

    /** Igual que el anterior, para el correo del segundo informador (RF-05.9). */
    commentReporterEmailError() {
      return this.describeEmailError(this.commentReporterEmail);
    }
  },
  mounted() {
    this.resolveMachine();
  },
  beforeUnmount() {
    this.revokePhotoPreview();
    if (this.pinCopyTimer) {
      clearTimeout(this.pinCopyTimer);
      this.pinCopyTimer = null;
    }
  },
  methods: {
    /** Correo con forma válida; se comparte con la validación de los formularios. */
    isEmailLike(value) {
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
    },

    /**
     * Valida un correo opcional: vacío es válido, mal escrito no.
     *
     * Vive como método y no como regla duplicada en expresión porque el mensaje se
     * pinta en dos formularios distintos y el criterio tiene que ser uno solo.
     *
     * @param {string} email
     * @returns {string} Mensaje de error, o cadena vacía si es válido.
     */
    describeEmailError(email) {
      const value = String(email || '').trim();
      if (value === '') {
        return '';
      }
      return this.isEmailLike(value)
        ? ''
        : 'Introduce una dirección de correo válida o déjala en blanco.';
    },

    /**
     * Resuelve contextualmente el estado de la máquina tras escanear el QR (RF-03, RF-05)
     */
    async resolveMachine() {
      const code = this.effectiveMachineCode;
      if (!code) {
        this.statusMode = 'NOT_FOUND';
        this.loadError = 'No se ha proporcionado un código de máquina válido en el enlace QR.';
        this.loading = false;
        return;
      }

      this.loading = true;
      this.loadError = '';

      try {
        const res = await api.qr.scan(code, this.effectiveSiteCode || null);
        const data = res.data || res;

        // Máquina inactiva o retirada del parque (RF-04, EARS 2.12)
        if (data.status_mode === 'INACTIVE' || data.status === 'INACTIVE' || data.is_active === false || data.allow_reporting === false) {
          this.statusMode = 'INACTIVE';
          this.machine = {
            code: data.code || (data.machine ? data.machine.code : code),
            model: data.model || (data.machine ? data.machine.model : ''),
            machine_type_label: data.machine_type_label || (data.machine ? data.machine.machine_type_label : ''),
            floor_wing: data.floor_wing || (data.machine ? data.machine.floor_wing : ''),
            is_active: false
          };
          this.location = data.location || {
            name: data.location_name || '',
            contact_phone: data.support_phone || data.contact_phone || ''
          };
          this.inactiveNoticeMessage = data.message || 'Esta máquina de vending se encuentra temporalmente retirada o fuera de servicio. No es posible registrar nuevas incidencias sobre este dispositivo.';
          return;
        }

        // Máquina en Cuarentena Sanitaria (RF-PREV-04, Art. II)
        if (data.status_mode === 'SANITARY_QUARANTINE') {
          this.statusMode = 'SANITARY_QUARANTINE';
          this.machine = data.machine || null;
          this.location = data.location || null;
          this.alertData = data.alert || null;
          this.activeIncident = data.active_incident || null;
          return;
        }

        // Máquina en Pausa Estacional Programada (RF-PREV-01, EARS 1.5, Decisión 9)
        if (data.status_mode === 'SEASONAL_PAUSE') {
          this.statusMode = 'SEASONAL_PAUSE';
          this.machine = data.machine || null;
          this.location = data.location || null;
          this.alertData = data.alert || null;
          return;
        }

        this.machine = data.machine || null;
        this.location = data.location || null;
        this.statusMode = data.status_mode || 'CAN_REPORT';
        this.activeIncident = data.active_incident || null;
        this.resolvedIncident = data.resolved_incident || null;

        // Seleccionar automáticamente TEMPERATURE_COLD en perecederos como sugerencia prioritaria
        if (this.isPerishable) {
          this.category = 'TEMPERATURE_COLD';
        } else if (this.category === 'TEMPERATURE_COLD') {
          this.category = 'PRODUCT_JAM';
        }
      } catch (err) {
        const isTransientError = Boolean(
          err && (
            err.status === 0
            || Number(err.status) >= 500
            || err.code === 'REQUEST_TIMEOUT'
            || err.code === 'NETWORK_ERROR'
          )
        );
        this.statusMode = isTransientError ? 'LOAD_ERROR' : 'NOT_FOUND';
        // El 404 con ?site= trae la sede en error.details (EARS-03.4, H-49-UI-01).
        const supportPhone = String(err?.details?.location?.contact_phone || '').trim();
        this.location = !isTransientError && supportPhone ? { contact_phone: supportPhone } : null;
        this.loadError = err.message || (isTransientError
          ? 'No pudimos conectar con el servicio. Revisa tu conexión e inténtalo de nuevo.'
          : 'Máquina no identificada o temporalmente fuera de servicio. Si necesitas asistencia, contacta con el servicio técnico.');
      } finally {
        this.loading = false;
      }
    },

    /** Revoca la URL de objeto activa de la vista previa fotográfica (QA-17). */
    revokePhotoPreview() {
      if (this.photoPreviewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(this.photoPreviewUrl);
      }
      this.photoPreviewUrl = null;
    },

    /**
     * Gestiona la selección de fotografía de evidencia fotográfica (QA-17).
     * La validación es inline (photoError), sin diálogos nativos.
     */
    handlePhotoChange(event) {
      const file = event?.target?.files?.[0];
      this.photoError = '';
      if (!file) {
        this.revokePhotoPreview();
        this.photoFile = null;
        return;
      }

      if (file.size > 5 * 1024 * 1024) {
        this.photoError = 'La fotografía no debe superar los 5 MB de tamaño.';
        this.revokePhotoPreview();
        this.photoFile = null;
        if (event.target) event.target.value = '';
        return;
      }

      const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
      if (file.type && !allowedTypes.includes(file.type)) {
        this.photoError = 'Formato no válido. Usa JPG, PNG o WebP.';
        this.revokePhotoPreview();
        this.photoFile = null;
        if (event.target) event.target.value = '';
        return;
      }

      this.revokePhotoPreview();
      this.photoFile = file;
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        this.photoPreviewUrl = URL.createObjectURL(file);
      }
    },

    /** Limpia la fotografía seleccionada, su vista previa y el campo nativo. */
    clearPhoto() {
      this.revokePhotoPreview();
      this.photoFile = null;
      this.photoError = '';
      const input = this.$refs?.photoInput;
      if (input) {
        input.value = '';
      }
    },

    /**
     * Copia el PIN de recogida con degradación nativa y aviso inline (Q5, QA-17).
     */
    async copyPickupPin() {
      const pin = String(this.submittedTicket?.refund?.pickup_pin || '');
      if (!pin) return;

      if (this.pinCopyTimer) {
        clearTimeout(this.pinCopyTimer);
        this.pinCopyTimer = null;
      }

      let copied = false;
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(pin);
          copied = true;
        }
      } catch (err) {
        copied = false;
      }

      if (!copied && typeof document !== 'undefined' && document.body && typeof document.execCommand === 'function') {
        try {
          const textarea = document.createElement('textarea');
          textarea.value = pin;
          textarea.setAttribute('readonly', '');
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          document.body.appendChild(textarea);
          textarea.focus();
          if (typeof textarea.select === 'function') textarea.select();
          if (typeof textarea.setSelectionRange === 'function') textarea.setSelectionRange(0, pin.length);
          copied = document.execCommand('copy') === true;
          document.body.removeChild(textarea);
        } catch (err) {
          copied = false;
        }
      }

      if (copied) {
        this.pinCopied = true;
        this.pinCopyError = false;
        this.pinCopyFeedback = 'Copiado';
        this.pinCopyTimer = setTimeout(() => {
          this.pinCopied = false;
          this.pinCopyFeedback = '';
          this.pinCopyTimer = null;
        }, 2000);
      } else {
        this.pinCopied = false;
        this.pinCopyError = true;
        this.pinCopyFeedback = 'No se pudo copiar; anota el PIN mostrado arriba';
      }
    },

    /** Cierra el formulario de comentario adicional y limpia el error previo (QA-17). */
    cancelCommentForm() {
      this.showCommentForm = false;
      this.submitError = '';
    },

    /**
     * Envía el formulario público de reporte de avería (RF-03, RF-04)
     */
    handleRefundClaimValidity(valid) {
      this.refundClaimValid = Boolean(valid);
    },

    handleRefundClaimUpdate(claim) {
      this.refundClaim = claim && typeof claim === 'object'
        ? claim
        : { refund_requested: false };
    },

    async submitReport() {
      if (!this.isDescriptionValid || this.isSubmitting || (this.refundRequested && !this.refundClaimValid)) {
        return;
      }

      if (this.reporterEmailError) {
        this.submitError = this.reporterEmailError;
        return;
      }

      this.isSubmitting = true;
      this.submitError = '';

      // Los campos visibles de devolución tienen precedencia total sobre
      // cualquier valor previo oculto (Q1, QA-14). Si contact_phone trae un
      // correo, reporter_phone viaja null y reporter_email no se autorrellena.
      const refundName = String(this.refundClaim?.contact_name || '').trim();
      const refundContact = String(this.refundClaim?.contact_phone || '').trim();
      const effectiveReporterName = this.refundRequested
        ? refundName
        : this.reporterName.trim();
      const effectiveReporterPhone = this.refundRequested
        ? (!this.isEmailLike(refundContact) ? refundContact : '')
        : this.reporterPhone.trim();

      // Correo opcional normalizado una sola vez: vacío significa «sin aviso postal»
      // y no debe viajar como cadena vacía (RF-02.2, RF-02.4).
      const reporterEmail = String(this.reporterEmail || '').trim().toLowerCase();

      try {
        let payload;
        // Si hay archivo fotográfico, enviar como FormData (multipart/form-data)
        if (this.photoFile) {
          payload = new FormData();
          payload.append('machine_code', this.machine.code);
          payload.append('category', this.category);
          payload.append('description', this.description.trim());
          if (effectiveReporterName) payload.append('reporter_name', effectiveReporterName);
          if (effectiveReporterPhone) payload.append('reporter_phone', effectiveReporterPhone);
          if (reporterEmail !== '') payload.append('reporter_email', reporterEmail);
          if (this.refundRequested) {
            for (const [key, value] of Object.entries(this.refundClaim)) {
              payload.append(key, value === null || value === undefined ? '' : String(value));
            }
          }
          payload.append('photo', this.photoFile);
        } else {
          payload = {
            machine_code: this.machine.code,
            category: this.category,
            description: this.description.trim(),
            reporter_name: effectiveReporterName || null,
            reporter_phone: effectiveReporterPhone || null,
            ...(reporterEmail !== '' ? { reporter_email: reporterEmail } : {}),
            ...(this.refundRequested ? this.refundClaim : {})
          };
        }

        const res = await api.qr.report(payload);
        const data = res.data || res;

        this.submittedTicket = {
          ticket_code: data.ticket_code || '#TICK-REGISTRADO',
          status: data.status || INCIDENT_STATUSES.REGISTERED,
          urgency: data.urgency || '',
          merged: Boolean(data.merged),
          message: data.message || res.message || 'Incidencia registrada con éxito.',
          refund: data.refund || null
        };
        this.submitted = true;
      } catch (err) {
        this.submitError = err.message || 'Error al enviar el reporte. Por favor, inténtalo de nuevo.';
      } finally {
        this.isSubmitting = false;
      }
    },

    /**
     * Añade un comentario o evidencia adicional a una avería activa preexistente (EARS 4.2)
     */
    async submitAdditionalComment() {
      if (!this.commentText.trim() || this.isSubmitting) {
        return;
      }

      if (this.commentReporterEmailError) {
        this.submitError = this.commentReporterEmailError;
        return;
      }

      this.isSubmitting = true;
      this.submitError = '';

      try {
        const payload = {
          machine_code: this.machine.code,
          category: this.activeIncident?.category || 'OTHER',
          description: this.commentText.trim(),
          reporter_name: this.commentReporterName.trim() || null,
          reporter_phone: this.commentReporterPhone.trim() || null,
          ...(String(this.commentReporterEmail || '').trim() !== ''
            ? { reporter_email: String(this.commentReporterEmail).trim().toLowerCase() }
            : {})
        };

        const res = await api.qr.report(payload);
        const data = res.data || res;

        this.commentSubmitted = true;
        this.submittedTicket = {
          ticket_code: data.ticket_code || this.activeIncident?.ticket_code || '',
          merged: true,
          message: data.message || 'Tus observaciones han sido añadidas al ticket en curso.'
        };
      } catch (err) {
        this.submitError = err.message || 'Error al registrar tus observaciones.';
      } finally {
        this.isSubmitting = false;
      }
    },

    /**
     * Vuelve al inicio o portal principal
     */
    goHome() {
      this.$emit('go-home');
      if (typeof window !== 'undefined' && window.location) {
        window.location.href = '/';
      }
    }
  },
  template: `
    <div class="vg-public-shell qr-report-view" data-testid="qr-report-view">
      <!-- 1. Cabecera Institucional Móvil -->
      <header class="vg-public-header">
        <div class="vg-public-header__inner">
          <VgIcon name="shield-check" size="md" />
          <span style="font-family: var(--font-display); font-weight: 700; color: var(--color-primary-dark);">VendGuard</span>
          <span class="vg-badge" style="margin-left: auto; background-color: var(--color-primary-subtle); color: var(--color-primary-dark);">Asistencia QR</span>
        </div>
      </header>

      <main class="vg-public-main">
        <!-- 2. Estado de Carga con skeleton -->
        <div v-if="loading" data-testid="loading-state" aria-busy="true" style="display: flex; flex-direction: column; gap: 16px;">
          <div class="vg-public-skeleton">
            <div class="vg-public-skeleton-line" style="width: 55%; height: 16px;"></div>
            <div class="vg-public-skeleton-line" style="width: 80%;"></div>
            <div class="vg-public-skeleton-line" style="width: 65%;"></div>
          </div>
          <div class="vg-public-skeleton">
            <div class="vg-public-skeleton-line" style="width: 45%; height: 16px;"></div>
            <div class="vg-public-skeleton-line" style="width: 100%;"></div>
            <div class="vg-public-skeleton-line" style="width: 90%;"></div>
            <div class="vg-public-skeleton-line" style="width: 70%;"></div>
          </div>
          <p style="margin: 0; display: flex; align-items: center; gap: 8px; font-size: var(--font-size-caption); color: var(--color-ink-muted);">
            <span class="vg-public-spinner" aria-hidden="true"></span>
            <span>Identificando máquina y verificando estado del servicio...</span>
          </p>
        </div>

        <!-- 3. Pantalla de Confirmación Post-Envío (EARS 3.4 / EARS 4.5) -->
        <div v-else-if="submitted" class="vg-public-card qr-confirmation-card" data-testid="confirmation-card">
          <div
            class="vg-public-icon-badge"
            :class="submittedTicket?.merged ? 'vg-public-icon-badge--info' : 'vg-public-icon-badge--success'"
          >
            <VgIcon :name="submittedTicket?.merged ? 'info' : 'check-circle'" size="lg" />
          </div>

          <h1 class="qr-title-display">
            {{ submittedTicket?.merged ? 'Observación Unificada' : '¡Aviso Registrado con Éxito!' }}
          </h1>

          <div class="qr-ticket-badge" data-testid="ticket-code-badge" style="font-variant-numeric: tabular-nums;">
            <span class="qr-ticket-label">Código de Ticket:</span>
            <strong class="qr-ticket-number" style="font-variant-numeric: tabular-nums;">{{ formattedTicketCode }}</strong>
          </div>

          <div class="qr-confirmation-summary">
            <div class="qr-summary-row">
              <span class="qr-summary-label">Máquina:</span>
              <span class="qr-summary-value">{{ machine?.code }} ({{ machine?.model }})</span>
            </div>
            <div class="qr-summary-row">
              <span class="qr-summary-label">Ubicación:</span>
              <span class="qr-summary-value">{{ location?.name }} - {{ machine?.floor_wing }}</span>
            </div>
          </div>

          <p class="qr-confirmation-message" data-testid="confirmation-message">
            {{ submittedTicket?.message || 'Nuestro equipo técnico ha recibido tu aviso y se ocupará de resolver la avería lo antes posible.' }}
          </p>

          <section v-if="submittedTicket?.refund" class="vg-public-card qr-refund-receipt-card" data-testid="refund-receipt-card" aria-labelledby="refund-receipt-title">
            <h3 id="refund-receipt-title" class="qr-card-title">Resguardo de tu solicitud de devolución</h3>
            <p class="qr-confirmation-message">Importe solicitado: <strong style="font-variant-numeric: tabular-nums;">{{ formattedRefundAmount }}</strong></p>

            <div v-if="submittedTicket.refund.pickup_pin" class="qr-refund-pin" data-testid="refund-pickup-pin">
              <span class="qr-summary-label">PIN para recoger el dinero en conserjería</span>
              <strong class="vg-public-pin-display" style="display: block; text-align: center; margin-top: 8px;" aria-label="PIN de recogida">{{ submittedTicket.refund.pickup_pin }}</strong>
              <button
                v-if="submittedTicket.refund.pickup_pin"
                type="button"
                class="vg-btn vg-btn-secondary w-100"
                style="margin-top: 8px;"
                @click="copyPickupPin"
                data-testid="copy-pickup-pin-btn"
              >
                <VgIcon :name="pinCopied ? 'check' : 'clipboard'" size="sm" />
                <span>{{ pinCopied ? 'Copiado' : 'Copiar PIN' }}</span>
              </button>
              <p
                v-if="pinCopyFeedback"
                role="status"
                aria-live="polite"
                data-testid="pin-copy-feedback"
                :style="{ marginTop: '6px', fontSize: 'var(--font-size-caption)', color: pinCopyError ? 'var(--color-error-text)' : 'var(--color-success-text)' }"
              >{{ pinCopyFeedback }}</p>
            </div>

            <a
              v-if="submittedTicket.refund.tracking_url"
              :href="submittedTicket.refund.tracking_url"
              class="vg-btn vg-btn-lg vg-btn-primary w-100"
              data-testid="refund-tracking-link"
            >Seguir mi devolución</a>
          </section>

          <div class="qr-thank-you-box">
            <p style="display: flex; align-items: center; justify-content: center; gap: 6px;">
              <VgIcon name="check" size="sm" />
              <span>Gracias por tu colaboración para mantener el servicio en perfecto estado.</span>
            </p>
          </div>

          <button type="button" class="vg-btn vg-btn-lg vg-btn-secondary w-100" @click="goHome">
            Ir a la portada de VendGuard
          </button>
        </div>

        <!-- 4. Máquina en Cuarentena Sanitaria (RF-PREV-01, RF-PREV-04, Art. II) -->
        <QrSanitaryQuarantineModal
          v-else-if="statusMode === 'SANITARY_QUARANTINE'"
          :machine="machine"
          :location="location"
          :alert="alertData"
          :active-incident="activeIncident"
          @go-home="goHome"
        />

        <!-- 4b. Máquina en Pausa Estacional (RF-PREV-01, EARS 1.5, Decisión 9) -->
        <QrSeasonalPauseNotice
          v-else-if="statusMode === 'SEASONAL_PAUSE'"
          :machine="machine"
          :location="location"
          :alert="alertData"
          @go-home="goHome"
        />

        <!-- 4c. Máquina Inactiva / Retirada del Parque (RF-04, EARS 2.12) -->
        <QrInactiveMachineNotice
          v-else-if="statusMode === 'INACTIVE'"
          :machine="machine"
          :location="location"
          :message="inactiveNoticeMessage"
          @go-home="goHome"
        />

        <!-- 5a. Error Transitorio de Conexión (Q2) -->
        <div v-else-if="statusMode === 'LOAD_ERROR'" class="vg-public-card qr-error-card" data-testid="load-error-card">
          <div class="vg-public-icon-badge vg-public-icon-badge--warning">
            <VgIcon name="alert-triangle" size="lg" />
          </div>
          <h1 class="qr-card-title">No pudimos conectar con el servicio</h1>
          <p class="qr-error-desc">
            {{ loadErrorDetail }}
          </p>
          <button type="button" class="vg-btn vg-btn-lg vg-btn-primary w-100" @click="resolveMachine">
            <VgIcon name="rotate-ccw" size="sm" />
            <span>Reintentar</span>
          </button>
          <button type="button" class="vg-btn vg-btn-lg vg-btn-secondary w-100" style="margin-top: 8px;" @click="goHome">
            Ir a la portada de VendGuard
          </button>
        </div>

        <!-- 5b. Máquina No Encontrada (EARS 5.2) -->
        <div v-else-if="statusMode === 'NOT_FOUND'" class="vg-public-card qr-error-card" data-testid="not-found-card">
          <div class="vg-public-icon-badge vg-public-icon-badge--warning">
            <VgIcon name="alert-triangle" size="lg" />
          </div>
          <h1 class="qr-card-title">Máquina no identificada</h1>
          <p class="qr-error-desc" data-testid="not-found-message">
            {{ notFoundDetail }}
          </p>
          <div class="qr-support-box" v-if="location?.contact_phone">
            <a :href="'tel:' + location.contact_phone" class="vg-btn vg-btn-lg vg-btn-primary w-100">
              <VgIcon name="phone" size="sm" />
              <span>{{ location.contact_phone }}</span>
            </a>
          </div>
          <button type="button" class="vg-btn vg-btn-lg vg-btn-secondary w-100" style="margin-top: 8px;" @click="goHome">
            Ir a la portada de VendGuard
          </button>
        </div>

        <!-- 5. Flujos Operativos Normales (Máquina Identificada) -->
        <div v-else class="qr-flow-container" style="display: flex; flex-direction: column; gap: 16px;">
          <!-- A) Selector de Máquina Bloqueado (EARS 3.1, 3.2 / QA-4) -->
          <div class="vg-public-card" data-testid="machine-locked-chip">
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; flex-wrap: wrap;">
              <span class="vg-badge" style="background-color: var(--color-primary-subtle); color: var(--color-primary-dark); font-variant-numeric: tabular-nums;">
                <VgIcon :name="machineTypeIcon" size="sm" />
                <span style="margin-left: 4px;">[{{ machine?.code }}]</span>
              </span>
              <span style="margin-left: auto; display: inline-flex; align-items: center; gap: 4px; font-size: var(--font-size-caption); color: var(--color-ink-muted);">
                <VgIcon name="lock" size="sm" />
                <span>{{ statusMode === 'CAN_REPORT' ? 'Bloqueada en selección' : (statusMode === 'UNDER_WARRANTY' ? 'En garantía' : 'Aviso abierto') }}</span>
              </span>
            </div>
            <div style="display: flex; flex-direction: column; gap: 4px;">
              <span class="qr-machine-model" style="font-weight: 600; color: var(--color-ink); max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">{{ machine?.model }}</span>
              <span style="display: inline-flex; align-items: center; gap: 6px; font-size: var(--font-size-caption); color: var(--color-ink-secondary);">
                <VgIcon name="map-pin" size="sm" />
                <span>{{ location?.name }} ({{ machine?.floor_wing }})</span>
              </span>
            </div>
          </div>

          <!-- B) Banner Sanitario de Alimentos Perecederos (EARS 3.3 / Art. II Constitución) -->
          <div
            v-if="isPerishable"
            class="vg-public-card"
            data-testid="perishable-health-banner"
            style="border-color: var(--color-error-border); background-color: var(--color-error-bg);"
          >
            <div style="display: flex; align-items: flex-start; gap: 10px;">
              <span class="vg-public-icon-badge vg-public-icon-badge--error" style="flex-shrink: 0;">
                <VgIcon name="alert-triangle" size="md" />
              </span>
              <div>
                <strong style="color: var(--color-error-text);">Máquina de alimentos frescos:</strong>
                <p style="margin: 4px 0 0; color: var(--color-error-text);">Si los productos están templados o la máquina no enfría, notifícalo como rotura de frío para intervención crítica prioritaria.</p>
              </div>
            </div>
          </div>

          <!-- C) Caso 1: Máquina con Avería Activa Abierta (EARS 4.1, 4.2 / Art. V.4) -->
          <div v-if="statusMode === 'ACTIVE_INCIDENT'" class="vg-public-card qr-active-incident-card" data-testid="active-incident-panel">
            <div class="vg-badge" style="background-color: var(--color-info-bg); color: var(--color-info-text);">
              <VgIcon name="info" size="sm" />
              <span style="margin-left: 4px;">Avería en curso de atención</span>
            </div>

            <h3 class="qr-active-title">Esta máquina ya tiene un aviso abierto</h3>
            <p class="qr-active-subtitle">
              Nuestro equipo técnico ya está al corriente de la avería. Los técnicos tienen asignado este equipo para su reparación.
            </p>

            <div class="qr-active-details">
              <div class="qr-detail-item">
                <span class="qr-detail-k">Ticket:</span>
                <span class="qr-detail-v font-mono" style="font-variant-numeric: tabular-nums; white-space: nowrap;">#{{ activeIncident?.ticket_code }}</span>
              </div>
              <div class="qr-detail-item">
                <span class="qr-detail-k">Estado:</span>
                <span class="qr-detail-v">{{ activeIncident?.status_label || activeIncident?.public_status || 'En trámite' }}</span>
              </div>
              <div class="qr-detail-item" v-if="activeIncident?.reported_at">
                <span class="qr-detail-k">Reportado:</span>
                <span class="qr-detail-v" style="font-variant-numeric: tabular-nums;">{{ activeIncident.reported_at }}</span>
              </div>
            </div>

            <!-- Formulario Desplegable para Añadir Observación Adicional (EARS 4.2) -->
            <div class="qr-additional-comment-section">
              <div v-if="!showCommentForm && !commentSubmitted">
                <button type="button" class="vg-btn vg-btn-lg vg-btn-secondary w-100" @click="showCommentForm = true" data-testid="btn-add-comment">
                  <VgIcon name="message-square" size="sm" />
                  <span>Aportar observación adicional</span>
                </button>
              </div>

              <div v-else-if="commentSubmitted" class="qr-comment-success-notice">
                <p style="display: flex; align-items: center; gap: 6px;">
                  <VgIcon name="check-circle" size="sm" />
                  <span>Tus observaciones adicionales han sido enviadas al ticket #{{ activeIncident?.ticket_code }}.</span>
                </p>
              </div>

              <form v-else @submit.prevent="submitAdditionalComment" class="qr-comment-form" data-testid="additional-comment-form">
                <h4 class="qr-form-subtitle">Añadir detalles sobre la avería:</h4>
                <div>
                  <label class="vg-label" for="additional-comment-text">Descripción de la observación <span aria-hidden="true">*</span></label>
                  <textarea
                    id="additional-comment-text"
                    v-model="commentText"
                    class="vg-textarea"
                    rows="3"
                    placeholder="Describe lo ocurrido (ej: dinero retenido, ruidos extraños, intento de compra fallido)..."
                    required
                  ></textarea>
                </div>
                <div style="display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));">
                  <div>
                    <label class="vg-label" for="comment-reporter-name">Tu nombre <span style="font-weight: 400; color: var(--color-ink-muted);">(opcional)</span></label>
                    <input
                      id="comment-reporter-name"
                      v-model="commentReporterName"
                      type="text"
                      class="vg-input"
                      placeholder="Tu nombre (opcional)"
                    />
                  </div>
                  <div>
                    <label class="vg-label" for="comment-reporter-phone">Teléfono móvil <span style="font-weight: 400; color: var(--color-ink-muted);">(opcional)</span></label>
                    <input
                      id="comment-reporter-phone"
                      v-model="commentReporterPhone"
                      type="tel"
                      class="vg-input"
                      placeholder="Teléfono móvil (opcional)"
                    />
                  </div>
                </div>
                <div>
                  <label class="vg-label" for="comment-reporter-email">Correo electrónico para notificaciones <span style="font-weight: 400; color: var(--color-ink-muted);">(opcional)</span></label>
                  <input
                    id="comment-reporter-email"
                    v-model="commentReporterEmail"
                    type="email"
                    class="vg-input"
                    placeholder="Correo electrónico para notificaciones (opcional)"
                    autocomplete="email"
                    maxlength="150"
                    :aria-invalid="Boolean(commentReporterEmailError)"
                    aria-describedby="comment-reporter-email-error"
                    data-testid="comment-reporter-email-input"
                  />
                  <span
                    v-if="commentReporterEmailError"
                    id="comment-reporter-email-error"
                    class="vg-field-error"
                    role="alert"
                    data-testid="comment-reporter-email-error"
                  >{{ commentReporterEmailError }}</span>
                  <span v-else style="display: block; margin-top: 4px; font-size: var(--font-size-caption); color: var(--color-ink-muted);">Tu correo no se publica.</span>
                </div>

                <div v-if="submitError" class="vg-field-error" role="alert">{{ submitError }}</div>

                <div class="qr-form-actions">
                  <button type="button" class="vg-btn vg-btn-ghost" @click="cancelCommentForm">Cancelar</button>
                  <button
                    type="submit"
                    class="vg-btn vg-btn-primary"
                    :disabled="!commentText.trim() || isSubmitting || Boolean(commentReporterEmailError)"
                  >
                    {{ isSubmitting ? 'Enviando...' : 'Añadir al ticket' }}
                  </button>
                </div>
              </form>
            </div>
          </div>

          <!-- D) Caso 2: Máquina en Garantía de 48h (EARS 4.3 / A2) -->
          <div v-else-if="statusMode === 'UNDER_WARRANTY'" class="vg-public-card qr-warranty-card" data-testid="warranty-panel">
            <div class="vg-badge" style="background-color: var(--color-warning-bg); color: var(--color-warning-text);">
              <VgIcon name="shield-check" size="sm" />
              <span style="margin-left: 4px;">Garantía de Reparación</span>
            </div>
            <h3 class="qr-warranty-title">Máquina reparada recientemente</h3>
            <p class="qr-warranty-desc">
              Esta máquina fue reparada el <span style="white-space: nowrap; font-variant-numeric: tabular-nums;">{{ resolvedIncident?.resolved_at }}</span>. Si la avería ha vuelto a reproducirse, puedes solicitar la reapertura inmediata.
            </p>
            <button type="button" class="vg-btn vg-btn-lg vg-btn-warning w-100" @click="statusMode = 'CAN_REPORT'">
              <VgIcon name="rotate-ccw" size="sm" />
              <span>El problema continúa / Solicitar reapertura</span>
            </button>
          </div>

          <!-- E) Caso 3: Máquina Limpia - Formulario de Reporte Completo (EARS 3.1–3.4) -->
          <div v-else-if="statusMode === 'CAN_REPORT'" class="vg-public-card qr-report-card" data-testid="report-form-card">
            <h1 class="qr-card-title">Notificar Avería o Incidencia</h1>
            <p class="qr-card-subtitle">
              Indica qué problema presenta la máquina para enviar al técnico más cercano.
            </p>

            <form @submit.prevent="submitReport" class="qr-form" style="display: flex; flex-direction: column; gap: 16px;">
              <!-- Categoría: radiogroup táctil (QA-13, A3) -->
              <fieldset role="radiogroup" id="category-select" data-testid="category-select" class="vg-public-radio-group">
                <legend class="vg-label">Tipo de problema <span aria-hidden="true">*</span></legend>
                <label v-for="cat in categories" :key="cat.value" class="vg-public-radio-option">
                  <input
                    type="radio"
                    name="incident-category"
                    :value="cat.value"
                    v-model="category"
                    class="sr-only"
                  />
                  <VgIcon :name="cat.vgIcon" size="sm" />
                  <span>{{ cat.label }}</span>
                  <span
                    v-if="isPerishable && cat.value === 'TEMPERATURE_COLD'"
                    class="vg-badge"
                    style="margin-left: auto; background-color: var(--color-error-bg); color: var(--color-error-text); border: 1px solid var(--color-error-border);"
                  >Prioridad sanitaria</span>
                </label>
              </fieldset>

              <!-- Descripción -->
              <div>
                <label class="vg-label" for="description-input">
                  Descripción de lo ocurrido <span aria-hidden="true">*</span>
                </label>
                <textarea
                  id="description-input"
                  v-model="description"
                  class="vg-textarea"
                  rows="3"
                  placeholder="Describe el fallo (ej.: no cae el producto, no da cambio)."
                  required
                  minlength="5"
                  data-testid="description-input"
                ></textarea>
                <span v-if="description.length > 0 && description.length < 5" class="vg-field-error">
                  Mínimo 5 caracteres ({{ description.length }} escritos)
                </span>
                <span v-else style="display: block; margin-top: 4px; font-size: var(--font-size-caption); color: var(--color-ink-muted);">
                  Mínimo 5 caracteres ({{ description.length }} escritos)
                </span>
              </div>

              <!-- Solicitud de devolución opcional (RF-REF-01/02) -->
              <QrRefundRequestBlock
                :model-value="refundClaim"
                :has-physical-reception="location?.has_physical_reception !== false"
                :disabled="isSubmitting"
                @update:model-value="handleRefundClaimUpdate"
                @validity-change="handleRefundClaimValidity"
              />

              <!-- Datos de contacto opcionales: plegados salvo solicitud de devolución (Q1, QA-14) -->
              <template v-if="!refundRequested">
                <details class="vg-public-details">
                  <summary style="cursor: pointer; font-size: var(--font-size-caption); font-weight: 600; color: var(--color-ink-secondary);">
                    Añadir datos de contacto (opcional)
                  </summary>
                  <div style="display: flex; flex-direction: column; gap: 12px; margin-top: 12px;">
                    <div>
                      <label class="vg-label" for="reporter-name">Tu nombre <span style="font-weight: 400; color: var(--color-ink-muted);">(opcional)</span></label>
                      <input
                        id="reporter-name"
                        v-model="reporterName"
                        type="text"
                        class="vg-input"
                        placeholder="Ej.: Ana García"
                        data-testid="reporter-name-input"
                      />
                    </div>
                    <div>
                      <label class="vg-label" for="reporter-phone">Teléfono móvil <span style="font-weight: 400; color: var(--color-ink-muted);">(opcional)</span></label>
                      <input
                        id="reporter-phone"
                        v-model="reporterPhone"
                        type="tel"
                        class="vg-input"
                        placeholder="600 000 000"
                        data-testid="reporter-phone-input"
                      />
                    </div>
                    <div>
                      <label class="vg-label" for="reporter-email">
                        Correo electrónico para notificaciones <span style="font-weight: 400; color: var(--color-ink-muted);">(opcional)</span>
                      </label>
                      <input
                        id="reporter-email"
                        v-model="reporterEmail"
                        type="email"
                        class="vg-input"
                        placeholder="tu.correo@ejemplo.com"
                        autocomplete="email"
                        maxlength="150"
                        :aria-invalid="Boolean(reporterEmailError)"
                        aria-describedby="reporter-email-hint reporter-email-error"
                        data-testid="reporter-email-input"
                      />
                      <span
                        v-if="reporterEmailError"
                        id="reporter-email-error"
                        class="vg-field-error"
                        role="alert"
                        data-testid="reporter-email-error"
                      >{{ reporterEmailError }}</span>
                      <span v-else id="reporter-email-hint" style="display: block; margin-top: 4px; font-size: var(--font-size-caption); color: var(--color-ink-muted);">
                        Te enviaremos la confirmación del aviso y el cierre del ticket. Tu correo no se publica.
                      </span>
                    </div>
                  </div>
                </details>
              </template>

              <div v-else>
                <label class="vg-label" for="reporter-email">
                  Correo electrónico para notificaciones <span style="font-weight: 400; color: var(--color-ink-muted);">(opcional)</span>
                </label>
                <input
                  id="reporter-email"
                  v-model="reporterEmail"
                  type="email"
                  class="vg-input"
                  placeholder="tu.correo@ejemplo.com"
                  autocomplete="email"
                  maxlength="150"
                  :aria-invalid="Boolean(reporterEmailError)"
                  aria-describedby="reporter-email-hint reporter-email-error"
                  data-testid="reporter-email-input"
                />
                <span
                  v-if="reporterEmailError"
                  id="reporter-email-error"
                  class="vg-field-error"
                  role="alert"
                  data-testid="reporter-email-error"
                >{{ reporterEmailError }}</span>
                <span v-else id="reporter-email-hint" style="display: block; margin-top: 4px; font-size: var(--font-size-caption); color: var(--color-ink-muted);">
                  Tu correo no se publica.
                </span>
              </div>

              <!-- Adjuntar Fotografía (QA-17) -->
              <div>
                <label class="vg-label" for="photo-input">Adjuntar foto del fallo <span style="font-weight: 400; color: var(--color-ink-muted);">(opcional, máx 5 MB)</span></label>
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  <input
                    id="photo-input"
                    ref="photoInput"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    @change="handlePhotoChange"
                    class="sr-only"
                    tabindex="-1"
                    hidden
                    :aria-invalid="Boolean(photoError)"
                    aria-describedby="photo-error"
                    data-testid="photo-input"
                  />
                  <button
                    type="button"
                    class="vg-btn vg-btn-secondary"
                    style="min-height: 44px; max-width: 100%;"
                    @click="$refs.photoInput.click()"
                    aria-describedby="photo-error"
                    data-testid="photo-picker-btn"
                  >
                    <VgIcon name="camera" size="sm" />
                    <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 210px;">{{ photoFile ? photoFile.name : 'Seleccionar foto' }}</span>
                  </button>
                </div>
                <span v-if="photoError" id="photo-error" class="vg-field-error" role="alert" data-testid="photo-error">{{ photoError }}</span>
                <div v-if="photoPreviewUrl" class="qr-photo-preview-wrap">
                  <img :src="photoPreviewUrl" alt="Vista previa de la fotografía adjunta" class="qr-photo-preview" />
                  <button type="button" class="vg-btn vg-btn-ghost" @click="clearPhoto" data-testid="clear-photo-btn">
                    <VgIcon name="trash" size="sm" />
                    <span>Quitar foto</span>
                  </button>
                </div>
              </div>

              <!-- Error de Envío -->
              <div v-if="submitError" class="vg-field-error" role="alert" data-testid="submit-error">
                {{ submitError }}
              </div>

              <!-- Botón de Envío -->
              <button
                type="submit"
                class="vg-btn vg-btn-lg vg-btn-primary w-100"
                :disabled="!isDescriptionValid || isSubmitting || Boolean(reporterEmailError) || (refundRequested && !refundClaimValid)"
                data-testid="submit-report-btn"
              >
                <span v-if="isSubmitting" class="vg-public-spinner" aria-hidden="true"></span>
                <VgIcon v-else name="check" size="sm" />
                <span>{{ isSubmitting ? 'Enviando...' : 'Enviar Reporte de Avería' }}</span>
              </button>
            </form>
          </div>
        </div>
      </main>

      <footer class="vg-public-footer">
        <p style="margin: 0;">VendGuard © 2026 · Soporte Técnico de Vending Inteligente</p>
      </footer>
    </div>
  `
};


export default QrReportView;
