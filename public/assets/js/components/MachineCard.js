/**
 * VendGuard - MachineCard Component (MachineCard.js)
 *
 * Renders individual vending machine card for the Location Responsible portal.
 * Adheres to the «Estudio Cálido» design system (M46, T-M46-03):
 * - 3 zones: identity, single state block with Art. II sanitary precedence, actions.
 * - Card radius from --radius-card, interactive radius from .vg-btn.
 * - Immediate visual distinction between operational machines and machines with incidents (RF-02).
 * - Zero hex literals and zero emojis; line icons via VgIcon.
 *
 * Módulo 10 (T-COM-14): cada avería activa (en curso o en garantía) expone una
 * insignia interactiva de conversación con el recuento numérico de comentarios
 * PÚBLICOS (`active_incident.public_comments_count`). El total de mensajes jamás
 * se lee en este canal: contabilizar notas internas revelaría su existencia al
 * Responsable de Sede (RF-01.1, RF-02.1, Constitución Art. V.4).
 */

import { IncidentBadge } from './IncidentBadge.js';
import { VgIcon } from './VgIcon.js';
import {
  MACHINE_TYPE_LABELS,
  MACHINE_TYPE_VG_ICONS,
  isPerishableMachineType,
  isResolvedStatus,
  isPendingInfoStatus,
  isSanitaryQuarantine,
  isCriticalUrgency,
  SANITARY_THERMAL_RISK_LABEL,
  AMBER_TECHNICAL_TOKENS
} from '../utils/IncidentStatusPermissions.js';
import { PAUSE_REASON_CATEGORIES } from './PendingInfoPauseModal.js';
import {
  officialTechnicianAlias,
  opportunisticModeLabel,
  opportunisticOriginLabel
} from '../utils/OpportunisticContext.js';

// Machine-type labels and the sanitary perishable rule live in the shared
// module utils/IncidentStatusPermissions.js (mirrors MachineType.php); M46 maps
// machine types to VgIcon names and keeps a neutral fallback for unknown types.

