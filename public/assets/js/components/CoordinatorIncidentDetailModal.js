/**
 * VendGuard - CoordinatorIncidentDetailModal (CoordinatorIncidentDetailModal.js)
 * 
 * Ficha Integral de Detalle Operativo del modal de triaje (Módulo 09, RF-01 a RF-06).
 * 
 * Estructura maquetada y bloques renderizados:
 * 1. Cabecera fija: código de ticket, insignias de estado y urgencia, distintivo de
 *    reapertura, actualización manual y cierre (RF-02.1, RF-02.2).
 * 2. Cuerpo con desplazamiento vertical independiente (RNF-03):
 *    - Aviso destacado de reapertura en garantía con la fecha y el motivo de la sede (RF-02.2).
 *    - Tarjeta de ubicación y máquina con distintivo sanitario de perecederos (RF-02.3, Art. II).
 *    - Descripción original, canal de reporte y evidencia gráfica ampliable (RF-02.4).
 *    - Cronograma de hitos y monitor de SLA, con cuenta atrás activa o balance histórico
 *      formal cerrado (RF-03.2, RF-03.3).
 *    - Intervención técnica: pausa con piezas de catálogo y fuera de catálogo justificadas,
 *      resolución con diagnóstico, acción y costes unitarios congelados, descarte
 *      justificado y expediente de reintegro con datos enmascarados (RF-04, RF-06, RNF-05).
 *    - Bitácora cronológica de comentarios públicos y notas internas de taller, con
 *      formulario en línea de publicación integrado (RF-05).
 * 3. Pie de acciones fijo con el cierre del modal (RNF-03).
 * 
 * Los paneles operativos en línea (asignación, reasignación con motivo justificado y
 * descarte justificado) se integran en el propio cuerpo del modal, sin sub-modales
 * superpuestos (T-IDM-12, T-IDM-21, RNF-06).
 * 
 * El cierre del modal pasa por el guardián de formulario sucio (T-IDM-13, RF-08): si hay
 * borradores sin enviar pregunta antes de descartarlos. Los borradores se retienen ante
 * errores de red para permitir el reintento inmediato (RF-08.4).
 * 
 * Estado y permisos: este modal NO duplica listas de estado. Consume el objeto
 * `permissions` que calcula el backend (API-First, autoridad única del servidor); el
 * espejo frontend de las reglas del ciclo de vida vive en
 * utils/IncidentStatusPermissions.js y sirve a las superficies de bandeja que solo
 * disponen del listado de filas.
 *
 * Pausa contractual de la espera de sede (Módulo 11, RF-03.2, RF-04.2, RF-04.3, RF-06.2):
 * el bloque de pausa publica la insignia `SLA Pausado`, el reloj contractual congelado
 * con su fecha recalculada en horario comercial de la sede, el aviso urgente de la espera
 * prolongada de 72 horas hábiles y las dos acciones supervisadas del coordinador
 * (reanudar la intervención y cancelar formalmente por inactividad). Las reglas son del
 * servidor: aquí sólo se pintan los flags de `technical_intervention.pause`.
 *
 * Dogma Vanilla: Vue 3 Options API vía ES Modules (cero dependencias externas).
 * Dualismo Lingüístico: código en inglés, interfaz y mensajes en español.
 */

import { api } from '../api.js';
import { VgIcon } from './VgIcon.js';
import { IncidentBadge } from './IncidentBadge.js';
import { AssignSuggestionPanel } from './AssignSuggestionPanel.js';
import { ServiceSheetModal } from './ServiceSheetModal.js';
import { TroubleshootingGuideAccordion } from './TroubleshootingGuideAccordion.js';
import { AMBER_TECHNICAL_TOKENS } from '../utils/IncidentStatusPermissions.js';
import {
  opportunisticModeLabel,
  opportunisticOriginLabel
} from '../utils/OpportunisticContext.js';

/**
 * Etiqueta común de una clasificación congelada (EARS 04.1).
 * Vive fuera del componente para que los computed puedan usarla sin depender
 * del binding de métodos de Vue (y las pruebas la ejerzan igual que la vista).
 *
 * @param {Object|null} cause
 * @param {Object|null} solution
 * @returns {string}
 */
function formatTaxonomyLabel(cause, solution) {
  if (!cause || !solution || !cause.name || !solution.name) {
    return '';
  }

  const causeLabel = `${cause.code ? `[${cause.code}] ` : ''}${cause.name}`.trim();
  const solutionLabel = `${solution.code ? `[${solution.code}] ` : ''}${solution.name}`.trim();

  return `${causeLabel}${cause.category_label ? ` (${cause.category_label})` : ''} → ${solutionLabel}`;
}

export const CoordinatorIncidentDetailModal = {
  name: 'CoordinatorIncidentDetailModal',
  components: {
    VgIcon,
    IncidentBadge,
    AssignSuggestionPanel,
    ServiceSheetModal,
    TroubleshootingGuideAccordion
  },
  props: {
    /**
     * Visibilidad del modal, controlada por la bandeja de triaje del coordinador.
     */
    isOpen: {
      type: Boolean,
      default: false
    },
    /**
     * Identificador del ticket a inspeccionar: ID primario o código de ticket.
     */
    incidentId: {
      type: [Number, String],
      default: null
    },
    /**
     * Indica que el hilo de conversación completo (Módulo 10) está abierto por encima
     * de esta ficha: el atajo Escape debe cerrar solo el hilo y no la ficha de debajo.
     */
    commentThreadOpen: {
      type: Boolean,
      default: false
    }
  },
  emits: ['close', 'incident-updated', 'open-comments'],
  data() {
    return {
      /** Disparador que abrió la ficha; recupera el foco al cerrar (H-50-QA-03). */
      previousFocus: null,
      detail: null,
      isLoading: false,
      errorMessage: '',
      /** Visor de evidencia gráfica integrado en el propio modal (RF-02.4, RNF-06). */
      photoZoomOpen: false,
      /** Albarán de servicio de la intervención (Módulo 19, RF-05.4). */
      showServiceSheetModal: false,
      /** Marca la evidencia rota o inaccesible para mostrar el recuadro de sustitución. */
      photoFailed: false,
      /** Borrador del formulario en línea de la bitácora (RF-05.3). */
      newCommentText: '',
      /** Selector de visibilidad: comentario público o nota interna de taller (RF-05.2). */
      isCommentInternal: false,
      isSubmittingComment: false,
      commentErrorMessage: '',
      /** Paneles operativos integrados en el cuerpo del modal (RNF-06). */
      isAssignPanelOpen: false,
      isCancelPanelOpen: false,
      /** Técnicos activos cargados bajo demanda desde el listado real de usuarios. */
      technicians: [],
      techniciansLoaded: false,
      isLoadingTechnicians: false,
      techniciansErrorMessage: '',
      selectedTechnicianId: null,
      isSubmittingAssign: false,
      assignErrorMessage: '',
      /** Asignación asistida en línea (RF-04.1): sugerido + ranking del expediente abierto. */
      assignmentSuggestions: null,
      isLoadingSuggestions: false,
      suggestionsError: '',
      detailTechnicianChosenByUser: false,
      /** Art. V.1: justificación del descarte sanitario dentro del panel en línea (RF-05.2). */
      assignOverrideJustification: '',
      /** Borrador del motivo de reasignación, obligatorio con ≥ 10 caracteres reales (RF-07.3). */
      reassignReason: '',
      /** Borrador del motivo de descarte y su envío lógico (Art. III.2, RF-07.4). */
      cancelReason: '',
      isSubmittingCancel: false,
      cancelErrorMessage: '',
      /**
       * Cancelación formal por inactividad de sede (Módulo 11, RF-04.3, Art. V.1): cierra
       * el expediente, bloquea la máquina por falta de acceso y desvincula el reintegro,
       * así que el motivo justificado es obligatorio en el propio panel.
       */
      isInactivityPanelOpen: false,
      inactivityReason: '',
      isSubmittingInactivity: false,
      inactivityErrorMessage: '',
      /** Reanudación de la pausa contractual desde la ficha (RF-06.2). */
      isSubmittingResume: false,
      pauseActionErrorMessage: '',
      /**
       * Resolución administrativa manual desde Coordinación (Módulo 25, QA 3).
       * La clasificación es obligatoria y se elige con el mismo patrón que en la
       * ruta: causas de la categoría del aviso más `OTHER`, conmutador de catálogo
       * completo y solución predeterminada preseleccionada en un toque.
       */
      isResolvePanelOpen: false,
      resolveDiagnosis: '',
      resolveAction: '',
      rootCauseCatalog: [],
      rootCauseCatalogError: '',
      isLoadingRootCauseCatalog: false,
      showAllRootCauseCategories: false,
      selectedRootCauseId: null,
      selectedStandardSolutionId: null,
      isSubmittingResolve: false,
      resolveErrorMessage: '',
      /**
       * Catálogo de guías rápidas del modelo (Módulo 28, RF-01.1, D3): se carga
       * con la ficha y alimenta el acordeón sin precios de la sección 3-bis.
       */
      troubleshootingGuides: [],
      troubleshootingGuidesWarning: false,
      isLoadingTroubleshootingGuides: false,
      troubleshootingGuidesError: ''
    };
  },
  computed: {
    /**
     * Código visible en la cabecera; mientras la ficha carga muestra el identificador recibido.
     */
    headerTicketCode() {
      if (this.incident?.ticket_code) {
        return `#${this.incident.ticket_code}`;
      }
      if (this.incidentId !== null && this.incidentId !== '') {
        return `#${this.incidentId}`;
      }
      return '#—';
    },

    /** Bloque de cabecera del ticket (RF-02). */
    incident() {
      return this.detail?.incident || null;
    },

    /**
     * El albarán solo tiene sentido cuando el expediente llegó a resolverse: una avería
     * abierta no tiene ni hoja vigente ni papel que reimprimir (RF-04.5, RD-11). La
     * reapertura cuenta porque conserva la hoja de la visita anterior como histórica.
     */
    canViewServiceSheet() {
      const status = this.incident?.status;
      return status === 'RESOLVED' || status === 'CLOSED' || status === 'REOPENED';
    },

    /**
     * Etiqueta de la modalidad oportunista del expediente (Módulo 16, RF-06.4), o vacío
     * cuando nació por el canal ordinario. Coordinación distingue «Nueva» de «Asumida».
     */
    opportunisticLabel() {
      return opportunisticModeLabel(this.incident);
    },

    /** Submotivo del alta in situ (RF-04.1.2), p. ej. aviso verbal en sede. */
    opportunisticOrigin() {
      return opportunisticOriginLabel(this.incident);
    },

    /** Informante verbal de la sede, cuando el técnico lo anotó (RF-04.1.2). */
    opportunisticInformant() {
      const name = this.incident?.opportunistic_informant_name;

      return typeof name === 'string' && name.trim() !== '' ? name.trim() : '';
    },

    /** Sede cliente donde vive la máquina (RF-02). */
    location() {
      return this.detail?.location || null;
    },

    /** Metadatos de la máquina, con el indicador sanitario (RF-02, Art. II). */
    machine() {
      return this.detail?.machine || null;
    },

    /** Hitos del ciclo de vida con sus tiempos derivados (RF-03). */
    timeline() {
      return this.detail?.timeline || null;
    },

    /** Evaluación de SLA de frío, activa o histórica (RF-03, Art. II). */
    sla() {
      return this.detail?.sla || null;
    },

    /** Cadena de custodia del expediente (Módulo 26, RF-04, D3). */
    custodyChain() {
      return this.detail?.custody_chain || null;
    },

    /** Asignación técnica vigente y motivo de reasignación (RF-04.1, Art. V.3). */
    technician() {
      return this.detail?.technician || null;
    },

    /** Bloque completo de intervención técnica (RF-04). */
    technicalIntervention() {
      return this.detail?.technical_intervention || null;
    },

    /** Pausa estructurada: repuestos (RF-04.2) o espera de sede con SLA congelado (RF-03.2). */
    pause() {
      return this.technicalIntervention?.pause || null;
    },

    /** Tokens ámbar técnicos compartidos con la tarjeta de sede y la ruta del técnico. */
    pausedTokens() {
      return AMBER_TECHNICAL_TOKENS;
    },

    /** La pausa viva es una espera de sede: el reloj contractual está congelado (RF-03.2). */
    isSlaPaused() {
      return Boolean(this.pause?.is_sla_paused);
    },

    /** Espera prolongada de cliente: más de 72 horas hábiles sin respuesta de sede (RF-04.2). */
    isProlongedInactivity() {
      return Boolean(this.pause?.is_prolonged_inactivity);
    },

    /** Acción supervisada de reanudación habilitada por el servidor con la pausa viva (RF-06.2). */
    canResumePause() {
      return Boolean(this.pause?.can_resume_pause);
    },

    /**
     * Acción supervisada de cancelación por inactividad. El servidor sólo la habilita
     * cuando la espera ha SUPERADO el umbral de 72 h hábiles (RF-04.3): es la misma regla
     * que admite la escritura en el endpoint, de modo que la ficha nunca ofrece un cierre
     * que el servidor vaya a rechazar.
     */
    canCancelInactivity() {
      return Boolean(this.pause?.can_cancel_inactivity);
    },

    /**
     * Pausa de sede viva que todavía NO ha superado el umbral: la cancelación formal no se
     * ofrece y la ficha explica la frontera en lugar de esconder la acción sin motivo.
     */
    inactivityThresholdPending() {
      return this.isSlaPaused && !this.isProlongedInactivity;
    },

    /** Minutos del intervalo de pausa vivo, con su lectura humana (`X h Y min`). */
    pausedMinutesLabel() {
      const minutes = Number(this.pause?.paused_minutes);
      return Number.isFinite(minutes) ? this.formatMinutes(minutes) : '—';
    },

    /** Minutos ya descontados del cómputo contractual por pausas cerradas (RF-03.1). */
    accumulatedPauseMinutesLabel() {
      const minutes = Number(this.pause?.accumulated_pause_minutes);
      return Number.isFinite(minutes) ? this.formatMinutes(minutes) : '0 min';
    },

    /** Fecha contractual vigente cuando empezó la pausa: el objetivo que no corre (RF-03.2). */
    frozenSlaTargetLabel() {
      return this.formatDateTime(this.pause?.sla_target_frozen_at);
    },

    /** Fecha contractual recalculada tras descontar la pausa en horario comercial (RF-03.3). */
    recalculatedSlaTargetLabel() {
      return this.formatDateTime(this.pause?.sla_target_recalculated_at);
    },

    /** Umbral publicado por el servidor para la espera prolongada (72 horas hábiles). */
    inactivityThresholdHours() {
      const hours = Number(this.pause?.inactivity_threshold_business_hours);
      return Number.isFinite(hours) && hours > 0 ? hours : 72;
    },

    /** Existe un motivo de cancelación por inactividad en redacción (RF-08.1). */
    hasUnsavedInactivityReason() {
      return Boolean(this.isInactivityPanelOpen) && String(this.inactivityReason || '').trim().length > 0;
    },

    /** Caracteres reales (puntos de código Unicode) del motivo de cancelación por inactividad. */
    inactivityReasonLength() {
      return Array.from(String(this.inactivityReason || '').trim()).length;
    },

    /** La cancelación formal exige un motivo justificado de al menos 20 caracteres (Art. V.1). */
    isInactivityReasonValid() {
      return this.inactivityReasonLength >= 20;
    },

    /** Resolución documentada con costes congelados (RF-04.3). */
    resolution() {
      return this.technicalIntervention?.resolution || null;
    },

    /**
     * Insignia congelada de la clasificación (`RF-04`, `EARS 04.1`).
     *
     * Se lee del bloque que publica el DTO con los cinco snapshots del cierre:
     * un renombrado posterior del catálogo no reescribe la ficha histórica.
     */
    resolutionTaxonomyLabel() {
      const classification = this.resolution?.root_cause_classification
        || (this.resolution?.root_cause && this.resolution?.standard_solution
          ? {
              root_cause: this.resolution.root_cause,
              standard_solution: this.resolution.standard_solution
            }
          : null);
      if (!classification) {
        return '';
      }

      return formatTaxonomyLabel(classification.root_cause, classification.standard_solution);
    },

    /**
     * Etiqueta común de una clasificación congelada (`EARS 04.1`).
     * @param {Object|null} cause
     * @param {Object|null} solution
     * @returns {string}
     */
    taxonomyLabel(cause, solution) {
      return formatTaxonomyLabel(cause, solution);
    },

    /**
     * Cierres anteriores preservados en la auditoría (`C1`, `EARS 04.1`).
     * @returns {Array<Object>}
     */
    previousClassifications() {
      const list = this.timeline?.previous_classifications;
      return Array.isArray(list) ? list : [];
    },

    /** Resumen textual de la clasificación para la línea temporal (`RF-04`). */
    resolutionTimelineDetail() {
      return this.resolutionTaxonomyLabel || null;
    },

    /** El coordinador puede resolver mientras el expediente siga en curso y con técnico. */
    canResolveManually() {
      return this.incident?.status === 'IN_PROGRESS'
        && Boolean(this.technician?.assigned)
        && !this.resolution?.is_resolved;
    },

    /** Caracteres reales del diagnóstico administrativo (Art. V.1). */
    resolveDiagnosisLength() {
      return Array.from(String(this.resolveDiagnosis || '').trim()).length;
    },

    /** Caracteres reales de la acción administrativa (Art. V.1). */
    resolveActionLength() {
      return Array.from(String(this.resolveAction || '').trim()).length;
    },

    /** Causas visibles: las de la categoría del aviso más `OTHER`, o todas (`D3`). */
    resolveVisibleRootCauses() {
      const normalize = (value) => String(value ?? '').trim().toUpperCase();
      const causes = (Array.isArray(this.rootCauseCatalog) ? this.rootCauseCatalog : [])
        .filter((cause) => cause && cause.is_active !== false);
      const preferredCategory = normalize(this.incident?.category);
      const selectedId = Number(this.selectedRootCauseId ?? 0);
      const selectedCause = causes.find((cause) => Number(cause?.id) === selectedId) ?? null;
      const visible = this.showAllRootCauseCategories || preferredCategory === ''
        ? [...causes]
        : causes.filter((cause) => {
            const category = normalize(cause?.category);
            return category === preferredCategory || category === 'OTHER';
          });

      if (selectedCause !== null && !visible.some((cause) => Number(cause?.id) === selectedId)) {
        visible.push(selectedCause);
      }

      return visible.sort((left, right) => {
        const rank = (cause) => {
          const category = normalize(cause?.category);
          if (category === preferredCategory) return 0;
          if (category === 'OTHER') return 1;
          return 2;
        };
        const rankDiff = rank(left) - rank(right);
        if (rankDiff !== 0) return rankDiff;

        return String(left?.code ?? '').localeCompare(String(right?.code ?? ''));
      });
    },

    /** Causa elegida en la resolución administrativa. */
    resolveSelectedRootCause() {
      const selectedId = Number(this.selectedRootCauseId ?? 0);

      return (Array.isArray(this.rootCauseCatalog) ? this.rootCauseCatalog : [])
        .find((cause) => Number(cause?.id) === selectedId) ?? null;
    },

    /** Soluciones activas de la causa elegida, con la predeterminada primero. */
    resolveAvailableSolutions() {
      const solutions = Array.isArray(this.resolveSelectedRootCause?.solutions)
        ? this.resolveSelectedRootCause.solutions.filter((solution) => solution && solution.is_active !== false)
        : [];

      return solutions.sort((left, right) => {
        const defaultDiff = Number(right?.is_default === true) - Number(left?.is_default === true);
        if (defaultDiff !== 0) return defaultDiff;

        return String(left?.code ?? '').localeCompare(String(right?.code ?? ''));
      });
    },

    /** Solución elegida en la resolución administrativa. */
    resolveSelectedSolution() {
      const selectedId = Number(this.selectedStandardSolutionId ?? 0);

      return this.resolveAvailableSolutions
        .find((solution) => Number(solution?.id) === selectedId) ?? null;
    },

    /** Hay una pareja válida y activa de causa y solución. */
    isResolveTaxonomyValid() {
      return Boolean(this.resolveSelectedRootCause && this.resolveSelectedSolution);
    },

    /** Resumen de la pareja elegida, sin escribir nada en los textos libres. */
    resolveTaxonomyPreview() {
      if (!this.resolveSelectedRootCause || !this.resolveSelectedSolution) {
        return '';
      }

      return `${this.formatRootCauseOption(this.resolveSelectedRootCause)} → ${this.formatStandardSolutionOption(this.resolveSelectedSolution)}`;
    },

    /** El botón de cierre manual exige los 20 caracteres y la clasificación. */
    isResolveFormValid() {
      return this.resolveDiagnosisLength >= 20
        && this.resolveActionLength >= 20
        && this.isResolveTaxonomyValid;
    },

    /** Hay un borrador de resolución administrativa sin enviar. */
    hasUnsavedResolveDraft() {
      return Boolean(this.isResolvePanelOpen)
        && (String(this.resolveDiagnosis || '').trim() !== ''
          || String(this.resolveAction || '').trim() !== ''
          || this.selectedRootCauseId !== null);
    },

    /** Descarte justificado del aviso (RF-04.4, Art. III.2). */
    cancellation() {
      return this.technicalIntervention?.cancellation || null;
    },

    /** Expediente de reintegro vinculado, con datos ya enmascarados en servidor (RF-06). */
    refund() {
      return this.detail?.refund || null;
    },

    /** La sección de reintegro solo existe cuando hay solicitud asociada (RF-06.2). */
    hasRefund() {
      return Boolean(this.refund?.has_refund);
    },

    /** Distingue la resolución con material sustituido del cierre sin coste (caso límite 4). */
    hasReplacedParts() {
      return Array.isArray(this.resolution?.replaced_parts) && this.resolution.replaced_parts.length > 0;
    },

    /** Traducción del dictamen de inspección del monedero (RF-06.1). */
    refundFindingLabel() {
      const findings = {
        FOUND_PHYSICAL: 'Efectivo encontrado físicamente',
        CONFIRMED_NO_CASH: 'Confirmado sin efectivo',
        UNVERIFIED_NO_CASH: 'Sin efectivo y sin verificar'
      };
      const value = this.refund?.technician_finding || '';
      return findings[value] || value || 'No registrado';
    },

    /** Traducción de la custodia física del efectivo recuperado (RF-06.1). */
    refundCustodyLabel() {
      const actions = {
        LEFT_AT_RECEPTION: 'Depositado en conserjería',
        HELD_FOR_CENTRAL: 'Custodiado para caja central'
      };
      const value = this.refund?.cash_custody_action || '';
      return actions[value] || value;
    },

    /** Bitácora cronológica de comentarios y notas de taller (RF-05.1). */
    comments() {
      return Array.isArray(this.detail?.comments) ? this.detail.comments : [];
    },

    /** El formulario en línea solo aparece si la máquina de estados lo permite (RF-07.2). */
    canAddComment() {
      return Boolean(this.detail?.permissions?.can_add_comment);
    },

    /** Acción directa de asignación habilitada por la máquina de estados (RF-07.1). */
    canAssign() {
      return Boolean(this.detail?.permissions?.can_assign);
    },

    /** El aviso ya tiene un técnico responsable vigente: el panel cambia de profesional (RF-07.3). */
    isReassign() {
      return Boolean(this.technician?.assigned);
    },

    /** Acción directa de reasignación habilitada por la máquina de estados (RF-07.1, RF-07.3). */
    canReassign() {
      return Boolean(this.detail?.permissions?.can_reassign);
    },

    /**
     * Técnicos ofrecidos en el selector. Al reasignar se excluye al responsable actual:
     * la incidencia conserva un único técnico activo simultáneo (Art. V.3).
     */
    reassignableTechnicians() {
      if (!this.isReassign) {
        return this.technicians;
      }
      const currentId = this.technician?.technician_id;
      return this.technicians.filter((technician) => technician.id !== currentId);
    },

    /**
     * Motivo normalizado tal y como lo medirá el servidor: extremos recortados y
     * secuencias internas de espacios colapsadas a uno solo (R1, QA 1).
     */
    reassignReasonNormalized() {
      return String(this.reassignReason || '').trim().replace(/\s+/g, ' ');
    },

    /** Longitud efectiva del motivo tras normalizar espacios. */
    reassignReasonLength() {
      return Array.from(this.reassignReasonNormalized).length;
    },

    /** El motivo debe contener al menos una letra o un dígito, no sólo símbolos. */
    reassignReasonHasAlphanumeric() {
      return /[a-zA-Z0-9áéíóúÁÉÍÓÚñÑüÜ]/.test(this.reassignReasonNormalized);
    },

    /** Indicador reactivo del mínimo legal, visible sólo al reasignar (R1). */
    reassignReasonCounterLabel() {
      return `${this.reassignReasonLength} / 10 mín.`;
    },

    /** Primer puesto del ranking del expediente abierto (RF-04.3). */
    detailSuggestedTechnicianId() {
      const first = this.assignmentSuggestions?.ranked_technicians?.[0];
      return first ? Number(first.technician_id) : null;
    },

    /** Escalado sanitario activo en este expediente (Art. II, RF-05.1). */
    detailIsColdChainSuggestion() {
      return Boolean(this.assignmentSuggestions?.incident?.is_cold_chain_risk)
        && Boolean(this.assignmentSuggestions?.recommendation?.is_cold_chain_escalation);
    },

    /**
     * Descartar la recomendación sanitaria exige 20 caracteres reales; la reasignación
     * no pinta sugerencia alguna, así que el bloque sólo aplica al despacho inicial.
     */
    detailRequiresOverrideJustification() {
      return this.detailIsColdChainSuggestion
        && !this.isReassign
        && this.detailSuggestedTechnicianId !== null
        && Number(this.selectedTechnicianId) !== this.detailSuggestedTechnicianId;
    },

    /** Caracteres reales (puntos de código Unicode) de la justificación del descarte. */
    detailOverrideJustificationLength() {
      return Array.from(String(this.assignOverrideJustification || '').trim()).length;
    },

    detailOverrideJustificationValid() {
      return !this.detailRequiresOverrideJustification || this.detailOverrideJustificationLength >= 20;
    },

    /**
     * La reasignación exige diez caracteres efectivos y al menos una letra o un
     * dígito: diez guiones o diez espacios no explican un cambio de custodio
     * (RF-07.3, R1, QA 1).
     */
    isReassignReasonValid() {
      return !this.isReassign
        || (this.reassignReasonLength >= 10 && this.reassignReasonHasAlphanumeric);
    },

    /** Existe un comentario en redacción sin enviar (RF-08.1, plan §3.3). */
    hasUnsavedComment() {
      return String(this.newCommentText || '').trim().length > 0;
    },

    /** Existe un motivo de descarte en redacción dentro de su panel abierto (RF-08.1). */
    hasUnsavedCancelReason() {
      return Boolean(this.isCancelPanelOpen) && String(this.cancelReason || '').trim().length > 0;
    },

    /** Existe un motivo de reasignación en redacción dentro de su panel abierto (RF-08.1). */
    hasUnsavedAssignReason() {
      return Boolean(this.isAssignPanelOpen) && this.isReassign
        && String(this.reassignReason || '').trim().length > 0;
    },

    /** Hay algún borrador en edición activa: el cierre exige confirmación explícita (RF-08.2). */
    isFormDirty() {
      return this.hasUnsavedComment
        || this.hasUnsavedCancelReason
        || this.hasUnsavedAssignReason
        || this.hasUnsavedInactivityReason
        || this.hasUnsavedResolveDraft;
    },

    /** Acción directa de descarte habilitada mientras el ticket siga activo (RF-07.1). */
    canCancel() {
      return Boolean(this.detail?.permissions?.can_cancel);
    },

    /**
     * Identificador numérico para las acciones operativas: los endpoints de asignación y
     * descarte exigen el ID primario, así que se prefiere el del expediente cargado.
     */
    actionableIncidentId() {
      const raw = this.incidentId;
      if (raw !== null && raw !== undefined && raw !== '' && /^\d+$/.test(String(raw))) {
        return Number(raw);
      }
      return this.detail?.incident?.id || raw;
    },

    /** Contador de caracteres reales (puntos de código Unicode) del motivo de descarte. */
    cancelReasonLength() {
      return Array.from(String(this.cancelReason || '').trim()).length;
    },

    /** El descarte exige un motivo justificado de al menos 20 caracteres reales (Art. V.1). */
    isCancelReasonValid() {
      return this.cancelReasonLength >= 20;
    },

    /** Bitácora lista para pintar: autor traducido y fecha formateada. */
    commentsView() {
      const authors = {
        REPORTER: 'Responsable de Sede',
        TECHNICIAN: 'Técnico de Campo',
        COORDINATOR: 'Coordinación',
        SYSTEM: 'Sistema'
      };
      return this.comments.map((comment) => ({
        ...comment,
        author_label: authors[comment.author_type] || comment.author_type || 'Autor desconocido',
        created_at_label: this.formatDateTime(comment.created_at)
      }));
    },

    /**
     * Recuento TOTAL de mensajes del expediente para el disparador del hilo completo
     * (RF-01.1): el coordinador ve públicos y notas internas, así que la bitácora
     * cargada por el detalle enriquecido es el total real del expediente (RF-02.3).
     */
    commentThreadCount() {
      return this.commentsView.length;
    },

    /** Incidencia reabierta por la sede dentro de la ventana de garantía (RF-02.2). */
    hasReopening() {
      return Boolean(this.incident?.is_reopened);
    },

    /** Traducción del canal de reporte registrado por el sistema. */
    reportChannelLabel() {
      const channel = this.incident?.report_channel || '';
      if (channel === 'QR_CODE') {
        return 'Lectura QR Ciudadana';
      }
      if (channel === 'LOCATION_PORTAL') {
        return 'Portal de Sede';
      }
      return channel || 'No especificado';
    },

    /**
     * Línea temporal ordenada del expediente (RF-03.1). Los hitos aún no alcanzados se
     * muestran como pendientes; la pausa y la reapertura solo aparecen si realmente
     * ocurrieron.
     */
    timelineMilestones() {
      const timeline = this.timeline;
      if (!timeline) {
        return [];
      }

      const previousMilestones = this.previousClassifications.map((episode, index) => ({
        key: `previous-resolution-${index}`,
        label: 'Clasificación anterior preservada',
        at: episode.preserved_at || null,
        done: true,
        detail: formatTaxonomyLabel(episode.root_cause, episode.standard_solution)
      }));

      const milestones = [
        { key: 'created', label: 'Aviso registrado', at: timeline.created_at || null, done: Boolean(timeline.created_at) },
        { key: 'assigned', label: 'Asignación técnica', at: timeline.assigned_at || null, done: Boolean(timeline.assigned_at) },
        { key: 'started', label: 'Intervención iniciada in situ', at: timeline.started_at || null, done: Boolean(timeline.started_at) },
        { key: 'paused', label: 'Pausa por repuestos', at: timeline.paused_at || null, done: Boolean(timeline.paused_at) },
        ...previousMilestones,
        { key: 'resolved', label: 'Resolución técnica documentada', at: timeline.resolved_at || null, done: Boolean(timeline.resolved_at), detail: this.resolutionTimelineDetail }
      ].filter((milestone) => milestone.key !== 'paused' || milestone.done);

      if (this.hasReopening) {
        milestones.push({
          key: 'reopened',
          label: 'Reapertura en garantía',
          at: this.incident.reopened_at || null,
          detail: this.incident.reopened_reason ? `Motivo: ${this.incident.reopened_reason}` : null,
          done: true
        });
      }

      milestones.push({
        key: 'closed',
        label: 'Cierre definitivo formal',
        at: timeline.closed_at || null,
        done: Boolean(timeline.closed_at)
      });

      return milestones;
    },

    /** Tiempos derivados del expediente que se muestran bajo la línea temporal (RF-03.1). */
    timelineMetrics() {
      const timeline = this.timeline;
      if (!timeline) {
        return [];
      }

      const metrics = [];
      if (timeline.time_to_assign_minutes !== null && timeline.time_to_assign_minutes !== undefined) {
        metrics.push({ key: 'assign', label: 'Hasta asignación', value: this.formatMinutes(timeline.time_to_assign_minutes) });
      }
      if (timeline.time_to_first_response_minutes !== null && timeline.time_to_first_response_minutes !== undefined) {
        metrics.push({ key: 'response', label: 'Primera respuesta', value: this.formatMinutes(timeline.time_to_first_response_minutes) });
      }
      if (timeline.total_elapsed_minutes !== null && timeline.total_elapsed_minutes !== undefined) {
        metrics.push({ key: 'total', label: 'Tiempo total', value: this.formatMinutes(timeline.total_elapsed_minutes) });
      }
      return metrics;
    },

    /** Solo las máquinas perecederas soportan el objetivo de cadena de frío (Art. II). */
    hasSla() {
      return Boolean(this.sla?.has_sla_limit);
    },

    /**
     * Objetivo nominal del contrato sellado en el aviso (Módulo 30, RF-02.1).
     * Se lee del snapshot, nunca de la sede vigente: el ticket conserva su contrato.
     */
    slaContractTargetLabel() {
      const minutes = Number(this.incident?.sla_target_minutes);
      if (Number.isFinite(minutes) && minutes > 0) {
        return minutes % 60 === 0 ? `${minutes / 60} h` : this.formatMinutes(minutes);
      }
      const hours = Number(this.incident?.sla_target_hours);
      return Number.isFinite(hours) && hours > 0 ? `${hours} h` : '—';
    },

    /** Presentación del monitor de SLA: ámbar/rojo si está incumplido, verde si cumplido. */
    slaMonitorStyle() {
      const breached = Boolean(this.sla?.is_breached);
      return {
        backgroundColor: breached ? 'var(--color-error-bg)' : 'var(--color-success-bg)',
        border: breached ? '1px solid var(--color-error)' : '1px solid var(--color-success)',
        borderRadius: 'var(--radius-card, 8px)',
        padding: '14px 16px'
      };
    }
  },
  watch: {
    isOpen: {
      immediate: true,
      handler(isOpen) {
        this.handleOpenState(isOpen);
      }
    },
    incidentId() {
      if (this.isOpen) {
        this.fetchDetail();
      }
    }
  },
  beforeUnmount() {
    this.releaseScrollLock();
    this.restoreFocus();
  },
  methods: {
    /**
     * Sincroniza los efectos de apertura/cierre: bloqueo del scroll de fondo y atajo Escape.
     * Todas las señales de cierre (Escape, fondo sombreado, botón de cabecera y pie) pasan
     * por `requestClose()`, que aplica el guardián de formulario sucio (T-IDM-13, RF-08.1).
     */
    handleOpenState(isOpen) {
      if (typeof document !== 'undefined') {
        document.body.style.overflow = isOpen ? 'hidden' : '';
        if (isOpen) {
          // H-50-QA-03: se recuerda el disparador para devolverle el foco al cerrar.
          this.previousFocus = document.activeElement || null;
        }
      }

      if (typeof window !== 'undefined') {
        if (isOpen) {
          window.addEventListener('keydown', this.handleKeyDown);
        } else {
          window.removeEventListener('keydown', this.handleKeyDown);
        }
      }

      if (isOpen) {
        this.fetchDetail();
        this.requestInitialFocus();
      } else {
        this.restoreFocus();
      }
    },

    /** Mueve el foco al diálogo tras pintar el modal (H-50-QA-03). */
    requestInitialFocus() {
      if (typeof this.$nextTick === 'function') {
        this.$nextTick(() => this.focusInitialElement());
      } else {
        this.focusInitialElement();
      }
    },

    /** Contenedor del diálogo: recibe el foco inicial y sirve de trampa de Tab. */
    modalDialogElement() {
      const ref = this.$refs?.incidentDetailModal;
      if (ref && typeof ref.focus === 'function') {
        return ref;
      }
      if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
        return document.querySelector('[data-testid="incident-detail-modal"]');
      }
      return null;
    },

    focusInitialElement() {
      const dialog = this.modalDialogElement();
      if (dialog && typeof dialog.focus === 'function') {
        dialog.focus();
      }
    },

    /** Devuelve el foco al disparador que abrió la ficha (H-50-QA-03). */
    restoreFocus() {
      const trigger = this.previousFocus;
      this.previousFocus = null;
      if (!trigger || trigger.isConnected === false || typeof trigger.focus !== 'function') {
        return;
      }
      const focusTrigger = () => {
        if (trigger.isConnected === false) return;
        trigger.focus();
      };
      if (typeof this.$nextTick === 'function') {
        this.$nextTick(focusTrigger);
      } else {
        focusTrigger();
      }
    },

    /** Controles enfocables visibles dentro del diálogo. */
    focusableElements() {
      const dialog = this.modalDialogElement();
      if (!dialog || typeof dialog.querySelectorAll !== 'function') {
        return [];
      }
      const selector = [
        'a[href]',
        'button:not([disabled])',
        'input:not([disabled]):not([type="hidden"])',
        'select:not([disabled])',
        'textarea:not([disabled])',
        '[tabindex]:not([tabindex="-1"])'
      ].join(', ');
      return Array.from(dialog.querySelectorAll(selector))
        .filter((element) => element && typeof element.focus === 'function')
        .filter((element) => !element.hidden
          && (typeof element.getClientRects !== 'function' || element.getClientRects().length > 0));
    },

    /** Mantiene Tab y Shift+Tab dentro del diálogo mientras está abierto. */
    trapFocus(event) {
      const dialog = this.modalDialogElement();
      if (!dialog) {
        return;
      }
      const focusable = this.focusableElements();
      if (focusable.length === 0) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        if (typeof dialog.focus === 'function') dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      const inside = !!(active && typeof dialog.contains === 'function' && dialog.contains(active));
      if (event.shiftKey && (!inside || active === first || active === dialog)) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || active === last || active === dialog)) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        first.focus();
      }
    },

    /**
     * Carga la ficha enriquecida del expediente desde la API de Coordinación (RNF-01).
     */
    async fetchDetail(options = {}) {
      // Una recarga en segundo plano tras una colisión no debe descartar lo que el
      // coordinador ya había redactado (R4).
      const preserveAssignDrafts = options?.preserveAssignDrafts === true;
      if (this.incidentId === null || this.incidentId === '') {
        return;
      }

      this.isLoading = true;
      this.errorMessage = '';
      this.photoZoomOpen = false;
      this.photoFailed = false;

      try {
        // api.js ya desenvuelve la envolvente { success, data }, por lo que aquí
        // llega directamente el DTO de detalle enriquecido.
        const response = await api.coordinator.getIncidentDetail(this.incidentId);
        this.detail = response && typeof response === 'object' ? response : null;
        if (!preserveAssignDrafts) {
          this.assignErrorMessage = '';
        }
        this.scrollCommentsToLatest();
        await this.loadTroubleshootingGuides();
      } catch (err) {
        this.detail = null;
        this.errorMessage = err?.message || 'No se pudo cargar el detalle de la incidencia.';
      } finally {
        this.isLoading = false;
      }
    },

    /**
     * Carga las guías del modelo del expediente (Módulo 28, RF-01.1).
     *
     * La ficha ya trae el modelo y el tipo de máquina; la consulta usa esos
     * datos y la categoría del aviso para que el conmutador suba la guía exacta.
     * Un fallo aquí no oculta la ficha: el acordeón muestra su propio aviso.
     */
    async loadTroubleshootingGuides() {
      const model = String(
        this.machine?.model
          ?? this.incident?.machine?.model
          ?? this.incident?.machine_model
          ?? ''
      ).trim();
      this.troubleshootingGuides = [];
      this.troubleshootingGuidesWarning = false;
      this.troubleshootingGuidesError = '';

      if (model === '') {
        return;
      }

      this.isLoadingTroubleshootingGuides = true;
      try {
        const machineType = this.machine?.has_perishables
          ? 'PERISHABLE_FOOD'
          : (this.machine?.machine_type || this.machine?.type || null);
        const response = await api.getTroubleshootingGuidesByModel(
          model,
          this.incident?.category ?? null,
          machineType,
          this.machine?.id ?? this.incident?.machine_id ?? null
        );

        this.troubleshootingGuides = Array.isArray(response?.guides) ? response.guides : [];
        this.troubleshootingGuidesWarning = response?.sanitary_cold_warning_for_machine === true;
      } catch (error) {
        this.troubleshootingGuidesError = error?.message
          || 'No se pudieron cargar las guías de diagnóstico de este modelo.';
      } finally {
        this.isLoadingTroubleshootingGuides = false;
      }
    },

    /**
     * Aplica la causa sugerida en la resolución administrativa (Módulo 28, D2, QA 4).
     *
     * Abre el panel si estaba cerrado, activa el catálogo completo cuando la
     * causa pertenece a otra categoría y preselecciona su solución. Nunca
     * escribe en `diagnosis` ni en `action_taken` (Art. V.1).
     */
    async applyGuideRootCause(payload = {}) {
      const rootCause = payload?.rootCause ?? null;
      const rootCauseId = Number(rootCause?.id ?? 0);
      if (!(rootCauseId > 0)) {
        return;
      }

      if (!this.isResolvePanelOpen) {
        await this.openResolvePanel();
      }

      const causeCategory = String(rootCause?.category ?? '').trim().toUpperCase();
      const incidentCategory = String(this.incident?.category ?? '').trim().toUpperCase();
      if (causeCategory !== '' && incidentCategory !== '' && causeCategory !== incidentCategory) {
        this.showAllRootCauseCategories = true;
      }

      const cause = (Array.isArray(this.rootCauseCatalog) ? this.rootCauseCatalog : [])
        .find((entry) => Number(entry?.id) === rootCauseId);
      if (!cause) {
        this.rootCauseCatalogError = 'La causa sugerida por la guía ya no está activa en el catálogo maestro.';
        return;
      }

      this.selectedRootCauseId = rootCauseId;
      this.selectedStandardSolutionId = null;

      const preferredId = Number(rootCause?.default_solution?.id ?? 0);
      const solutions = this.resolveAvailableSolutions;
      const preferred = solutions.find((solution) => Number(solution?.id) === preferredId)
        ?? solutions.find((solution) => solution?.is_default === true)
        ?? solutions[0]
        ?? null;
      this.selectedStandardSolutionId = preferred ? Number(preferred.id) : null;
    },

    /**
     * Solicita el cierre del modal aplicando el guardián de formulario sucio (T-IDM-13,
     * RF-08, plan §3.3): con borradores sin enviar pide confirmación explícita y solo cierra
     * si el usuario la concede; con los campos limpios cierra de inmediato. En ambos casos
     * reinicia los borradores antes de emitir para que el padre desmonte sin residuos.
     */
    requestClose() {
      if (this.isFormDirty && !this.confirmDiscardChanges()) {
        // El usuario conserva la edición: el modal sigue abierto con los textos intactos.
        return;
      }

      this.resetDrafts();
      this.$emit('close');
    },

    /**
     * Pregunta explícitamente antes de descartar los borradores (RF-08.2). Usa el diálogo
     * nativo del navegador —sin sub-modales superpuestos (RNF-06)— y, en entornos sin
     * diálogo disponible (pruebas headless), autoriza el cierre para no dejar el modal
     * atrapado sin salida.
     */
    confirmDiscardChanges() {
      const confirmFn = typeof globalThis.confirm === 'function' ? globalThis.confirm : null;
      if (confirmFn === null) {
        return true;
      }

      // El texto conserva íntegra la pregunta canónica de RF-08.2 ("¿Descartar cambios sin
      // guardar?") para que el diálogo y la especificación no diverjan.
      return confirmFn(
        'Tiene cambios o comentarios sin guardar en esta incidencia. ¿Descartar cambios sin guardar?'
      ) === true;
    },

    /**
     * Reinicia los borradores y los paneles en línea tras un cierre o una acción confirmada
     * (T-IDM-13, plan §3.3). Los errores de red no pasan por aquí: los textos se conservan.
     */
    resetDrafts() {
      this.newCommentText = '';
      this.isCommentInternal = false;
      this.isAssignPanelOpen = false;
      this.isCancelPanelOpen = false;
      this.cancelReason = '';
      this.reassignReason = '';
      this.assignErrorMessage = '';
      this.cancelErrorMessage = '';
      this.isInactivityPanelOpen = false;
      this.inactivityReason = '';
      this.inactivityErrorMessage = '';
      this.pauseActionErrorMessage = '';
      this.resetResolveDraft();
    },

    /** Limpia el borrador y el catálogo de la resolución administrativa. */
    resetResolveDraft() {
      this.isResolvePanelOpen = false;
      this.resolveDiagnosis = '';
      this.resolveAction = '';
      this.rootCauseCatalog = [];
      this.rootCauseCatalogError = '';
      this.isLoadingRootCauseCatalog = false;
      this.showAllRootCauseCategories = false;
      this.selectedRootCauseId = null;
      this.selectedStandardSolutionId = null;
      this.isSubmittingResolve = false;
      this.resolveErrorMessage = '';
    },

    /**
     * Abre la resolución administrativa y carga el catálogo activo de Coordinación
     * (Módulo 25, `QA 3`). Los demás paneles en línea se cierran para no apilar
     * formularios sobre el mismo expediente (RNF-06).
     */
    async openResolvePanel() {
      this.isAssignPanelOpen = false;
      this.isCancelPanelOpen = false;
      this.isInactivityPanelOpen = false;
      this.isResolvePanelOpen = true;
      this.resolveDiagnosis = '';
      this.resolveAction = '';
      this.rootCauseCatalog = [];
      this.rootCauseCatalogError = '';
      this.showAllRootCauseCategories = false;
      this.selectedRootCauseId = null;
      this.selectedStandardSolutionId = null;
      this.resolveErrorMessage = '';

      await this.loadRootCauseCatalog();
    },

    /** Cierra el panel conservando el guardián de formulario sucio del modal. */
    closeResolvePanel() {
      this.resetResolveDraft();
    },

    /** Descarga el catálogo completo y deja solo las entradas vigentes. */
    async loadRootCauseCatalog() {
      this.isLoadingRootCauseCatalog = true;
      this.rootCauseCatalogError = '';

      try {
        const response = await api.getCoordinatorRootCauses({ only_active: true });
        const items = Array.isArray(response?.items)
          ? response.items
          : (Array.isArray(response?.data?.items) ? response.data.items : []);

        this.rootCauseCatalog = items.filter((cause) => cause && cause.is_active !== false);
        if (this.rootCauseCatalog.length === 0) {
          this.rootCauseCatalogError = 'No hay causas raíz activas en el catálogo maestro.';
        }
      } catch (error) {
        this.rootCauseCatalog = [];
        this.rootCauseCatalogError = error?.message
          || 'No se pudo cargar el catálogo de causas raíz. Inténtelo de nuevo.';
      } finally {
        this.isLoadingRootCauseCatalog = false;
      }
    },

    /** Una pulsación en la causa preselecciona su solución predeterminada (`EARS 02.4`). */
    handleResolveRootCauseChange(event) {
      const raw = event?.target?.value ?? '';
      this.selectedRootCauseId = raw === '' ? null : Number(raw);
      this.selectedStandardSolutionId = null;

      const preferred = this.resolveAvailableSolutions[0] ?? null;
      this.selectedStandardSolutionId = preferred ? Number(preferred.id) : null;
    },

    /** Cambia la solución entre las alternativas activas de la causa. */
    handleResolveSolutionChange(event) {
      const raw = event?.target?.value ?? '';
      this.selectedStandardSolutionId = raw === '' ? null : Number(raw);
    },

    /** Texto de una causa en el selector administrativo. */
    formatRootCauseOption(cause) {
      const code = String(cause?.code ?? '');
      const name = String(cause?.name ?? '');
      const category = String(cause?.category_label ?? cause?.category ?? '');

      return `${code ? `[${code}] ` : ''}${name}${category ? ` — ${category}` : ''}`;
    },

    /** Texto de una solución, marcando la predeterminada. */
    formatStandardSolutionOption(solution) {
      const code = String(solution?.code ?? '');
      const name = String(solution?.name ?? '');
      const suffix = solution?.is_default === true ? ' · Predeterminada' : '';

      return `${code ? `[${code}] ` : ''}${name}${suffix}`;
    },

    /**
     * Resolución administrativa manual (`QA 3`).
     *
     * La clasificación es una puerta independiente del Art. V.1: no rellena ni
     * acorta los dos textos libres, que se validan por su cuenta antes de enviar.
     */
    async submitManualResolution() {
      if (!this.canResolveManually || !this.isResolvePanelOpen) {
        return;
      }

      const diagnosis = String(this.resolveDiagnosis || '').trim();
      const action = String(this.resolveAction || '').trim();

      if (this.resolveDiagnosisLength < 20 || this.resolveActionLength < 20) {
        this.resolveErrorMessage = 'El diagnóstico y la acción correctiva deben contener al menos 20 caracteres descriptivos cada uno.';
        return;
      }

      if (!this.isResolveTaxonomyValid) {
        this.resolveErrorMessage = this.rootCauseCatalogError
          || 'Seleccione una causa raíz y su solución estandarizada para cerrar la avería.';
        return;
      }

      this.isSubmittingResolve = true;
      this.resolveErrorMessage = '';

      try {
        await api.post(`/coordinator/incidents/${encodeURIComponent(this.actionableIncidentId)}/resolve`, {
          resolution_diagnosis: diagnosis,
          resolution_action: action,
          root_cause_id: Number(this.selectedRootCauseId),
          standard_solution_id: Number(this.selectedStandardSolutionId),
          replaced_parts_declared: false,
          require_taxonomy: true
        });

        this.resetResolveDraft();
        await this.fetchDetail();
        this.notifyIncidentUpdated({ reason: 'resolution' });
      } catch (error) {
        this.resolveErrorMessage = error?.message
          || 'No se pudo consolidar la resolución administrativa de la avería.';
      } finally {
        this.isSubmittingResolve = false;
      }
    },

    /**
     * Notifica al padre que la ficha cambió (asignación, descarte o comentario)
     * para refrescar la fila de la tabla de triaje sin recargar la página.
     * Lo invocarán los paneles en línea (T-IDM-12) y la bitácora (T-IDM-11).
     */
    notifyIncidentUpdated(payload = null) {
      this.$emit('incident-updated', payload);
    },

    /**
     * Abre el visor integrado de la evidencia gráfica (RF-02.4, RNF-06).
     */
    openPhotoZoom() {
      if (!this.incident?.photo_url || this.photoFailed) {
        return;
      }
      this.photoZoomOpen = true;
    },

    closePhotoZoom() {
      this.photoZoomOpen = false;
    },

    /**
     * Evidencia gráfica rota o inaccesible: recuadro de sustitución sin romper la estructura.
     */
    handlePhotoError() {
      this.photoFailed = true;
      this.photoZoomOpen = false;
    },

    /**
     * Formatea una marca temporal del contrato (`YYYY-MM-DD HH:MM:SS`) como `DD/MM/YYYY HH:MM`
     * sin depender del huso horario del navegador.
     */
    formatDateTime(value) {
      if (!value) {
        return '';
      }
      const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
      if (!match) {
        return String(value);
      }
      return `${match[3]}/${match[2]}/${match[1]} ${match[4]}:${match[5]}`;
    },

    /**
     * Formatea minutos como `X h Y min` (o `Y min` si no llega a la hora).
     */
    formatMinutes(minutes) {
      const total = Math.max(0, Math.round(Number(minutes)));
      if (!Number.isFinite(total)) {
        return '—';
      }
      const hours = Math.floor(total / 60);
      const remaining = total % 60;
      if (hours === 0) {
        return `${remaining} min`;
      }
      return `${hours} h ${remaining} min`;
    },

    /**
     * Formatea un importe monetario congelado como `X.XX €`.
     */
    formatCurrency(amount) {
      if (amount === null || amount === undefined || amount === '') {
        return '—';
      }
      const value = Number(amount);
      if (!Number.isFinite(value)) {
        return '—';
      }
      return `${value.toFixed(2)} €`;
    },

    /**
     * Mantiene visibles los comentarios más recientes al abrir o refrescar la bitácora
     * (caso límite 8): el contenedor tiene scroll propio y acotado.
     */
    scrollCommentsToLatest() {
      if (typeof this.$nextTick !== 'function') {
        return;
      }
      this.$nextTick(() => {
        const log = this.$refs?.commentsLog;
        if (log && typeof log.scrollTop === 'number') {
          log.scrollTop = log.scrollHeight;
        }
      });
    },

    /**
     * Publica una nueva nota técnica en la bitácora y refresca la ficha sin cerrar el modal
     * (RF-05.3). Ante un fallo de red o de negocio el borrador se conserva íntegro para
     * permitir el reintento inmediato (RF-08.4).
     */
    async submitComment() {
      const text = String(this.newCommentText || '').trim();
      if (text.length < 5) {
        this.commentErrorMessage = 'El comentario debe contener al menos 5 caracteres descriptivos.';
        return;
      }
      if (this.incidentId === null || this.incidentId === '') {
        return;
      }

      this.isSubmittingComment = true;
      this.commentErrorMessage = '';

      try {
        await api.coordinator.addComment(this.incidentId, text, this.isCommentInternal);
        this.newCommentText = '';
        this.isCommentInternal = false;
        // Refresco de la bitácora sin cerrar el modal (RF-05.3).
        await this.fetchDetail();
        this.notifyIncidentUpdated({ reason: 'comment' });
      } catch (err) {
        this.commentErrorMessage = err?.message || 'No se pudo registrar el comentario. Inténtelo de nuevo.';
      } finally {
        this.isSubmittingComment = false;
      }
    },

    handleBackdropClick(event) {
      // Con el hilo de conversación abierto por encima, el fondo visible no es el de esta
      // ficha: un clic en la zona sombreada pertenece al modal superior (T-COM-16).
      if (this.commentThreadOpen) {
        return;
      }
      if (event.target === event.currentTarget) {
        this.requestClose();
      }
    },

    /**
     * Abre el hilo de conversación completo del expediente (Módulo 10): la ficha de
     * detalle publica el disparador con su recuento total y la bandeja de triaje monta
     * `IncidentCommentThreadModal` con el canal 'COORDINATOR' (RF-01.1, RF-02.3).
     */
    openCommentThread() {
      this.$emit('open-comments', {
        incidentId: this.incidentId,
        ticketCode: this.incident?.ticket_code ?? null
      });
    },

    /**
     * Abre el panel de asignación en línea y cierra cualquier otro panel abierto (RNF-06).
     */
    openAssignPanel() {
      this.isCancelPanelOpen = false;
      this.isInactivityPanelOpen = false;
      this.resetResolveDraft();
      this.isAssignPanelOpen = true;
      this.assignErrorMessage = '';
      this.reassignReason = '';
      this.assignOverrideJustification = '';
      this.assignmentSuggestions = null;
      this.suggestionsError = '';
      this.detailTechnicianChosenByUser = false;
      // El responsable vigente nunca es destino válido de la reasignación (Art. V.3).
      if (this.isReassign && this.selectedTechnicianId === this.technician?.technician_id) {
        this.selectedTechnicianId = null;
      }
      if (!this.techniciansLoaded) {
        this.loadTechnicians();
      }
      // Asignación asistida en línea (RF-04.1): la sugerencia llega en paralelo; el
      // motor no aplica al cambio de titular, así que sólo se pide en despacho inicial.
      if (!this.isReassign) {
        this.loadAssignSuggestions();
      }
    },

    closeAssignPanel() {
      this.isAssignPanelOpen = false;
      this.assignErrorMessage = '';
      this.reassignReason = '';
      this.assignmentSuggestions = null;
      this.isLoadingSuggestions = false;
      this.suggestionsError = '';
      this.assignOverrideJustification = '';
      this.detailTechnicianChosenByUser = false;
    },

    /**
     * Carga el ranking explicado del expediente mostrado en la ficha (RF-04.1).
     *
     * No bloquea el despacho manual: un fallo se declara en el panel y el desplegable
     * sigue operativo (RF-06.3). El sugerido se preselecciona sólo si el coordinador
     * no había elegido a nadie.
     */
    async loadAssignSuggestions() {
      const incidentId = this.actionableIncidentId;
      if (incidentId === null || incidentId === undefined || incidentId === '') {
        return;
      }

      this.isLoadingSuggestions = true;
      this.suggestionsError = '';

      try {
        const suggestions = await api.coordinator.getSuggestedTechnicians(incidentId);

        // La respuesta puede llegar después de cerrar el panel o cambiar de expediente.
        if (!this.isAssignPanelOpen || Number(this.actionableIncidentId) !== Number(incidentId)) {
          return;
        }

        this.assignmentSuggestions = suggestions || null;
        if (!this.detailTechnicianChosenByUser && this.detailSuggestedTechnicianId !== null) {
          this.selectedTechnicianId = this.detailSuggestedTechnicianId;
        }
      } catch (err) {
        if (Number(this.actionableIncidentId) === Number(incidentId)) {
          this.suggestionsError = err?.message
            || 'No se pudo cargar la sugerencia territorial. Puede asignar manualmente.';
        }
      } finally {
        this.isLoadingSuggestions = false;
      }
    },

    /** Marca la elección manual para que una sugerencia tardía no la pise. */
    markDetailTechnicianChosen() {
      this.detailTechnicianChosenByUser = true;
    },

    /** Aplica un puesto del ranking del panel en línea (RF-04.3). */
    applyDetailSuggestedTechnician(candidate) {
      if (!candidate) {
        return;
      }
      this.selectedTechnicianId = Number(candidate.technician_id);
      this.detailTechnicianChosenByUser = true;
    },

    /**
     * Abre el panel de descarte justificado en línea (RF-07.4, RNF-06).
     */
    openCancelPanel() {
      this.isAssignPanelOpen = false;
      this.isInactivityPanelOpen = false;
      this.resetResolveDraft();
      this.isCancelPanelOpen = true;
      this.cancelErrorMessage = '';
    },

    /**
     * Abre el panel de cancelación formal por inactividad de sede (RF-04.3, Art. V.1) y
     * cierra cualquier otro panel abierto: nunca hay dos acciones superpuestas (RNF-06).
     */
    openInactivityPanel() {
      this.isAssignPanelOpen = false;
      this.isCancelPanelOpen = false;
      this.resetResolveDraft();
      this.isInactivityPanelOpen = true;
      this.inactivityErrorMessage = '';
      this.pauseActionErrorMessage = '';
    },

    closeInactivityPanel() {
      this.isInactivityPanelOpen = false;
      this.inactivityErrorMessage = '';
    },

    /**
     * Reanuda la intervención pausada desde la ficha (RF-06.2): el expediente vuelve a
     * `ASSIGNED` (la ruta del técnico sin afirmar que ya está delante de la máquina) y el
     * servicio del módulo 11 descuenta los minutos de espera del vencimiento contractual.
     *
     * La responsabilidad manda en el destino (cierre de F-5, §6.4): sin técnico
     * responsable no existe "Asignada" que reanudar, así que la avería reingresa a
     * `REGISTERED` en la cola de asignación. Con responsable se conserva el destino
     * histórico `ASSIGNED`.
     */
    async confirmResumePause() {
      const incidentId = this.actionableIncidentId;
      if (incidentId === null || incidentId === undefined || incidentId === '') {
        return;
      }

      const targetStatus = this.technician?.assigned === false ? 'REGISTERED' : 'ASSIGNED';

      this.pauseActionErrorMessage = '';
      this.isSubmittingResume = true;

      try {
        await api.coordinator.resumeIncidentPendingInfo(incidentId, targetStatus, null);
        await this.fetchDetail();
        this.notifyIncidentUpdated({ reason: 'resume-pause' });
      } catch (err) {
        this.pauseActionErrorMessage = err?.message
          || 'No se pudo reanudar la intervención. Inténtelo de nuevo.';
      } finally {
        this.isSubmittingResume = false;
      }
    },

    /**
     * Confirma la cancelación formal por inactividad de sede con motivo justificado
     * (RF-04.3 a RF-04.5, Art. V.1): el contador reactivo impide enviar menos de 20
     * caracteres reales, igual que el descarte ordinario, porque la traza es la misma.
     */
    async confirmInactivityCancellation() {
      if (!this.isInactivityReasonValid) {
        this.inactivityErrorMessage = 'El motivo de la cancelación debe contener al menos 20 caracteres reales (Art. V.1).';
        return;
      }

      const incidentId = this.actionableIncidentId;
      if (incidentId === null || incidentId === undefined || incidentId === '') {
        return;
      }

      this.inactivityErrorMessage = '';
      this.isSubmittingInactivity = true;

      try {
        await api.coordinator.cancelIncidentInactivity(incidentId, String(this.inactivityReason).trim());
        this.inactivityReason = '';
        this.isInactivityPanelOpen = false;
        await this.fetchDetail();
        this.notifyIncidentUpdated({ reason: 'cancel-inactivity' });
      } catch (err) {
        this.inactivityErrorMessage = err?.message
          || 'No se pudo ejecutar la cancelación por inactividad. Inténtelo de nuevo.';
      } finally {
        this.isSubmittingInactivity = false;
      }
    },

    closeCancelPanel() {
      this.isCancelPanelOpen = false;
      this.cancelErrorMessage = '';
    },

    /**
     * Carga los técnicos de ruta activos reales desde el listado de usuarios (sin listas
     * simuladas): `GET /api/coordinator/users?status=active&role=TECHNICIAN`.
     */
    async loadTechnicians() {
      this.isLoadingTechnicians = true;
      this.techniciansErrorMessage = '';

      try {
        const response = await api.coordinator.getUsers({ status: 'active', role: 'TECHNICIAN' });
        const list = Array.isArray(response) ? response : (Array.isArray(response?.data) ? response.data : []);
        this.technicians = list;
        this.techniciansLoaded = true;
        if (!this.selectedTechnicianId) {
          // Al reasignar se preselecciona un profesional distinto del responsable actual.
          const candidates = this.reassignableTechnicians;
          if (candidates.length > 0) {
            this.selectedTechnicianId = candidates[0].id;
          }
        }
      } catch (err) {
        this.techniciansErrorMessage = err?.message || 'No se pudieron cargar los técnicos activos.';
      } finally {
        this.isLoadingTechnicians = false;
      }
    },

    /**
     * Confirma la asignación en línea y refresca la ficha sin recargar la página (RF-07.3).
     */
    async confirmAssign() {
      if (!this.selectedTechnicianId) {
        return;
      }
      // El motivo de reasignación se valida en cliente antes de llamar al servidor (RF-07.3).
      if (!this.isReassignReasonValid) {
        this.assignErrorMessage = 'El motivo de la reasignación debe contener al menos 10 caracteres.';
        return;
      }
      // Art. V.1: descartar la recomendación de frío exige 20 caracteres reales; el
      // bloqueo es de cliente para no gastar una petición que el servidor rechazará.
      if (!this.detailOverrideJustificationValid) {
        this.assignErrorMessage = 'La justificación del descarte sanitario debe contener al menos 20 caracteres reales (Art. V.1).';
        return;
      }
      const incidentId = this.actionableIncidentId;
      if (incidentId === null || incidentId === undefined || incidentId === '') {
        return;
      }

      // El flujo se captura antes de enviar: refrescar la ficha puede cambiar el bloque
      // de técnico y el motivo del evento debe reflejar la acción realmente ejecutada.
      const isReassignment = this.isReassign;

      this.isSubmittingAssign = true;
      this.assignErrorMessage = '';

      try {
        await api.coordinator.assignTechnician(
          incidentId,
          this.selectedTechnicianId,
          null,
          null,
          isReassignment ? String(this.reassignReason).trim() : null,
          this.detailRequiresOverrideJustification ? String(this.assignOverrideJustification).trim() : null
        );
        this.isAssignPanelOpen = false;
        this.selectedTechnicianId = null;
        this.reassignReason = '';
        this.assignOverrideJustification = '';
        this.assignmentSuggestions = null;
        this.detailTechnicianChosenByUser = false;
        await this.fetchDetail();
        // El padre refresca la fila del aviso con el mismo evento para asignar y reasignar.
        this.notifyIncidentUpdated({ reason: 'assign' });
      } catch (err) {
        this.assignErrorMessage = err?.message || 'No se pudo registrar la asignación técnica.';
        // R4: una colisión o un estado ya cambiado no borra el texto escrito; se
        // recarga la ficha en segundo plano para enseñar el custodio vigente.
        if (err?.status === 409 || err?.status === 422) {
          await this.fetchDetail({ preserveAssignDrafts: true });
        }
      } finally {
        this.isSubmittingAssign = false;
      }
    },

    /**
     * Confirma el descarte lógico con motivo justificado: el contador reactivo impide
     * enviar menos de 20 caracteres reales (RF-07.4, Art. III.2 y V.1).
     */
    async confirmCancel() {
      if (!this.isCancelReasonValid) {
        this.cancelErrorMessage = 'El motivo del descarte debe contener al menos 20 caracteres.';
        return;
      }
      const incidentId = this.actionableIncidentId;
      if (incidentId === null || incidentId === undefined || incidentId === '') {
        return;
      }

      this.isSubmittingCancel = true;
      this.cancelErrorMessage = '';

      try {
        await api.coordinator.cancelIncident(incidentId, String(this.cancelReason).trim());
        this.cancelReason = '';
        this.isCancelPanelOpen = false;
        await this.fetchDetail();
        this.notifyIncidentUpdated({ reason: 'cancel' });
      } catch (err) {
        this.cancelErrorMessage = err?.message || 'No se pudo descartar la incidencia. Inténtelo de nuevo.';
      } finally {
        this.isSubmittingCancel = false;
      }
    },

    /**
     * Escape cierra primero el visor integrado de la evidencia y, después, el modal.
     *
     * Con el hilo de conversación abierto por encima (Módulo 10, T-COM-16) la pulsación
     * pertenece al modal superior: el hilo la intercepta y aquí se ignora para no cerrar
     * la ficha que queda debajo.
     */
    handleKeyDown(event) {
      if (!this.isOpen || this.commentThreadOpen) {
        return;
      }
      if (event.key === 'Tab') {
        this.trapFocus(event);
        return;
      }
      if (event.key !== 'Escape') {
        return;
      }
      if (this.photoZoomOpen) {
        this.closePhotoZoom();
        return;
      }
      this.requestClose();
    },

    releaseScrollLock() {
      if (typeof document !== 'undefined') {
        document.body.style.overflow = '';
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', this.handleKeyDown);
      }
    }
  },
  template: `
    <Teleport to="body" :disabled="typeof document === 'undefined'">
      <div
        v-if="isOpen"
        class="vg-modal-backdrop incident-detail-backdrop"
        data-testid="incident-detail-backdrop"
        role="presentation"
        style="padding: 24px;"
        @click.self="handleBackdropClick"
      >
        <div
          ref="incidentDetailModal"
          class="vg-modal-container incident-detail-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="incident-detail-title"
          tabindex="-1"
          data-testid="incident-detail-modal"
          style="position: relative; background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card, 8px); box-shadow: var(--shadow-modal, 0 12px 32px rgba(0, 0, 0, 0.12)); width: min(1080px, 100%); height: min(88vh, 820px); max-height: 90vh; display: flex; flex-direction: column; overflow: hidden; outline: none;"
        >
          <!-- CABECERA FIJA (RF-02.1) -->
          <header
            class="modal-header incident-detail-header"
            data-testid="incident-detail-header"
            style="flex: 0 0 auto; gap: 12px; background-color: var(--color-surface-card);"
          >
            <div style="display: flex; align-items: center; gap: 10px; min-width: 0; flex-wrap: wrap;">
              <h2
                id="incident-detail-title"
                class="incident-code"
                data-testid="incident-detail-code"
                style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 20px; font-weight: 500; color: var(--color-ink); margin: 0; white-space: nowrap;"
              >
                {{ headerTicketCode }}
              </h2>
              <span
                v-if="isLoading"
                class="detail-loading-chip"
                style="font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 500; color: var(--color-ink-muted);"
              >
                Cargando ficha…
              </span>
              <template v-if="incident">
                <IncidentBadge
                  :value="incident.status"
                  type="status"
                  :custom-label="incident.status_label"
                  data-testid="incident-detail-status-badge"
                />
                <IncidentBadge
                  :value="incident.urgency"
                  type="urgency"
                  :custom-label="incident.urgency_label"
                  data-testid="incident-detail-urgency-badge"
                />
                <span
                  v-if="incident.sla_tier_label"
                  class="vg-chip"
                  data-testid="incident-detail-sla-tier"
                >
                  Contrato: {{ incident.sla_tier_label }} · {{ slaContractTargetLabel }}
                </span>
                <!-- Trazabilidad oportunista (Módulo 16, RF-06.4): la ficha de
                     Coordinación distingue el alta in situ de la asunción. -->
                <IncidentBadge
                  v-if="opportunisticLabel"
                  :value="incident.opportunistic_mode"
                  type="opportunistic"
                  data-testid="incident-detail-opportunistic-badge"
                />
                <span
                  v-if="hasReopening"
                  class="badge badge-reopened"
                  data-testid="incident-detail-reopened-chip"
                  style="display: inline-flex; align-items: center; gap: 6px; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; background-color: var(--color-warning-bg); color: var(--color-warning-text); border: 1px solid var(--color-warning); border-radius: var(--radius-interactive, 4px); padding: 3px 8px;"
                >
                  <VgIcon name="alert-triangle" size="sm" /> Reabierta en Garantía
                </span>
                <!--
                  Frozen contractual clock (RF-03.2, Módulo 11): the site wait stops the
                  cold-chain countdown, so the header states it before any other reading.
                -->
                <span
                  v-if="isSlaPaused"
                  class="badge badge-sla-paused"
                  data-testid="incident-detail-sla-paused-chip"
                  :style="{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontFamily: 'var(--font-body, Inter, sans-serif)', fontSize: '12px', fontWeight: '600', backgroundColor: pausedTokens.bg, color: pausedTokens.color, border: '1px solid ' + pausedTokens.border, borderRadius: 'var(--radius-interactive, 4px)', padding: '3px 8px' }"
                >
                  <VgIcon name="pause-circle" size="sm" /> SLA Pausado
                </span>
              </template>
            </div>

            <div style="display: flex; align-items: center; gap: 8px;">
              <!-- Albarán de servicio (Módulo 19, RF-05.4): la coordinación reimprime el
                   documento congelado de cualquier visita, incluida la histórica de una
                   avería reabierta. -->
              <button
                v-if="canViewServiceSheet"
                type="button"
                class="vg-btn vg-btn-secondary"
                data-testid="incident-detail-service-sheet"
                @click="showServiceSheetModal = true"
              >
                <VgIcon name="file-text" size="sm" /> Albarán de servicio
              </button>
              <button
                type="button"
                class="vg-btn vg-btn-secondary btn-refresh"
                data-testid="incident-detail-refresh"
                :disabled="isLoading"
                @click="fetchDetail"
              >
                Actualizar
              </button>
              <!--
                El glifo de cierre lo aporta el pseudo-elemento ::before de la clase
                compartida .vg-btn-close (design-tokens.css): el botón se deja vacío para
                no duplicar el aspa (una sola aspa en la cabecera). La caja y el tono son
                los del sistema: un mando de icono fantasma, como cualquier otro cierre.
              -->
              <button
                type="button"
                class="vg-btn vg-btn-ghost vg-btn-icon vg-btn-close"
                data-testid="incident-detail-close"
                aria-label="Cerrar la ficha de detalle"
                @click="requestClose"
              ></button>
            </div>
          </header>

          <!-- CUERPO CON SCROLL VERTICAL INDEPENDIENTE (RNF-03) -->
          <main
            class="modal-body modal-body-scrollable incident-detail-body"
            data-testid="incident-detail-body"
            style="background-color: var(--color-canvas);"
          >
            <div
              v-if="isLoading && !detail"
              class="detail-feedback"
              data-testid="incident-detail-loading"
              style="padding: 48px 20px; text-align: center; font-family: var(--font-body, Inter, sans-serif); font-size: 14px; color: var(--color-ink-muted);"
            >
              Cargando el expediente de la incidencia…
            </div>

            <div
              v-else-if="errorMessage"
              class="detail-feedback detail-error"
              data-testid="incident-detail-error"
              style="padding: 32px 20px; text-align: center; border: 1px solid var(--color-error); border-radius: var(--radius-card, 8px); background-color: var(--color-error-bg);"
            >
              <p style="margin: 0 0 12px; font-family: var(--font-body, Inter, sans-serif); font-size: 14px; color: var(--color-error-text);">
                {{ errorMessage }}
              </p>
              <button type="button" class="vg-btn vg-btn-primary" @click="fetchDetail">
                Reintentar
              </button>
            </div>

            <template v-else-if="detail">
              <!-- 1. Aviso de Reapertura en Garantía (RF-02.2) -->
              <section
                v-if="hasReopening"
                class="reopened-banner"
                data-testid="reopened-banner"
                style="background-color: var(--color-warning-bg); border: 1px solid var(--color-warning); border-radius: var(--radius-card, 8px); padding: 14px 16px; margin-bottom: 16px;"
              >
                <strong style="display: block; font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 15px; font-weight: 500; color: var(--color-warning-text); margin-bottom: 4px;">
                  <VgIcon name="alert-triangle" size="sm" /> Reabierta en Garantía · {{ formatDateTime(incident.reopened_at) }}
                </strong>
                <p data-testid="reopened-reason" style="margin: 0; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-warning-text); line-height: 1.45;">
                  Motivo aportado por la sede: {{ incident.reopened_reason || 'Sin motivo registrado.' }}
                </p>
              </section>

              <!-- 2. Información de Sede y Máquina (RF-02.3, Art. II) -->
              <section
                class="section-grid-2 detail-section"
                data-testid="section-location-machine"
                style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; margin-bottom: 16px;"
              >
                <div
                  class="info-card"
                  style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card, 8px); padding: 16px 20px;"
                >
                  <h3 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 16px; font-weight: 500; color: var(--color-ink); margin: 0 0 8px;">
                    <VgIcon name="building" size="sm" /> Ubicación y Centro
                  </h3>
                  <p data-testid="location-name" style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 14px; color: var(--color-ink-slate);">
                    <strong>Sede:</strong> {{ location.name || 'No especificada' }}
                    <span v-if="location.code">({{ location.code }})</span>
                  </p>
                  <p data-testid="location-zone" style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 14px; color: var(--color-ink-slate);">
                    <strong>Ubicación física:</strong> {{ location.floor_zone || 'No especificada' }}
                  </p>
                  <p v-if="location.address" style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 14px; color: var(--color-ink-slate);">
                    <strong>Dirección:</strong> {{ location.address }}
                  </p>
                  <p style="margin: 0; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-secondary);">
                    <strong>Recepción física:</strong> {{ location.has_physical_reception ? 'Sí' : 'No' }}
                  </p>
                </div>

                <div
                  class="info-card"
                  style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card, 8px); padding: 16px 20px;"
                >
                  <h3 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 16px; font-weight: 500; color: var(--color-ink); margin: 0 0 8px;">
                    <VgIcon name="settings" size="sm" /> Máquina
                  </h3>
                  <p data-testid="machine-code" style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 14px; color: var(--color-ink-slate);">
                    <strong>Código:</strong> {{ machine.code || 'No especificado' }}
                    <span v-if="machine.model">· {{ machine.model }}</span>
                  </p>
                  <p v-if="machine.manufacturer" style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 14px; color: var(--color-ink-slate);">
                    <strong>Fabricante:</strong> {{ machine.manufacturer }}
                  </p>
                  <p data-testid="machine-type" style="margin: 0 0 8px; font-family: var(--font-body, Inter, sans-serif); font-size: 14px; color: var(--color-ink-slate);">
                    <strong>Tipo:</strong> {{ machine.type_label || machine.type || 'No especificado' }}
                  </p>
                  <span
                    v-if="machine.has_perishables"
                    class="perishable-warning"
                    data-testid="machine-perishable"
                    style="display: inline-flex; align-items: center; gap: 6px; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; background-color: var(--color-error-bg); color: var(--color-error-text); border: 1px solid var(--color-error); border-radius: var(--radius-interactive, 4px); padding: 4px 8px;"
                  >
                    <VgIcon name="snowflake" size="sm" /> Alimentos Perecederos (SLA crítico {{ sla?.sla_limit_hours ?? 4 }} h)
                  </span>
                </div>
              </section>

              <!-- 3. Reporte Original y Evidencia Gráfica (RF-02.4) -->
              <section
                class="info-card detail-section"
                data-testid="section-description"
                style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card, 8px); padding: 16px 20px; margin-bottom: 16px;"
              >
                <h3 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 16px; font-weight: 500; color: var(--color-ink); margin: 0 0 8px;">
                  <VgIcon name="file-text" size="sm" /> Descripción del Problema
                </h3>
                <p data-testid="incident-description" style="margin: 0 0 8px; font-family: var(--font-body, Inter, sans-serif); font-size: 14px; color: var(--color-ink-slate); line-height: 1.5;">
                  {{ incident.description || 'Sin descripción registrada.' }}
                </p>
                <p style="margin: 0 0 12px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-secondary);">
                  <strong>Canal de reporte:</strong> {{ reportChannelLabel }}
                </p>

                <!-- Origen oportunista (Módulo 16, RF-06.4): submotivo e informante verbal.
                     La nota de traspaso entre técnicos nunca llega aquí (Art. V.4). -->
                <div
                  v-if="opportunisticLabel"
                  class="vg-alert vg-alert-info"
                  data-testid="incident-detail-opportunistic-origin"
                  style="margin: 0 0 12px; display: flex; flex-direction: column; gap: 2px;"
                >
                  <span style="font-size: 13px; font-weight: 600;">{{ opportunisticLabel }}</span>
                  <span v-if="opportunisticOrigin" style="font-size: 12px;">
                    Motivo: {{ opportunisticOrigin }}
                  </span>
                  <span v-if="opportunisticInformant" style="font-size: 12px;">
                    Informante en sede: {{ opportunisticInformant }}
                  </span>
                  <span v-if="incident.chronic_predecessor_incident_id" style="font-size: 12px;">
                    Sucesor del expediente crónico #{{ incident.chronic_predecessor_incident_id }}
                  </span>
                </div>

                <div
                  v-if="incident.photo_url && !photoFailed"
                  class="photo-preview"
                  style="display: inline-flex; flex-direction: column; gap: 6px;"
                >
                  <img
                    :src="incident.photo_url"
                    alt="Evidencia gráfica del reporte"
                    data-testid="incident-photo-thumb"
                    style="max-width: 180px; max-height: 140px; object-fit: cover; border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive, 4px); cursor: zoom-in; background-color: var(--color-canvas);"
                    @click="openPhotoZoom"
                    @error="handlePhotoError"
                  />
                  <span style="font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-muted);">
                    <VgIcon name="search" size="sm" /> Pulsa la miniatura para ampliar
                  </span>
                </div>

                <div
                  v-else-if="incident.photo_url && photoFailed"
                  class="photo-fallback"
                  data-testid="incident-photo-fallback"
                  style="display: flex; align-items: center; justify-content: center; width: 180px; height: 100px; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-muted); background-color: var(--color-canvas); border: 1px dashed var(--color-hairline); border-radius: var(--radius-interactive, 4px); text-align: center; padding: 8px;"
                >
                  Evidencia gráfica no disponible
                </div>
              </section>

              <!-- 3-bis. Guías rápidas de diagnóstico del modelo (Módulo 28, RF-01.1, D3) -->
              <section
                v-if="machine?.model"
                class="info-card detail-section"
                data-testid="section-troubleshooting-guides"
                style="background-color: var(--color-canvas); border: 1px solid var(--color-hairline); border-radius: var(--radius-card, 8px); padding: 16px 20px; margin-bottom: 16px;"
              >
                <h3 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 16px; font-weight: 500; color: var(--color-ink); margin: 0 0 8px;">
                  <VgIcon name="book-open" size="sm" /> Guías Rápidas de Diagnóstico
                </h3>
                <TroubleshootingGuideAccordion
                  :incident-id="incident.id"
                  :machine-model="machine.model"
                  :breakdown-type="incident.category || ''"
                  :machine-type="machine.has_perishables ? 'PERISHABLE_FOOD' : (machine.machine_type || machine.type || '')"
                  :guides="troubleshootingGuides"
                  :sanitary-warning="troubleshootingGuidesWarning"
                  :show-stock="false"
                  :is-loading="isLoadingTroubleshootingGuides"
                  :error-message="troubleshootingGuidesError"
                  @apply-root-cause="applyGuideRootCause"
                />
              </section>

              <!-- 4. Cronograma y Monitor de SLA (RF-03) -->
              <section
                class="info-card detail-section"
                data-testid="section-timeline-sla"
                style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card, 8px); padding: 16px 20px; margin-bottom: 16px;"
              >
                <h3 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 16px; font-weight: 500; color: var(--color-ink); margin: 0 0 12px;">
                  <VgIcon name="clock" size="sm" /> Ciclo de Vida y Cumplimiento de SLA
                </h3>

                <ol
                  class="incident-timeline"
                  data-testid="incident-timeline"
                  style="list-style: none; margin: 0 0 12px; padding: 0; display: flex; flex-direction: column;"
                >
                  <li
                    v-for="milestone in timelineMilestones"
                    :key="milestone.key"
                    :data-testid="'timeline-milestone-' + milestone.key"
                    class="timeline-row"
                    style="display: flex; align-items: flex-start; gap: 10px; padding-bottom: 12px;"
                  >
                    <span
                      class="timeline-dot"
                      aria-hidden="true"
                      :style="{ marginTop: '4px', width: '10px', height: '10px', borderRadius: '50%', flex: '0 0 auto', backgroundColor: milestone.done ? 'var(--color-primary)' : 'var(--color-hairline-soft)' }"
                    ></span>
                    <div>
                      <div :style="{ fontFamily: 'var(--font-body, Inter, sans-serif)', fontSize: '13px', fontWeight: '600', color: milestone.done ? 'var(--color-ink-slate)' : 'var(--color-ink-muted)' }">
                        {{ milestone.label }}
                      </div>
                      <div style="font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-muted);">
                        {{ milestone.at ? formatDateTime(milestone.at) : 'Pendiente' }}
                      </div>
                      <div v-if="milestone.detail" style="font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-secondary); margin-top: 2px; line-height: 1.4;">
                        {{ milestone.detail }}
                      </div>
                    </div>
                  </li>
                </ol>

                <div
                  v-if="timelineMetrics.length"
                  class="timeline-metrics"
                  data-testid="timeline-metrics"
                  style="display: flex; flex-wrap: wrap; gap: 16px; padding: 10px 12px; margin-bottom: 12px; background-color: var(--color-canvas); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive, 4px); font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-secondary);"
                >
                  <span v-for="metric in timelineMetrics" :key="metric.key">
                    {{ metric.label }}: <strong style="color: var(--color-ink-slate);">{{ metric.value }}</strong>
                  </span>
                </div>

                <div
                  v-if="incident && incident.sla_tier_label"
                  class="sla-contract-card"
                  data-testid="detail-sla-contract"
                  style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 12px; margin-bottom: 12px; background-color: var(--color-canvas); border: 1px solid var(--color-hairline); border-left: 3px solid var(--color-primary); border-radius: var(--radius-interactive, 4px); font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-secondary);"
                >
                  <span class="vg-chip">Contrato: {{ incident.sla_tier_label }}</span>
                  <span>Objetivo: <strong>{{ slaContractTargetLabel }}</strong></span>
                  <span v-if="incident.sla_target_at">Vencimiento: <strong>{{ formatDateTime(incident.sla_target_at) }}</strong></span>
                  <span v-if="incident.is_cold_chain_risk" style="font-weight: 700; color: var(--color-error-text);"><VgIcon name="snowflake" size="sm" /> Techo sanitario Art. II</span>
                </div>

                <div
                  v-if="hasSla"
                  class="sla-monitor-card"
                  data-testid="sla-monitor"
                  :style="slaMonitorStyle"
                >
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;">
                    <strong :style="{ fontFamily: 'var(--font-display, DM Sans, sans-serif)', fontSize: '14px', fontWeight: '500', color: sla.is_breached ? 'var(--color-error-text)' : 'var(--color-success-text)' }">
                      SLA de Cadena de Frío ({{ sla.sla_limit_hours }} h)
                    </strong>
                    <span
                      v-if="isSlaPaused"
                      data-testid="sla-paused-badge"
                      :style="{ fontFamily: 'var(--font-body, Inter, sans-serif)', fontSize: '12px', fontWeight: '700', backgroundColor: pausedTokens.bg, color: pausedTokens.color, border: '1px solid ' + pausedTokens.border, borderRadius: 'var(--radius-interactive, 4px)', padding: '2px 6px' }"
                    >
                      <VgIcon name="pause-circle" size="sm" /> SLA Pausado
                    </span>
                    <span style="font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; color: var(--color-ink-secondary);">
                      {{ sla.is_active_countdown ? (sla.is_frozen ? 'Reloj contractual congelado · espera de sede' : 'Cuenta atrás activa') : 'Balance histórico formal' }}
                    </span>
                  </div>
                  <p data-testid="sla-balance" :style="{ margin: '8px 0 0', fontFamily: 'var(--font-body, Inter, sans-serif)', fontSize: '15px', fontWeight: '600', color: sla.is_breached ? 'var(--color-error-text)' : 'var(--color-success-text)' }">
                    {{ sla.historical_balance }}
                  </p>
                  <p v-if="sla.sla_target_at" style="margin: 4px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-secondary);">
                    Objetivo de cumplimiento: {{ formatDateTime(sla.sla_target_at) }}
                  </p>
                  <!--
                    Frozen clock and recalculated deadline (RF-03.2, RF-03.3): the counter
                    stopped when the technician found the door closed, and the contractual
                    date moves only through the business hours of the site.
                  -->
                  <p
                    v-if="isSlaPaused"
                    data-testid="sla-frozen-clock"
                    style="margin: 4px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; color: var(--color-warning-text);"
                  >
                    <VgIcon name="pause-circle" size="sm" /> Reloj contractual congelado desde {{ formatDateTime(pause.paused_at) }} · {{ pausedMinutesLabel }} de espera de sede ({{ accumulatedPauseMinutesLabel }} descontados en total)
                  </p>
                  <p
                    v-if="isSlaPaused && pause.sla_target_recalculated_at"
                    data-testid="sla-target-recalculated"
                    style="margin: 4px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-secondary);"
                  >
                    Fecha SLA recalculada: <strong>{{ recalculatedSlaTargetLabel }}</strong> (objetivo congelado: {{ frozenSlaTargetLabel }})
                  </p>
                </div>
              </section>

              <!-- 5. Cadena de Custodia y Reasignaciones (Módulo 26, RF-04, D3, R6).
                   Se renderiza siempre: un expediente sin tramos lo declara en lugar de
                   ocultar la sección, y las etiquetas vienen del servidor. -->
              <section
                class="info-card detail-section"
                data-testid="incident-custody-chain-section"
                style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 16px 20px; margin-bottom: 16px;"
              >
                <h3 style="font-family: var(--font-display); font-size: 16px; font-weight: 500; color: var(--color-slate); margin: 0 0 12px;">
                  <VgIcon name="refresh-cw" size="sm" /> Cadena de Custodia y Reasignaciones
                </h3>

                <template v-if="custodyChain">
                  <div
                    v-if="custodyChain.summary.is_empty"
                    data-testid="custody-empty-state"
                    style="background-color: var(--color-canvas); border: 1px dashed var(--color-hairline); border-radius: var(--radius-interactive); padding: 14px 16px;"
                  >
                    <p style="margin: 0 0 6px; font-family: var(--font-body); font-size: 13px; color: var(--color-slate); line-height: 1.5;">
                      {{ custodyChain.summary.empty_message }}
                    </p>
                    <p style="margin: 0; font-family: var(--font-body); font-size: 12px; color: var(--color-ink-muted);">
                      Tiempo acumulado en bandeja: <strong>{{ custodyChain.summary.total_unassigned_label }}</strong>
                    </p>
                  </div>

                  <template v-else>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 14px;">
                      <div data-testid="custody-kpi-current" style="background-color: var(--color-canvas); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px 12px;">
                        <span style="display: block; font-family: var(--font-body); font-size: 11px; font-weight: 600; color: var(--color-ink-muted); text-transform: uppercase;">Custodio actual</span>
                        <strong style="display: block; font-family: var(--font-display); font-size: 16px; font-weight: 500; color: var(--color-slate); margin-top: 4px;">
                          {{ custodyChain.summary.has_active_custodian ? custodyChain.segments[custodyChain.segments.length - 1].technician_name : 'Sin custodio' }}
                        </strong>
                      </div>
                      <div data-testid="custody-kpi-reassignments" style="background-color: var(--color-canvas); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px 12px;">
                        <span style="display: block; font-family: var(--font-body); font-size: 11px; font-weight: 600; color: var(--color-ink-muted); text-transform: uppercase;">Reasignaciones</span>
                        <strong style="display: block; font-family: var(--font-display); font-size: 20px; font-weight: 500; color: var(--color-slate); margin-top: 4px;">{{ custodyChain.summary.reassignments_count }}</strong>
                      </div>
                      <div data-testid="custody-kpi-custody-time" style="background-color: var(--color-canvas); border: 1px solid var(--color-hairline); border-radius: var(--radius-card); padding: 10px 12px;">
                        <span style="display: block; font-family: var(--font-body); font-size: 11px; font-weight: 600; color: var(--color-ink-muted); text-transform: uppercase;">Tiempo total en custodia</span>
                        <strong style="display: block; font-family: var(--font-display); font-size: 16px; font-weight: 500; color: var(--color-slate); margin-top: 4px;">{{ custodyChain.summary.total_custody_label }}</strong>
                      </div>
                      <div data-testid="custody-kpi-unassigned-time" style="background-color: var(--color-warning-bg); border: 1px solid var(--color-warning-border); border-radius: var(--radius-card); padding: 10px 12px;">
                        <span style="display: block; font-family: var(--font-body); font-size: 11px; font-weight: 600; color: var(--color-warning-text); text-transform: uppercase;">Tiempo en bandeja sin asignar</span>
                        <strong style="display: block; font-family: var(--font-display); font-size: 16px; font-weight: 500; color: var(--color-warning-text); margin-top: 4px;">{{ custodyChain.summary.total_unassigned_label }}</strong>
                      </div>
                    </div>

                    <ul data-testid="custody-timeline" style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px;">
                      <li
                        v-for="(item, index) in custodyChain.timeline_items"
                        :key="index"
                        :data-testid="'custody-item-' + item.item_type.toLowerCase()"
                        :style="item.item_type === 'UNASSIGNED_GAP'
                          ? 'background-color: var(--color-warning-bg); border: 1px solid var(--color-warning-border); border-left: 4px solid var(--color-warning); border-radius: var(--radius-interactive); padding: 10px 12px;'
                          : (item.payload.is_active
                            ? 'background-color: var(--color-surface-card); border: 1px solid var(--color-primary); border-left: 4px solid var(--color-primary); border-radius: var(--radius-interactive); padding: 10px 12px;'
                            : 'background-color: var(--color-canvas); border: 1px solid var(--color-hairline); border-left: 4px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 10px 12px;')"
                      >
                        <template v-if="item.item_type === 'CUSTODY_SEGMENT'">
                          <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;">
                            <strong style="font-family: var(--font-body); font-size: 13px; color: var(--color-slate);">
                              Tramo {{ item.payload.segment_number }} · {{ item.payload.technician_name }}
                              <span v-if="item.payload.technician_code" style="font-family: ui-monospace, monospace; font-size: 11px; color: var(--color-ink-muted);">({{ item.payload.technician_code }})</span>
                            </strong>
                            <span
                              :style="item.payload.is_active
                                ? 'font-family: var(--font-body); font-size: 11px; font-weight: 700; background-color: var(--color-primary); color: var(--color-surface-card); border-radius: var(--radius-interactive); padding: 2px 8px;'
                                : 'font-family: var(--font-body); font-size: 11px; font-weight: 600; background-color: var(--color-canvas); color: var(--color-ink-muted); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive); padding: 2px 8px;'"
                            >
                              {{ item.payload.is_active ? 'Custodio activo' : 'Tramo cerrado' }}
                            </span>
                          </div>
                          <p style="margin: 6px 0 0; font-family: var(--font-body); font-size: 12px; color: var(--color-ink-muted);">
                            Desde {{ formatDateTime(item.payload.assigned_at) }} · {{ item.payload.retention_label }}
                            <span v-if="item.payload.assigned_by_name"> · abierto por {{ item.payload.assigned_by_name }}</span>
                            <span v-if="item.payload.assignment_source_label"> · {{ item.payload.assignment_source_label }}</span>
                          </p>
                          <div v-if="!item.payload.is_active" style="margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--color-hairline);">
                            <p style="margin: 0; font-family: var(--font-body); font-size: 12px; color: var(--color-slate);">
                              <strong>Cierre:</strong> {{ formatDateTime(item.payload.unassigned_at) }}
                              <span v-if="item.payload.unassigned_by_name"> · {{ item.payload.unassigned_by_name }}</span>
                              <span v-if="item.payload.unassignment_reason_label"> · {{ item.payload.unassignment_reason_label }}</span>
                            </p>
                            <p v-if="item.payload.reassignment_reason" style="margin: 4px 0 0; font-family: var(--font-body); font-size: 12px; color: var(--color-ink-secondary); line-height: 1.45;">
                              {{ item.payload.reassignment_reason }}
                            </p>
                          </div>
                        </template>
                        <template v-else>
                          <p style="margin: 0; font-family: var(--font-body); font-size: 12px; font-weight: 600; color: var(--color-warning-text);">
                            <VgIcon name="clock" size="sm" /> {{ item.payload.gap_reason_label }} · {{ item.payload.gap_label }}
                          </p>
                          <p style="margin: 4px 0 0; font-family: var(--font-body); font-size: 12px; color: var(--color-warning-text);">
                            Desde {{ formatDateTime(item.payload.started_at) }}<span v-if="item.payload.ended_at"> hasta {{ formatDateTime(item.payload.ended_at) }}</span>
                          </p>
                        </template>
                      </li>
                    </ul>
                  </template>
                </template>
              </section>
              <!-- 5. Intervención Técnica, Repuestos y Descarte (RF-04) -->
              <section
                class="info-card detail-section"
                data-testid="section-technical-intervention"
                style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card, 8px); padding: 16px 20px; margin-bottom: 16px;"
              >
                <h3 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 16px; font-weight: 500; color: var(--color-ink); margin: 0 0 12px;">
                  <VgIcon name="wrench" size="sm" /> Intervención Técnica
                </h3>

                <!-- Técnico asignado (RF-04.1) -->
                <p v-if="technician.assigned" data-testid="technician-summary" style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 14px; color: var(--color-ink-slate);">
                  <strong>Técnico asignado:</strong> {{ technician.name }}
                  <span v-if="technician.operator_code">({{ technician.operator_code }})</span>
                  <span v-if="technician.assigned_at"> · desde {{ formatDateTime(technician.assigned_at) }}</span>
                  <span v-if="technician.assigned_by_name"> · asignado por {{ technician.assigned_by_name }}</span>
                </p>
                <p v-else data-testid="technician-pending" style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 14px; font-weight: 600; color: var(--color-warning-text);">
                  <VgIcon name="clock" size="sm" /> Pendiente de asignación técnica.
                </p>
                <p v-if="technician.reassignment_reason" style="margin: 0 0 12px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-secondary);">
                  <strong>Motivo de reasignación:</strong> {{ technician.reassignment_reason }}
                </p>

                <!-- Pausa técnica por repuestos (RF-04.2) -->
                <div
                  v-if="pause.is_paused"
                  data-testid="pause-block"
                  style="background-color: var(--color-canvas); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive, 4px); padding: 12px 14px; margin-bottom: 12px;"
                >
                  <!--
                    Site wait pause (Módulo 11, RF-03.2 / RF-04.2): the contractual clock is
                    frozen and the 72-business-hour count decides whether the formal
                    cancellation is offered. The spare-parts pause keeps its own reading.
                  -->
                  <template v-if="pause.is_sla_paused">
                    <h4 :style="{ fontFamily: 'var(--font-display, DM Sans, sans-serif)', fontSize: '14px', fontWeight: '500', color: pausedTokens.color, margin: '0 0 6px' }">
                      <VgIcon name="pause-circle" size="sm" /> Pausa por espera de sede (SLA pausado)
                    </h4>
                    <p v-if="pause.reason_category_label" data-testid="pause-reason-category" style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate);">
                      <strong>Causa tipificada:</strong> {{ pause.reason_category_label }}
                    </p>
                    <p v-if="pause.reason_text" data-testid="pause-reason-text" style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate); line-height: 1.45;">
                      <strong>Justificación del técnico:</strong> {{ pause.reason_text }}
                    </p>
                    <p data-testid="pause-since" style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-secondary);">
                      En pausa desde {{ formatDateTime(pause.paused_at) }}: {{ pausedMinutesLabel }} de espera de sede ({{ accumulatedPauseMinutesLabel }} descontados del cómputo contractual).
                    </p>
                    <p
                      data-testid="pause-sla-recalculated"
                      style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-secondary);"
                    >
                      Objetivo contractual congelado: {{ frozenSlaTargetLabel }} · Fecha SLA recalculada: <strong>{{ recalculatedSlaTargetLabel || 'pendiente de la sede' }}</strong>
                    </p>
                    <!-- Frontera del umbral (RF-04.3): mientras la espera no lo alcance, la
                         acción supervisada no se ofrece y la ficha explica por qué. -->
                    <div
                      v-if="inactivityThresholdPending"
                      data-testid="pause-inactivity-threshold-pending"
                      style="margin: 8px 0 0; background-color: var(--color-warning-bg); border: 1px solid var(--color-warning); border-radius: var(--radius-interactive, 4px); padding: 10px 12px;"
                    >
                      <span style="font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; color: var(--color-warning-text); line-height: 1.45;">
                        <VgIcon name="clock" size="sm" /> La cancelación por inactividad se habilita al superar las {{ inactivityThresholdHours }} horas hábiles de espera de sede (RF-04.3). Mientras tanto, la avería puede reanudarse.
                      </span>
                    </div>
                    <div
                      v-if="isProlongedInactivity"
                      data-testid="pause-prolonged-inactivity"
                      role="alert"
                      style="margin: 8px 0 0; background-color: var(--color-error-bg); border: 1px solid var(--color-error); border-radius: var(--radius-interactive, 4px); padding: 10px 12px;"
                    >
                      <strong style="display: block; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-error-text);">
                        <VgIcon name="alert-triangle" size="sm" /> Espera prolongada de cliente: más de {{ inactivityThresholdHours }} horas hábiles sin respuesta de sede (RF-04.2)
                      </strong>
                      <span style="font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-error-text); line-height: 1.45;">
                        Puede reanudar la avería o cancelarla formalmente con motivo justificado; la máquina quedará fuera de servicio hasta que la sede confirme el acceso (Art. V.1).
                      </span>
                    </div>
                  </template>

                  <template v-else>
                    <h4 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 14px; font-weight: 500; color: var(--color-ink); margin: 0 0 6px;">
                      <VgIcon name="wrench" size="sm" /> Pausa técnica por repuestos
                    </h4>
                  <p v-if="pause.reason" style="margin: 0 0 10px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate); line-height: 1.45;">
                    {{ pause.reason }}
                  </p>
                  <ul v-if="pause.requested_parts.length" style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px;">
                    <li
                      v-for="(part, index) in pause.requested_parts"
                      :key="index"
                      data-testid="requested-part"
                      style="border-top: 1px solid var(--color-hairline); padding-top: 8px;"
                    >
                      <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <span style="font-family: ui-monospace, monospace; font-size: 11px; background-color: var(--color-surface-1); color: var(--color-ink-secondary); border-radius: var(--radius-interactive, 4px); padding: 2px 6px;">
                          {{ part.part_code }}
                        </span>
                        <span style="font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate);">
                          {{ part.description }} × <strong>{{ part.quantity }}</strong>
                        </span>
                        <span v-if="part.is_out_of_catalog" data-testid="out-of-catalog-chip" style="font-family: var(--font-body, Inter, sans-serif); font-size: 11px; font-weight: 600; background-color: var(--color-warning-bg); color: var(--color-warning-text); border: 1px solid var(--color-warning); border-radius: var(--radius-interactive, 4px); padding: 2px 6px;">
                          Fuera de catálogo
                        </span>
                      </div>
                      <p v-if="part.is_out_of_catalog && part.justification" style="margin: 6px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-secondary); line-height: 1.45;">
                        <strong>Justificación técnica:</strong> {{ part.justification }}
                      </p>
                    </li>
                  </ul>
                  <p v-else style="margin: 0; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-muted);">
                    Sin piezas registradas durante la pausa.
                  </p>
                  </template>
                </div>

                <!-- Resolución técnica documentada (RF-04.3) -->
                <div
                  v-if="resolution.is_resolved"
                  data-testid="resolution-block"
                  style="background-color: var(--color-success-bg); border: 1px solid var(--color-success); border-radius: var(--radius-interactive, 4px); padding: 12px 14px; margin-bottom: 12px;"
                >
                  <h4 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 14px; font-weight: 500; color: var(--color-success-text); margin: 0 0 6px;">
                    <VgIcon name="check-circle" size="sm" /> Resolución técnica documentada
                  </h4>
                  <div
                    v-if="resolutionTaxonomyLabel"
                    data-testid="resolution-taxonomy-badge"
                    style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive, 4px); padding: 8px 10px; margin-bottom: 8px; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; color: var(--color-slate); line-height: 1.45;"
                  >
                    {{ resolutionTaxonomyLabel }}
                  </div>
                  <p style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate); line-height: 1.45;">
                    <strong>Diagnóstico:</strong> {{ resolution.diagnosis || 'No registrado' }}
                  </p>
                  <p style="margin: 0 0 10px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate); line-height: 1.45;">
                    <strong>Acción correctiva:</strong> {{ resolution.corrective_action || 'No registrada' }}
                  </p>

                  <div v-if="hasReplacedParts" data-testid="replaced-parts">
                    <p style="margin: 0 0 6px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; font-weight: 600; color: var(--color-ink-slate);">
                      Repuestos sustituidos
                    </p>
                    <ul style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px;">
                      <li
                        v-for="(part, index) in resolution.replaced_parts"
                        :key="index"
                        data-testid="replaced-part"
                        style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-interactive, 4px); padding: 8px 10px;"
                      >
                        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                          <span style="font-family: ui-monospace, monospace; font-size: 11px; background-color: var(--color-surface-1); color: var(--color-ink-secondary); border-radius: var(--radius-interactive, 4px); padding: 2px 6px;">
                            {{ part.part_code }}
                          </span>
                          <span style="font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate);">
                            {{ part.description }} × <strong>{{ part.quantity }}</strong>
                          </span>
                          <span v-if="part.is_out_of_catalog" style="font-family: var(--font-body, Inter, sans-serif); font-size: 11px; font-weight: 600; background-color: var(--color-warning-bg); color: var(--color-warning-text); border: 1px solid var(--color-warning); border-radius: var(--radius-interactive, 4px); padding: 2px 6px;">
                            Fuera de catálogo
                          </span>
                          <span v-if="part.destination_label" style="font-family: var(--font-body, Inter, sans-serif); font-size: 11px; font-weight: 600; background-color: var(--color-info-bg); color: var(--color-info-text); border-radius: var(--radius-interactive, 4px); padding: 2px 6px;">
                            Destino: {{ part.destination_label }}
                          </span>
                        </div>
                        <div style="margin-top: 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-secondary);">
                          Coste unitario congelado: {{ formatCurrency(part.unit_cost_snapshot) }} · Total: {{ formatCurrency(part.total_cost_snapshot) }}
                        </div>
                        <p v-if="part.notes" style="margin: 4px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-secondary); line-height: 1.45;">
                          {{ part.notes }}
                        </p>
                      </li>
                    </ul>
                    <p data-testid="total-parts-cost" style="margin: 8px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate);">
                      <strong>Coste total de materiales:</strong> {{ formatCurrency(resolution.total_parts_cost) }}
                    </p>
                  </div>
                  <p v-else data-testid="no-replaced-parts" style="margin: 0; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-secondary);">
                    Sin sustitución de repuestos (intervención sin coste de material).
                  </p>
                </div>

                <!-- Descarte justificado (RF-04.4) -->
                <div
                  v-if="cancellation.is_cancelled"
                  data-testid="cancellation-block"
                  style="background-color: var(--color-error-bg); border: 1px solid var(--color-error); border-radius: var(--radius-interactive, 4px); padding: 12px 14px; margin-bottom: 12px;"
                >
                  <h4 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 14px; font-weight: 500; color: var(--color-error-text); margin: 0 0 6px;">
                    <VgIcon name="ban" size="sm" /> Descarte justificado
                  </h4>
                  <p style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate);">
                    <strong>Fecha:</strong> {{ formatDateTime(cancellation.cancelled_at) }}
                  </p>
                  <p v-if="cancellation.cancelled_by_name" style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate);">
                    <strong>Autorizado por:</strong> {{ cancellation.cancelled_by_name }}
                  </p>
                  <p style="margin: 0; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate); line-height: 1.45;">
                    <strong>Motivo:</strong> {{ cancellation.reason || 'No registrado' }}
                  </p>
                </div>

                <p v-if="!pause.is_paused && !resolution.is_resolved && !cancellation.is_cancelled" data-testid="intervention-empty" style="margin: 0; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-muted);">
                  Expediente sin intervención técnica registrada todavía.
                </p>
              </section>

              <!-- 6. Bitácora de Comentarios y Notas Técnicas (RF-05) -->
              <section
                class="info-card detail-section"
                data-testid="section-comments"
                style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card, 8px); padding: 16px 20px; margin-bottom: 16px;"
              >
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin: 0 0 12px;">
                  <h3 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 16px; font-weight: 500; color: var(--color-ink); margin: 0;">
                    <VgIcon name="message-square" size="sm" /> Bitácora y Notas de Taller
                  </h3>

                  <!-- Disparador del hilo completo con el recuento total (RF-01.1 / T-COM-16) -->
                  <button
                    type="button"
                    class="vg-btn vg-btn-sm vg-btn-secondary"
                    data-testid="btn-open-comment-thread"
                    :title="'Abrir el hilo de conversación completo (' + commentThreadCount + ' mensajes)'"
                    @click="openCommentThread"
                  >
                    <VgIcon name="message-square" size="sm" /> Hilo completo
                    <span data-testid="comment-thread-count" style="display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 18px; padding: 0 5px; border-radius: var(--radius-interactive, 4px); background-color: var(--color-primary); color: var(--color-surface-card); font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums;">
                      {{ commentThreadCount }}
                    </span>
                  </button>
                </div>

                <!-- Contenedor con scroll propio y acotado (caso límite 8) -->
                <div
                  v-if="commentsView.length"
                  ref="commentsLog"
                  class="comments-scroll-area"
                  data-testid="comments-log"
                  style="max-height: 280px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding-right: 4px; margin-bottom: 12px;"
                >
                  <div
                    v-for="comment in commentsView"
                    :key="comment.id"
                    class="comment-item"
                    data-testid="comment-item"
                    :style="{ backgroundColor: comment.is_internal ? 'var(--color-warning-bg)' : 'var(--color-surface-card)', border: comment.is_internal ? '1px solid var(--color-warning)' : '1px solid var(--color-hairline)', borderRadius: 'var(--radius-interactive, 4px)', padding: '10px 12px' }"
                  >
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px;">
                      <strong style="font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate);">{{ comment.author_name }}</strong>
                      <span style="font-family: var(--font-body, Inter, sans-serif); font-size: 11px; font-weight: 600; background-color: var(--color-surface-1); color: var(--color-ink-secondary); border-radius: var(--radius-interactive, 4px); padding: 2px 6px;">
                        {{ comment.author_label }}
                      </span>
                      <span
                        v-if="comment.is_internal"
                        data-testid="comment-internal-chip"
                        style="font-family: var(--font-body, Inter, sans-serif); font-size: 11px; font-weight: 600; background-color: var(--color-warning-bg); color: var(--color-warning-text); border: 1px solid var(--color-warning); border-radius: var(--radius-interactive, 4px); padding: 2px 6px;"
                      >
                        <VgIcon name="lock" size="sm" /> Nota interna de taller
                      </span>
                      <span style="margin-left: auto; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-muted);">
                        {{ comment.created_at_label }}
                      </span>
                    </div>
                    <p style="margin: 0; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate); line-height: 1.5; white-space: pre-wrap;">
                      {{ comment.comment_text }}
                    </p>
                  </div>
                </div>
                <p v-else data-testid="comments-empty" style="margin: 0 0 12px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-muted);">
                  Sin comentarios registrados todavía.
                </p>

                <!-- Formulario en línea, integrado y sin modales superpuestos (RF-05.3, RNF-06) -->
                <form
                  v-if="canAddComment"
                  class="comment-form-inline"
                  data-testid="comment-form"
                  style="border-top: 1px solid var(--color-hairline); padding-top: 12px;"
                  @submit.prevent="submitComment"
                >
                  <textarea
                    v-model="newCommentText"
                    class="vg-textarea"
                    data-testid="comment-input"
                    aria-label="Escribir comentario o nota técnica"
                    rows="2"
                    placeholder="Escribir comentario o nota técnica..."
                    :disabled="isSubmittingComment"
                    style="width: 100%; box-sizing: border-box; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate); background-color: var(--color-canvas); border: 1px solid var(--color-hairline-soft); border-radius: var(--radius-interactive, 4px); padding: 8px 12px; resize: vertical;"
                  ></textarea>
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 8px;">
                    <label style="display: inline-flex; align-items: center; gap: 6px; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-secondary); cursor: pointer;">
                      <input
                        type="checkbox"
                        v-model="isCommentInternal"
                        data-testid="comment-internal-toggle"
                        :disabled="isSubmittingComment"
                      />
                      Nota interna de taller (confidencial)
                    </label>
                    <button
                      type="submit"
                      class="vg-btn vg-btn-primary"
                      data-testid="comment-submit"
                      :disabled="isSubmittingComment || newCommentText.trim().length < 5"
                    >
                      {{ isSubmittingComment ? 'Enviando…' : 'Enviar Nota' }}
                    </button>
                  </div>
                  <p
                    v-if="commentErrorMessage"
                    data-testid="comment-error"
                    role="alert"
                    style="margin: 8px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-error-text);"
                  >
                    {{ commentErrorMessage }}
                  </p>
                </form>
                <p v-else data-testid="comments-sealed" style="margin: 0; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-muted);">
                  <VgIcon name="lock" size="sm" /> La bitácora está sellada para este estado; el expediente queda en modo consulta.
                </p>
              </section>

              <!-- 7. Expediente de Reintegro Vinculado (RF-06, RNF-05) -->
              <section
                v-if="hasRefund"
                class="info-card detail-section refund-card"
                data-testid="section-refund"
                style="background-color: var(--color-surface-card); border: 1px solid var(--color-hairline); border-radius: var(--radius-card, 8px); padding: 16px 20px; margin-bottom: 16px;"
              >
                <h3 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 16px; font-weight: 500; color: var(--color-ink); margin: 0 0 8px;">
                  <VgIcon name="coins" size="sm" /> Reintegro Económico Vinculado
                </h3>
                <p style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 14px; color: var(--color-ink-slate);">
                  <strong>Importe reclamado:</strong>
                  <span data-testid="refund-amount">{{ formatCurrency(refund.amount) }}</span>
                  <span v-if="refund.compensation_method_label"> · {{ refund.compensation_method_label }}</span>
                </p>
                <p style="margin: 0 0 8px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-secondary);">
                  <strong>Expediente:</strong> {{ refund.claim_code || '—' }} · <strong>Estado:</strong> {{ refund.status_label || '—' }}
                </p>
                <p v-if="refund.contact_phone_masked" data-testid="refund-phone" style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate);">
                  <strong>Teléfono de contacto (enmascarado):</strong> {{ refund.contact_phone_masked }}
                </p>
                <p v-if="refund.iban_masked" data-testid="refund-iban" style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate);">
                  <strong>Cuenta bancaria (enmascarada):</strong> {{ refund.iban_masked }}
                </p>
                <p v-if="refund.technician_finding || refund.cash_custody_action" data-testid="refund-inspection" style="margin: 0 0 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate);">
                  <strong>Inspección del monedero:</strong> {{ refundFindingLabel }}
                  <span v-if="refundCustodyLabel"> · {{ refundCustodyLabel }}</span>
                </p>
                <p v-if="refund.technician_notes" style="margin: 0 0 8px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-secondary); line-height: 1.45;">
                  <strong>Notas de inspección:</strong> {{ refund.technician_notes }}
                </p>
                <a
                  v-if="refund.refund_tab_url"
                  class="vg-link"
                  data-testid="refund-link"
                  :href="refund.refund_tab_url"
                  style="display: inline-block; margin-top: 4px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; font-weight: 600; color: var(--color-primary);"
                >
                  Abrir expediente en la bandeja de Reintegros
                </a>
              </section>

              <!-- 8. Paneles operativos en línea (RF-07.3, RF-07.4, RNF-06) -->
              <div
                v-if="isResolvePanelOpen"
                class="inline-action-panel"
                data-testid="resolve-panel"
                style="background-color: var(--color-surface-card); border: 1px solid var(--color-primary); border-radius: var(--radius-card, 8px); padding: 16px 20px; margin-bottom: 16px;"
              >
                <h4 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 14px; font-weight: 500; color: var(--color-slate); margin: 0 0 6px;">
                  <VgIcon name="file-text" size="sm" /> Resolver Avería desde Coordinación
                </h4>
                <p style="margin: 0 0 12px; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-muted); line-height: 1.45;">
                  El diagnóstico y la acción exigen 20 caracteres reales cada uno. La causa raíz y su solución estandarizada son obligatorias e independientes de esos textos.
                </p>

                <label for="coordinator-resolve-diagnosis" style="display: block; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; color: var(--color-ink-secondary); margin-bottom: 4px;">
                  Diagnóstico real del fallo <span style="color: var(--color-error-text);">*</span>
                </label>
                <textarea
                  id="coordinator-resolve-diagnosis"
                  v-model="resolveDiagnosis"
                  class="vg-textarea"
                  data-testid="resolve-diagnosis"
                  rows="3"
                  placeholder="Describe el fallo observado (mínimo 20 caracteres)..."
                  :disabled="isSubmittingResolve"
                  style="width: 100%; box-sizing: border-box; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-slate); background-color: var(--color-canvas); border: 1px solid var(--color-hairline-soft); border-radius: var(--radius-interactive, 4px); padding: 8px 12px; resize: vertical;"
                ></textarea>
                <span data-testid="resolve-diagnosis-counter" style="display: block; margin: 4px 0 10px; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; color: var(--color-ink-muted);">
                  {{ resolveDiagnosisLength }} / 20 caracteres
                </span>

                <label for="coordinator-resolve-action" style="display: block; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; color: var(--color-ink-secondary); margin-bottom: 4px;">
                  Acción técnica correctiva <span style="color: var(--color-error-text);">*</span>
                </label>
                <textarea
                  id="coordinator-resolve-action"
                  v-model="resolveAction"
                  class="vg-textarea"
                  data-testid="resolve-action"
                  rows="3"
                  placeholder="Describe la reparación aplicada (mínimo 20 caracteres)..."
                  :disabled="isSubmittingResolve"
                  style="width: 100%; box-sizing: border-box; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-slate); background-color: var(--color-canvas); border: 1px solid var(--color-hairline-soft); border-radius: var(--radius-interactive, 4px); padding: 8px 12px; resize: vertical;"
                ></textarea>
                <span data-testid="resolve-action-counter" style="display: block; margin: 4px 0 10px; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; color: var(--color-ink-muted);">
                  {{ resolveActionLength }} / 20 caracteres
                </span>

                <label for="coordinator-resolve-root-cause" style="display: block; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; color: var(--color-ink-secondary); margin-bottom: 4px;">
                  Causa raíz <span style="color: var(--color-error-text);">*</span>
                </label>
                <select
                  id="coordinator-resolve-root-cause"
                  class="vg-select"
                  data-testid="coordinator-resolve-root-cause-select"
                  :value="selectedRootCauseId ?? ''"
                  :disabled="isSubmittingResolve || isLoadingRootCauseCatalog || resolveVisibleRootCauses.length === 0"
                  style="width: 100%; min-height: 44px; margin-bottom: 8px;"
                  @change="handleResolveRootCauseChange"
                >
                  <option value="">Selecciona una causa raíz</option>
                  <option v-for="cause in resolveVisibleRootCauses" :key="cause.id" :value="cause.id">
                    {{ formatRootCauseOption(cause) }}
                  </option>
                </select>

                <label for="coordinator-resolve-standard-solution" style="display: block; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; color: var(--color-ink-secondary); margin-bottom: 4px;">
                  Solución estandarizada <span style="color: var(--color-error-text);">*</span>
                </label>
                <select
                  id="coordinator-resolve-standard-solution"
                  class="vg-select"
                  data-testid="coordinator-resolve-standard-solution-select"
                  :value="selectedStandardSolutionId ?? ''"
                  :disabled="isSubmittingResolve || resolveAvailableSolutions.length === 0"
                  style="width: 100%; min-height: 44px; margin-bottom: 8px;"
                  @change="handleResolveSolutionChange"
                >
                  <option value="">Selecciona una solución</option>
                  <option v-for="solution in resolveAvailableSolutions" :key="solution.id" :value="solution.id">
                    {{ formatStandardSolutionOption(solution) }}
                  </option>
                </select>

                <label style="display: flex; align-items: center; gap: 8px; min-height: 44px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-secondary); cursor: pointer;">
                  <input
                    type="checkbox"
                    v-model="showAllRootCauseCategories"
                    :disabled="isSubmittingResolve || isLoadingRootCauseCatalog"
                    style="width: 18px; height: 18px;"
                  >
                  Mostrar todas las categorías
                </label>

                <p v-if="isLoadingRootCauseCatalog" role="status" style="margin: 6px 0; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-muted);">
                  Cargando catálogo de causas raíz...
                </p>
                <p v-else-if="rootCauseCatalogError" role="alert" data-testid="resolve-catalog-error" style="margin: 6px 0; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-error-text);">
                  {{ rootCauseCatalogError }}
                </p>
                <p v-if="resolveTaxonomyPreview" data-testid="resolve-taxonomy-preview" style="margin: 4px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; color: var(--color-slate);">
                  {{ resolveTaxonomyPreview }}
                </p>
                <p v-if="resolveErrorMessage" data-testid="resolve-error" role="alert" style="margin: 8px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-error-text);">
                  {{ resolveErrorMessage }}
                </p>

                <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px;">
                  <button
                    type="button"
                    class="vg-btn vg-btn-secondary"
                    data-testid="resolve-dismiss"
                    :disabled="isSubmittingResolve"
                    @click="closeResolvePanel"
                  >
                    Volver
                  </button>
                  <button
                    type="button"
                    class="vg-btn vg-btn-primary"
                    data-testid="resolve-confirm"
                    :disabled="isSubmittingResolve || isLoadingRootCauseCatalog || !isResolveFormValid"
                    @click="submitManualResolution"
                  >
                    {{ isSubmittingResolve ? 'Resolviendo…' : 'Confirmar Resolución' }}
                  </button>
                </div>
              </div>

              <div
                v-if="isAssignPanelOpen"
                class="inline-action-panel"
                data-testid="assign-panel"
                style="background-color: var(--color-surface-card); border: 1px solid var(--color-primary); border-radius: var(--radius-card, 8px); padding: 16px 20px; margin-bottom: 16px;"
              >
                <h4 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 14px; font-weight: 500; color: var(--color-ink); margin: 0 0 10px;">
                  <VgIcon :name="isReassign ? 'refresh-cw' : 'user'" size="sm" /> {{ isReassign ? 'Reasignar Técnico' : 'Asignar Técnico' }}
                </h4>
                <AssignSuggestionPanel
                  v-if="!isReassign"
                  :suggestions="assignmentSuggestions"
                  :is-loading="isLoadingSuggestions"
                  :error="suggestionsError"
                  :selected-technician-id="selectedTechnicianId"
                  :busy="isSubmittingAssign"
                  @select="applyDetailSuggestedTechnician"
                />
                <label for="assign-technician-select" style="display: block; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; color: var(--color-ink-secondary); margin-bottom: 4px;">
                  {{ isReassign ? 'Nuevo técnico responsable' : 'Técnico de ruta activo' }}
                </label>
                <select
                  id="assign-technician-select"
                  v-model="selectedTechnicianId"
                  class="vg-select"
                  data-testid="assign-technician-select"
                  :disabled="isSubmittingAssign || isLoadingTechnicians"
                  style="width: 100%; max-width: 420px; box-sizing: border-box; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate); background-color: var(--color-canvas); border: 1px solid var(--color-hairline-soft); border-radius: var(--radius-interactive, 4px); padding: 8px 12px;"
                  @change="markDetailTechnicianChosen"
                >
                  <option :value="null">Selecciona un técnico…</option>
                  <option v-for="technician in reassignableTechnicians" :key="technician.id" :value="technician.id">
                    {{ technician.name }} ({{ technician.active_assigned_incidents_count }} avisos activos)
                  </option>
                </select>
                <p v-if="isLoadingTechnicians" style="margin: 6px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-ink-muted);">
                  Cargando técnicos activos…
                </p>
                <p v-if="techniciansErrorMessage" data-testid="assign-technicians-error" style="margin: 6px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-error-text);">
                  {{ techniciansErrorMessage }}
                </p>
                <p v-if="isReassign && reassignableTechnicians.length === 0" data-testid="assign-no-alternatives" style="margin: 6px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; color: var(--color-warning-text);">
                  No hay otro técnico activo disponible para reasignar este aviso.
                </p>
                <div v-if="isReassign" style="margin-top: 12px;">
                  <label for="assign-reason-input" style="display: block; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; color: var(--color-ink-secondary); margin-bottom: 4px;">
                    Motivo obligatorio de la reasignación
                  </label>
                  <textarea
                    id="assign-reason-input"
                    v-model="reassignReason"
                    class="vg-textarea"
                    data-testid="assign-reason"
                    rows="3"
                    placeholder="Explica por qué cambia el técnico responsable (mínimo 10 caracteres)..."
                    :disabled="isSubmittingAssign"
                    style="width: 100%; box-sizing: border-box; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate); background-color: var(--color-canvas); border: 1px solid var(--color-hairline-soft); border-radius: var(--radius-interactive, 4px); padding: 8px 12px; resize: vertical;"
                  ></textarea>
                  <span
                    data-testid="assign-reason-counter"
                    :style="{ fontFamily: 'var(--font-body, Inter, sans-serif)', fontSize: '12px', fontWeight: '600', color: isReassignReasonValid ? 'var(--color-success-text)' : 'var(--color-ink-muted)' }"
                  >
                    {{ reassignReasonCounterLabel }}
                  </span>
                </div>
                <div v-if="detailRequiresOverrideJustification" data-testid="detail-assign-override-block" style="background-color: var(--color-error-bg); border: 1px solid var(--color-error-border); border-radius: var(--radius-interactive, 4px); padding: 12px 14px; margin-top: 12px;">
                  <label for="detail-assign-override-justification" style="display: block; font-family: var(--font-body, Inter, sans-serif); font-size: 12px; font-weight: 600; color: var(--color-error-text); margin-bottom: 4px;">
                    Justificación obligatoria de descarte sanitario (mínimo 20 caracteres) <span style="color: var(--color-error);">*</span>
                  </label>
                  <textarea
                    id="detail-assign-override-justification"
                    v-model="assignOverrideJustification"
                    class="vg-textarea"
                    data-testid="detail-assign-override-justification"
                    rows="2"
                    placeholder="Ej: El titular de zona está próximo y ya conocía esta máquina..."
                    required
                    :disabled="isSubmittingAssign"
                    style="width: 100%; box-sizing: border-box; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate); background-color: var(--color-canvas); border: 1px solid var(--color-hairline-soft); border-radius: var(--radius-interactive, 4px); padding: 8px 12px; resize: vertical;"
                  ></textarea>
                </div>
                <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px;">
                  <button
                    type="button"
                    class="vg-btn vg-btn-secondary"
                    data-testid="assign-dismiss"
                    :disabled="isSubmittingAssign"
                    @click="closeAssignPanel"
                  >
                    Volver
                  </button>
                  <button
                    type="button"
                    class="vg-btn vg-btn-primary"
                    data-testid="assign-confirm"
                    :disabled="isSubmittingAssign || !selectedTechnicianId || !isReassignReasonValid"
                    @click="confirmAssign"
                  >
                    {{ isSubmittingAssign ? (isReassign ? 'Reasignando…' : 'Asignando…') : (isReassign ? 'Confirmar Reasignación' : 'Confirmar Asignación') }}
                  </button>
                </div>
                <p v-if="assignErrorMessage" data-testid="assign-error" role="alert" style="margin: 8px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-error-text);">
                  {{ assignErrorMessage }}
                </p>
              </div>

              <div
                v-if="isCancelPanelOpen"
                class="inline-action-panel panel-danger"
                data-testid="cancel-panel"
                style="background-color: var(--color-surface-card); border: 1px solid var(--color-error); border-radius: var(--radius-card, 8px); padding: 16px 20px; margin-bottom: 16px;"
              >
                <h4 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 14px; font-weight: 500; color: var(--color-error-text); margin: 0 0 10px;">
                  <VgIcon name="ban" size="sm" /> Descartar Incidencia (Cancelación Justificada)
                </h4>
                <textarea
                  v-model="cancelReason"
                  class="vg-textarea"
                  data-testid="cancel-reason"
                  rows="3"
                  placeholder="Motivo del descarte (mínimo 20 caracteres)..."
                  :disabled="isSubmittingCancel"
                  style="width: 100%; box-sizing: border-box; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate); background-color: var(--color-canvas); border: 1px solid var(--color-hairline-soft); border-radius: var(--radius-interactive, 4px); padding: 8px 12px; resize: vertical;"
                ></textarea>
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 6px; flex-wrap: wrap;">
                  <span
                    data-testid="cancel-counter"
                    :style="{ fontFamily: 'var(--font-body, Inter, sans-serif)', fontSize: '12px', fontWeight: '600', color: isCancelReasonValid ? 'var(--color-success-text)' : 'var(--color-ink-muted)' }"
                  >
                    {{ cancelReasonLength }} / 20 caracteres
                  </span>
                  <div style="display: flex; gap: 8px;">
                    <button
                      type="button"
                      class="vg-btn vg-btn-secondary"
                      data-testid="cancel-dismiss"
                      :disabled="isSubmittingCancel"
                      @click="closeCancelPanel"
                    >
                      Volver
                    </button>
                    <button
                      type="button"
                      class="vg-btn vg-btn-danger"
                      data-testid="cancel-confirm"
                      :disabled="!isCancelReasonValid || isSubmittingCancel"
                      @click="confirmCancel"
                    >
                      {{ isSubmittingCancel ? 'Descartando…' : 'Confirmar Descarte' }}
                    </button>
                  </div>
                </div>
                <p v-if="cancelErrorMessage" data-testid="cancel-error" role="alert" style="margin: 8px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-error-text);">
                  {{ cancelErrorMessage }}
                </p>
              </div>

              <!--
                Panel de cancelación formal por inactividad de sede (RF-04.3 a RF-04.5,
                Art. V.1): es la única cancelación que además bloquea la máquina por falta
                de acceso y desvincula el reintegro, así que vive en su propio panel.
              -->
              <div
                v-if="isInactivityPanelOpen"
                class="inline-action-panel panel-danger"
                data-testid="inactivity-panel"
                style="border: 1px solid var(--color-error); border-radius: var(--radius-card, 8px); padding: 16px 20px; margin-bottom: 16px;"
              >
                <h4 style="font-family: var(--font-display, 'DM Sans', sans-serif); font-size: 14px; font-weight: 500; color: var(--color-error-text); margin: 0 0 10px;">
                  <VgIcon name="ban" size="sm" /> Cancelar por Inactividad de Sede (más de {{ inactivityThresholdHours }} h hábiles)
                </h4>
                <p style="margin: 0 0 10px; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-secondary); line-height: 1.45;">
                  La avería pasa a <strong>CANCELADA</strong>, la máquina queda <strong>fuera de servicio (bloqueada por acceso)</strong> y el reintegro vinculado se desvincula para liquidación central. El motivo justificado queda sellado en el historial inmutable (Art. III).
                </p>
                <textarea
                  v-model="inactivityReason"
                  class="vg-textarea"
                  data-testid="inactivity-reason"
                  rows="3"
                  placeholder="Motivo de la cancelación por inactividad (mínimo 20 caracteres)..."
                  :disabled="isSubmittingInactivity"
                  style="width: 100%; box-sizing: border-box; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-ink-slate); background-color: var(--color-canvas); border: 1px solid var(--color-hairline-soft); border-radius: var(--radius-interactive, 4px); padding: 8px 12px; resize: vertical;"
                ></textarea>
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 6px; flex-wrap: wrap;">
                  <span
                    data-testid="inactivity-counter"
                    :style="{ fontFamily: 'var(--font-body, Inter, sans-serif)', fontSize: '12px', fontWeight: '600', color: isInactivityReasonValid ? 'var(--color-success-text)' : 'var(--color-ink-muted)' }"
                  >
                    {{ inactivityReasonLength }} / 20 caracteres
                  </span>
                  <div style="display: flex; gap: 8px;">
                    <button
                      type="button"
                      class="vg-btn vg-btn-secondary"
                      data-testid="inactivity-dismiss"
                      :disabled="isSubmittingInactivity"
                      @click="closeInactivityPanel"
                    >
                      Volver
                    </button>
                    <button
                      type="button"
                      class="vg-btn vg-btn-danger"
                      data-testid="inactivity-confirm"
                      :disabled="!isInactivityReasonValid || isSubmittingInactivity"
                      @click="confirmInactivityCancellation"
                    >
                      {{ isSubmittingInactivity ? 'Cancelando…' : 'Confirmar Cancelación por Inactividad' }}
                    </button>
                  </div>
                </div>
                <p v-if="inactivityErrorMessage" data-testid="inactivity-error" role="alert" style="margin: 8px 0 0; font-family: var(--font-body, Inter, sans-serif); font-size: 13px; color: var(--color-error-text);">
                  {{ inactivityErrorMessage }}
                </p>
              </div>

              <!-- Visor Integrado de Evidencia Gráfica (RNF-06: sin modales superpuestos) -->
              <div
                v-if="photoZoomOpen"
                class="photo-zoom-overlay"
                data-testid="photo-zoom"
                style="position: absolute; inset: 0; z-index: 5; display: flex; align-items: center; justify-content: center; padding: 24px; background-color: rgba(0, 0, 0, 0.75);"
                @click.self="closePhotoZoom"
              >
                <img
                  :src="incident.photo_url"
                  alt="Evidencia gráfica ampliada"
                  data-testid="photo-zoom-image"
                  style="max-width: 100%; max-height: 100%; object-fit: contain; border-radius: var(--radius-card, 8px);"
                />
                <button
                  type="button"
                  class="vg-btn vg-btn-secondary"
                  data-testid="photo-zoom-close"
                  style="position: absolute; top: 12px; right: 12px;"
                  @click="closePhotoZoom"
                >
                  <VgIcon name="x" size="sm" /> Cerrar vista
                </button>
              </div>
            </template>

            <p
              v-else
              class="detail-feedback"
              data-testid="incident-detail-empty"
              style="padding: 48px 20px; text-align: center; font-family: var(--font-body, Inter, sans-serif); font-size: 14px; color: var(--color-ink-muted);"
            >
              Seleccione un aviso de la bandeja para inspeccionar su expediente.
            </p>
          </main>

          <!-- PIE DE ACCIONES FIJO (RNF-03) -->
          <footer
            class="modal-footer incident-detail-footer"
            data-testid="incident-detail-footer"
            style="flex: 0 0 auto; background-color: var(--color-surface-card); justify-content: space-between; gap: 12px; flex-wrap: wrap;"
          >
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <span
                v-if="pauseActionErrorMessage"
                data-testid="pause-action-error"
                role="alert"
                :style="{ fontFamily: 'var(--font-body, Inter, sans-serif)', fontSize: '12px', fontWeight: '600', color: 'var(--color-error-text)' }"
              >
                {{ pauseActionErrorMessage }}
              </span>
              <!-- Supervised actions of the frozen clock (Módulo 11, RF-06.2 / RF-04.3) -->
              <button
                v-if="canResumePause"
                type="button"
                class="vg-btn vg-btn-primary"
                data-testid="incident-detail-resume-pause-trigger"
                :disabled="isSubmittingResume"
                @click="confirmResumePause"
              >
                <VgIcon name="play" v-if="!isSubmittingResume" size="sm" /> {{ isSubmittingResume ? 'Reanudando…' : 'Reanudar Intervención' }}
              </button>
              <button
                v-if="canCancelInactivity && !isInactivityPanelOpen"
                type="button"
                class="vg-btn vg-btn-danger"
                data-testid="incident-detail-cancel-inactivity-trigger"
                @click="openInactivityPanel"
              >
                Cancelar por Inactividad de Sede
              </button>
              <button
                v-if="canResolveManually && !isResolvePanelOpen"
                type="button"
                class="vg-btn vg-btn-primary"
                data-testid="incident-detail-resolve-trigger"
                @click="openResolvePanel"
              >
                Resolver Avería
              </button>
              <button
                v-if="canAssign && !isAssignPanelOpen"
                type="button"
                class="vg-btn vg-btn-primary"
                data-testid="incident-detail-assign-trigger"
                @click="openAssignPanel"
              >
                Asignar Técnico
              </button>
              <button
                v-if="canCancel && !isCancelPanelOpen"
                type="button"
                class="vg-btn vg-btn-danger"
                data-testid="incident-detail-cancel-trigger"
                @click="openCancelPanel"
              >
                Descartar Incidencia
              </button>
              <button
                v-if="canReassign && !isAssignPanelOpen"
                type="button"
                class="vg-btn vg-btn-primary"
                data-testid="incident-detail-reassign-trigger"
                @click="openAssignPanel"
              >
                Reasignar Técnico
              </button>
            </div>
            <button
              type="button"
              class="vg-btn vg-btn-secondary"
              data-testid="incident-detail-footer-close"
              @click="requestClose"
            >
              Cerrar
            </button>
          </footer>
        </div>

        <ServiceSheetModal
          v-model="showServiceSheetModal"
          :incident-id="incident?.id || incidentId"
          audience="coordinator"
        />
      </div>
    </Teleport>
  `
};

export default CoordinatorIncidentDetailModal;