export const MachineCard = {
  name: 'MachineCard',
  components: {
    IncidentBadge,
    VgIcon
  },
  props: {
    /**
     * Machine data object:
     * { id, code, model, machine_type, floor_wing, notes, active_incident }
     */
    machine: {
      type: Object,
      required: true
    }
  },
  emits: ['report', 'open-comments', 'reopen', 'select', 'previous-sheet'],
  computed: {
    activeIncident() {
      return this.machine?.active_incident || null;
    },
    hasActiveIncident() {
      return this.activeIncident !== null;
    },
    /**
     * Reapertura con albarán previo (Módulo 43, QA-1): solo entonces la tarjeta
     * ofrece la lectura del papel firmado de la visita anterior.
     */
    hasPreviousServiceSheet() {
      return this.activeIncident?.has_previous_service_sheet === true;
    },
    isUnderWarranty() {
      if (!this.activeIncident) return false;
      return isResolvedStatus(this.activeIncident.status);
    },
    isPendingInfo() {
      if (!this.activeIncident) return false;
      return isPendingInfoStatus(this.activeIncident.status);
    },
    isCriticalUrgencyActive() {
      return this.hasActiveIncident && isCriticalUrgency(this.activeIncident?.urgency);
    },
    pendingInfoReasonLabel() {
      if (!this.activeIncident) return '';
      const direct = this.activeIncident.pending_info_reason_category_label;
      if (direct && typeof direct === 'string' && direct.trim() !== '') {
        return direct;
      }
      const raw = this.activeIncident.pending_info_reason_category;
      if (raw) {
        const found = PAUSE_REASON_CATEGORIES.find(c => c.value === raw);
        if (found) {
          return found.label;
        }
      }
      return 'Información pendiente de la sede';
    },
    pendingInfoReasonText() {
      return this.activeIncident?.pending_info_reason_text || '';
    },
    typeInfo() {
      const type = this.machine?.machine_type;
      if (MACHINE_TYPE_LABELS[type]) {
        return {
          label: MACHINE_TYPE_LABELS[type],
          vgIcon: MACHINE_TYPE_VG_ICONS[type] || 'layout-grid',
          isPerishable: isPerishableMachineType(type)
        };
      }
      return { label: type || 'Máquina', vgIcon: 'layout-grid', isPerishable: false };
    },
    /**
     * Máquina en cuarentena sanitaria (RF-03.5.1, Constitución Art. II).
     *
     * El servidor publica `sanitary_status` en cada máquina del parque de la sede; el
     * distintivo de riesgo térmico se enciende sólo con el valor `QUARANTINE`. No es
     * dato interno del expediente: es el mismo rótulo que recibe el ciudadano que
     * escanea el QR, de modo que la sede sabe por qué su máquina está bloqueada sin
     * conocer una sola causa de pausa interna (Art. V.4).
     */
    isSanitaryQuarantine() {
      return isSanitaryQuarantine(this.machine?.sanitary_status);
    },
    thermalRiskLabel() {
      return SANITARY_THERMAL_RISK_LABEL;
    },
    /**
     * Borde determinista por estado (QA-7, QA-8, QA-13): un único token CSS por
     * prioridad, sin fallbacks hexadecimales.
     */
    cardBorderColor() {
      if (this.isSanitaryQuarantine) {
        // La cuarentena sanitaria manda sobre cualquier otro estado (Art. II).
        return 'var(--color-urgency-critical)';
      }
      if (this.isBlockedNoAccess) {
        return 'var(--color-urgency-critical)';
      }
      if (this.hasActiveIncident) {
        if (this.isCriticalUrgencyActive) {
          return 'var(--color-urgency-critical)';
        }
        if (this.isPendingInfo) {
          return 'var(--color-warning-text)';
        }
        if (this.isUnderWarranty) {
          return 'var(--color-success-border)';
        }
        return 'var(--color-info-border)';
      }
      return 'var(--color-hairline)';
    },
    /**
     * Acento lateral izquierdo de 3 px sólo cuando la tarjeta pide atención.
     */
    accentClass() {
      switch (this.cardBorderColor) {
        case 'var(--color-urgency-critical)':
          return 'vg-machine-card--accent-critical';
        case 'var(--color-warning-text)':
          return 'vg-machine-card--accent-warning';
        case 'var(--color-info-border)':
          return 'vg-machine-card--accent-info';
        case 'var(--color-success-border)':
          return 'vg-machine-card--accent-success';
        default:
          return '';
      }
    },
    /**
     * Contador de la insignia de conversación. Lee EXCLUSIVAMENTE el recuento
     * segregado de comentarios públicos (`public_comments_count`) que la API
     * entrega al canal de sede (RF-01.1, RNF-01, Art. V.4).
     */
    publicCommentsCount() {
      const raw = this.activeIncident?.public_comments_count;
      const parsed = Number.parseInt(raw, 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    },
    /**
     * Etiqueta accesible de la insignia, con el recuento público ya resuelto.
     */
    conversationBadgeLabel() {
      return `Conversación (${this.publicCommentsCount})`;
    },
    amberTokens() {
      return AMBER_TECHNICAL_TOKENS;
    },
    /**
     * Máquina fuera de servicio por falta de acceso previo (RF-04.4, Art. V.1).
     *
     * No es una máquina operativa: figura en el portal precisamente para que la sede
     * vea por qué está parada y pueda confirmar el acceso al pedir un aviso nuevo
     * (RF-04.6), en lugar de desaparecer del parque como si estuviera sana.
     */
    isBlockedNoAccess() {
      return this.machine?.is_blocked_no_access === true;
    },

    /**
     * Atención oportunista in situ del expediente activo (Módulo 16, RF-06.4).
     *
     * La sede ve que su avería ya está siendo atendida por el servicio técnico en el
     * propio edificio, y el motivo por el que nació el aviso. Nunca ve el nombre del
     * técnico: la tarjeta lo rotula con el alias institucional del Art. V.4.
     */
    opportunisticLabel() {
      return opportunisticModeLabel(this.activeIncident) || '';
    },

    /** Submotivo del alta in situ (RF-04.1.2). */
    opportunisticOrigin() {
      return opportunisticOriginLabel(this.activeIncident);
    },

    /** Informante verbal de la sede, cuando consta (RF-04.1.2). */
    opportunisticInformant() {
      const name = this.activeIncident?.opportunistic_informant_name;

      return typeof name === 'string' && name.trim() !== '' ? name.trim() : '';
    },

    /**
     * Alias público del técnico (Art. V.4): `Servicio Técnico Oficial · Operador #[Código]`.
     * El servidor ya lo impone en la sanitización; la tarjeta lo reafirma con el mismo
     * helper para que ningún camino de render pueda dejar caer el nombre real.
     */
    officialTechnicianLabel() {
      return officialTechnicianAlias(this.activeIncident, this.machine?.active_incident?.assigned_technician_id);
    }
  },
  methods: {
    handleReportClick() {
      this.$emit('report', this.machine);
    },
    /**
     * Abre el hilo de conversación del expediente activo (RF-01.2). La vista que
     * contiene la tarjeta monta el modal con el canal 'SITE_MANAGER'.
     */
    handleOpenComments() {
      this.$emit('open-comments', this.machine);
    },
    handleReopenClick() {
      this.$emit('reopen', this.machine);
    },
    handlePreviousSheetClick() {
      this.$emit('previous-sheet', this.machine);
    },
    handleCardClick() {
      this.$emit('select', this.machine);
    }
  },
  template: `
    <div
      class="vg-card vg-machine-card"
      :class="accentClass"
      :data-machine-code="machine.code"
      :data-machine-id="machine.id"
      :data-has-incident="hasActiveIncident ? 'true' : 'false'"
      :style="{
        borderColor: cardBorderColor,
        padding: '16px'
      }"
    >
      <!-- Optional slot for the site SLA strip, inside the card border. -->
      <slot name="incident-sla"></slot>

      <!-- Zone 1: Identity -->
      <div class="vg-machine-card__identity">
        <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;">
          <div style="min-width: 0;">
            <div style="display: flex; align-items: center; gap: 6px;">
              <VgIcon :name="typeInfo.vgIcon" size="sm" />
              <h4
                class="vg-num"
                style="font-family: var(--font-display); font-size: 16px; font-weight: 700; color: var(--color-ink); margin: 0;"
              >
                {{ machine.code }}
              </h4>
            </div>
            <div style="font-family: var(--font-body); font-size: 13px; color: var(--color-ink-muted); margin-top: 2px;">
              {{ machine.model || 'Modelo estándar' }}
            </div>
          </div>

          <!-- Machine Type Badge (neutral or soft lavender, never alarm red) -->
          <span
            style="font-family: var(--font-body); font-size: 11px; font-weight: 600; padding: 2px 6px; border-radius: var(--radius-badge); white-space: nowrap;"
            :style="{
              backgroundColor: typeInfo.isPerishable ? 'var(--color-pastel-lavender-bg)' : 'var(--color-surface-1)',
              color: typeInfo.isPerishable ? 'var(--color-pastel-lavender-text)' : 'var(--color-ink-secondary)',
              border: typeInfo.isPerishable ? '1px solid var(--color-pastel-lavender-border)' : '1px solid var(--color-hairline)'
            }"
          >
            {{ typeInfo.label }}
          </span>
        </div>

        <!-- Location floor/wing -->
        <div style="display: flex; align-items: center; gap: 5px; font-family: var(--font-body); font-size: 12px; color: var(--color-slate); margin-top: 8px;">
          <VgIcon name="map-pin" size="sm" />
          <span style="font-weight: 500;">{{ machine.floor_wing || 'Ubicación no especificada' }}</span>
        </div>
      </div>

      <!-- Middle: Sanitary Quarantine Banner (RF-03.5.1, Constitución Art. II) -->
      <div
        v-if="isSanitaryQuarantine"
        class="vg-sanitary-quarantine-banner"
        data-testid="machine-card-sanitary-quarantine-banner"
        style="background-color: var(--color-error-bg); border: 2px solid var(--color-urgency-critical); border-radius: var(--radius-interactive); padding: 10px; margin-bottom: 14px;"
      >
        <div
          style="display: flex; align-items: center; gap: 6px; font-family: var(--font-display); font-weight: 700; color: var(--color-error-text); font-size: 13px; line-height: 1.3;"
        >
          <VgIcon name="thermometer" size="sm" />
          <span>{{ thermalRiskLabel }}</span>
        </div>
        <p style="font-family: var(--font-body); font-size: 12px; color: var(--color-slate); margin: 6px 0 0 0; line-height: 1.35;">
          La máquina está fuera de servicio hasta que se acredite el control higiénico-sanitario.
        </p>
      </div>

      <!-- Middle: Incident Status Banner -->
      <div
        class="vg-machine-status-stack"
        :class="{ 'vg-machine-secondary-compact': isSanitaryQuarantine && hasActiveIncident }"
        style="display: flex; flex-direction: column;"
      >
        <!-- Case 0: Machine with active incident in PENDING_INFO (RF-05.1, RNF-04) -->
        <div
          v-if="hasActiveIncident && isPendingInfo"
          class="vg-pending-info-banner"
          data-testid="machine-card-pending-info-banner"
          :style="{
            background: amberTokens.bg,
            border: '1px solid ' + amberTokens.border,
            padding: '10px',
            borderRadius: 'var(--radius-interactive)',
            marginBottom: '14px'
          }"
        >
          <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; margin-bottom: 6px;">
            <span
              class="vg-num"
              :style="{
                fontFamily: 'var(--font-body)',
                fontSize: '11px',
                fontWeight: '700',
                color: amberTokens.color
              }"
            >
              Ticket #{{ activeIncident.ticket_code }}
            </span>
            <IncidentBadge
              v-if="activeIncident.status"
              :value="activeIncident.status"
              type="status"
              size="sm"
            />
          </div>
          <div
            :style="{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontFamily: 'var(--font-display)',
              fontWeight: '700',
              color: amberTokens.color,
              fontSize: '13px',
              lineHeight: '1.3'
            }"
          >
            <VgIcon name="pause-circle" size="sm" />
            <span>Intervención en Pausa: El técnico necesita tu ayuda</span>
          </div>
          <div
            :style="{
              fontFamily: 'var(--font-body)',
              fontSize: '12px',
              color: amberTokens.color,
              margin: '4px 0'
            }"
          >
            <strong>Causa:</strong> {{ pendingInfoReasonLabel }}
          </div>
          <p
            v-if="pendingInfoReasonText"
            :style="{
              fontFamily: 'var(--font-body)',
              fontSize: '11px',
              color: amberTokens.color,
              margin: '0 0 8px 0',
              fontStyle: 'italic',
              lineHeight: '1.35'
            }"
          >
            "{{ pendingInfoReasonText }}"
          </p>
          <button
            type="button"
            class="vg-btn vg-btn-primary vg-pending-info-action-btn"
            data-testid="machine-card-pending-info-reply-btn"
            style="width: 100%;"
            @click="handleOpenComments"
          >
            <VgIcon name="message-square" size="sm" />
            Aportar información / Responder al técnico
          </button>
        </div>

        <!-- Case 1: Machine with active ongoing incident -->
        <div
          v-else-if="hasActiveIncident && !isUnderWarranty"
          :style="{
            backgroundColor: isCriticalUrgencyActive ? 'var(--color-error-bg)' : 'var(--color-info-bg)',
            border: '1px solid ' + (isCriticalUrgencyActive ? 'var(--color-error-border)' : 'var(--color-info-border)'),
            borderRadius: 'var(--radius-interactive)',
            padding: '10px',
            marginBottom: '14px'
          }"
        >
          <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; margin-bottom: 6px;">
            <span
              class="vg-num"
              style="font-family: var(--font-body); font-size: 11px; font-weight: 700; color: var(--color-ink);"
            >
              Ticket #{{ activeIncident.ticket_code }}
            </span>
            <div style="display: flex; flex-wrap: wrap; max-width: 100%; gap: 4px;">
              <IncidentBadge
                v-if="activeIncident.urgency"
                :value="activeIncident.urgency"
                type="urgency"
                size="sm"
              />
              <IncidentBadge
                v-if="activeIncident.status"
                :value="activeIncident.status"
                type="status"
                size="sm"
              />
            </div>
          </div>
          <p style="font-family: var(--font-body); font-size: 12px; color: var(--color-slate); margin: 0; line-height: 1.3;">
            Avería en curso. No es posible abrir un nuevo ticket para esta máquina.
          </p>

          <!-- Atención oportunista in situ (Módulo 16, RF-06.4 y Art. V.4). -->
          <div
            v-if="opportunisticLabel"
            class="vg-alert vg-alert-info"
            data-testid="machine-card-opportunistic-notice"
            style="margin-top: 8px; display: flex; flex-direction: column; gap: 2px;"
          >
            <span style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600;">
              <VgIcon name="building" size="sm" />
              <span>{{ opportunisticLabel }}</span>
            </span>
            <span style="font-size: 11px;">{{ officialTechnicianLabel }}</span>
            <span v-if="opportunisticOrigin" style="font-size: 11px;">Motivo: {{ opportunisticOrigin }}</span>
            <span v-if="opportunisticInformant" style="font-size: 11px;">Informante en sede: {{ opportunisticInformant }}</span>
          </div>
        </div>

        <!-- Case 2: Machine repaired recently within 48h warranty -->
        <div
          v-else-if="hasActiveIncident && isUnderWarranty"
          style="background-color: var(--color-success-bg); border: 1px solid var(--color-success-border); border-radius: var(--radius-interactive); padding: 10px; margin-bottom: 14px;"
        >
          <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; margin-bottom: 6px;">
            <span
              class="vg-num"
              style="font-family: var(--font-body); font-size: 11px; font-weight: 700; color: var(--color-success-text);"
            >
              Ticket #{{ activeIncident.ticket_code }}
            </span>
            <IncidentBadge
              :value="activeIncident.status"
              type="status"
              size="sm"
            />
          </div>
          <p style="font-family: var(--font-body); font-size: 12px; color: var(--color-success-text); margin: 0; line-height: 1.3;">
            Reparada recientemente (garantía de 48h activa). Si el fallo persiste, puedes reabrir el caso.
          </p>
        </div>

        <!-- Case 2.b: Machine out of service - no-access block after 72h cancellation
             (RF-04.4, RF-04.6, Art. V.1 y V.2) -->
        <div
          v-else-if="isBlockedNoAccess"
          style="background-color: var(--color-error-bg); border: 1px solid var(--color-urgency-critical); border-radius: var(--radius-interactive); padding: 10px; margin-bottom: 14px;"
          data-testid="machine-card-blocked-banner"
        >
          <div style="display: flex; align-items: center; gap: 6px; font-family: var(--font-body); font-size: 12px; font-weight: 700; color: var(--color-error-text); margin-bottom: 4px;">
            <VgIcon name="ban" size="sm" />
            <span>Fuera de servicio · Bloqueada por falta de acceso</span>
          </div>
          <p style="font-family: var(--font-body); font-size: 12px; color: var(--color-slate); margin: 0; line-height: 1.3;">
            El aviso anterior se canceló tras 72 horas hábiles sin poder acceder a la máquina.
            Al pedir asistencia deberá confirmar formalmente que queda accesible (Art. V.2).
          </p>
        </div>

        <!-- Case 3: Fully operational machine (suppressed under quarantine, Q5) -->
        <div
          v-else-if="!isSanitaryQuarantine"
          style="display: flex; align-items: center; gap: 6px; margin-bottom: 14px; padding: 6px 8px; background-color: var(--color-success-bg); border-radius: var(--radius-interactive);"
        >
          <span style="width: 8px; height: 8px; border-radius: 50%; background-color: var(--color-success-text); display: inline-block;" aria-hidden="true"></span>
          <span style="font-family: var(--font-body); font-size: 12px; font-weight: 600; color: var(--color-success-text);">
            Operativa · Sin averías reportadas
          </span>
        </div>
      </div>

      <!-- Zone 3: Actions -->
      <div>
        <button
          v-if="hasPreviousServiceSheet"
          type="button"
          class="vg-btn vg-btn-secondary vg-machine-previous-sheet"
          data-testid="btn-machine-previous-sheet"
          style="width: 100%; margin-bottom: 8px;"
          @click="handlePreviousSheetClick"
        >
          <VgIcon name="file-text" size="sm" />
          Albarán anterior
        </button>

        <!-- If operational -> Report button -->
        <button
          v-if="!hasActiveIncident"
          type="button"
          class="vg-btn vg-btn-primary"
          style="width: 100%;"
          @click="handleReportClick"
        >
          <VgIcon name="plus" size="sm" />
          Reportar avería
        </button>

        <!-- If ongoing incident -> Conversation badge with public comment count (RF-01.1) -->
        <button
          v-else-if="hasActiveIncident && !isUnderWarranty"
          type="button"
          class="vg-btn vg-btn-secondary vg-conversation-badge"
          data-testid="machine-card-comments-badge"
          :aria-label="conversationBadgeLabel"
          style="width: 100%;"
          @click="handleOpenComments"
        >
          <VgIcon name="message-square" size="sm" />
          Conversación
          <span
            class="vg-conversation-badge__count vg-num"
            data-testid="machine-card-comments-count"
            style="display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 18px; padding: 0 5px; border-radius: var(--radius-badge); background-color: var(--color-primary); color: var(--color-surface-card); font-family: var(--font-body); font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums;"
          >
            {{ publicCommentsCount }}
          </span>
        </button>

        <!-- If resolved within warranty -> Reopen button + Conversation badge -->
        <div
          v-else-if="hasActiveIncident && isUnderWarranty"
          style="display: flex; flex-direction: column; gap: 8px;"
        >
          <button
            type="button"
            class="vg-btn vg-btn-danger-soft"
            style="width: 100%;"
            @click="handleReopenClick"
          >
            <VgIcon name="rotate-ccw" size="sm" />
            Reabrir incidencia
          </button>
          <button
            type="button"
            class="vg-btn vg-btn-secondary vg-conversation-badge"
            data-testid="machine-card-comments-badge"
            :aria-label="conversationBadgeLabel"
            style="width: 100%;"
            @click="handleOpenComments"
          >
            <VgIcon name="message-square" size="sm" />
            Conversación
            <span
              class="vg-conversation-badge__count vg-num"
              data-testid="machine-card-comments-count"
              style="display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 18px; padding: 0 5px; border-radius: var(--radius-badge); background-color: var(--color-primary); color: var(--color-surface-card); font-family: var(--font-body); font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums;"
            >
              {{ publicCommentsCount }}
            </span>
          </button>
        </div>
      </div>
    </div>
  `
};

export default MachineCard;
