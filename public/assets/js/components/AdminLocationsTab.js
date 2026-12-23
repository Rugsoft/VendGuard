/**
 * VendGuard - AdminLocationsTab Component (AdminLocationsTab.js)
 * 
 * Componente Vue 3 ESM para la Gestión y Administración Integral de Sedes Clientes (RF-01, RNF-05).
 * 
 * Características:
 * 1. Tabla interactiva de sedes con filtros por estado ('active', 'inactive', 'all') y búsqueda en tiempo real.
 * 2. Visualización clara de métricas de sede: conteo de máquinas activas y totales instaladas.
 * 3. Modal de Alta de Sede con código de sede inmutable en mayúsculas y validación estricta de teléfono.
 * 4. Modal de Edición de datos descriptivos de sede (nombre, dirección, persona y teléfono de contacto).
 * 5. Diálogo modal interactivo de confirmación de baja lógica con advertencia y bloqueo ante máquinas activas (EARS 1.4).
 * 6. Reactivación directa de sedes inactivas con actualización reactiva instantánea.
 * 7. Geocodificación asistida de la dirección (servicio abierto estándar) con previsualización
 *    de confirmación de coordenadas antes de guardar (RF-MAP-01).
 * 8. Clave de centro (S-4): el alta y la reemisión la muestran una sola vez para su entrega
 *    en mano, y la tabla marca las sedes «pendiente de entrega» (sin clave emitida).
 * 9. Herencia territorial visible (Módulo 17, RF-03.4): la tabla pinta la zona operativa de
 *    cada sede con su color corporativo y marca con la insignia «Sin Zona Asignada» los
 *    centros cuyo código postal no resuelve ninguna zona activa.
 * 10. Excepción manual de zona (RF-03.2 / RF-03.3): la edición permite forzar la zona de la
 *    sede o restablecer la herencia por código postal, y el cambio se aplica tras guardar
 *    los datos descriptivos.
 * 
 * Dogma Vanilla: Vue 3 Options API en módulos ESM nativos sin dependencias npm externas.
 */

import { api } from '../api.js';
import { VgIcon } from './VgIcon.js';

export const AdminLocationsTab = {
  name: 'AdminLocationsTab',
  components: { VgIcon },
  data() {
    return {
      locations: [],
      isLoading: false,
      errorMessage: '',
      successMessage: '',
      filterStatus: 'all', // 'all' | 'active' | 'inactive'
      searchQuery: '',

      // Catálogo territorial (Módulo 17): id → nombre y color de cada zona activa.
      zones: [],
      zonesError: '',

      // Modal Alta
      showCreateModal: false,
      createForm: {
        site_code: '',
        name: '',
        address: '',
        postal_code: '',
        contact_name: '',
        contact_phone: '',
        contact_email: '',
        latitude: '',
        longitude: '',
        sla_tier: 'STANDARD'
      },
      createErrors: {},
      isSubmittingCreate: false,

      // Modal Edición
      showEditModal: false,
      editForm: {
        id: null,
        site_code: '',
        name: '',
        address: '',
        postal_code: '',
        contact_name: '',
        contact_phone: '',
        contact_email: '',
        latitude: '',
        longitude: '',
        sla_tier: 'STANDARD',
        // '' = heredar del CP, 'none' = sin zona forzada, '<id>' = forzada a esa zona
        zone_selection: ''
      },
      // Situación territorial al abrir la edición, para no repetir una excepción
      // que el coordinador no ha cambiado.
      editOriginalZone: { zone_id: null, is_manual_override: false },
      editErrors: {},
      isSubmittingEdit: false,

      // Modal Confirmación Baja Lógica
      showDeactivateModal: false,
      locationToDeactivate: null,
      deactivateWarning: '',
      isSubmittingDeactivate: false,

      // Estado de reactivación en curso
      isReactivatingId: null,

      // Clave de centro (S-4): mostrada una sola vez tras emitir o reemitir
      showAccessCodeModal: false,
      accessCodeSite: '',
      issuedAccessCode: '',
      accessCodeAction: '', // 'issued' | 'reissued'

      // Modal de confirmación de reemisión de clave
      showReissueModal: false,
      locationToReissue: null,
      isSubmittingReissue: false,

      // Geocodificación asistida (RF-MAP-01)
      isGeocodingCreate: false,
      createSuggestion: null,
      isGeocodingEdit: false,
      editSuggestion: null
    };
  },
  computed: {
    /**
     * Filtra la lista de sedes en memoria si es necesario o sirve como respaldo local.
     */
    filteredLocations() {
      return this.locations.filter(loc => {
        // Filtro por estado
        if (this.filterStatus === 'active' && !loc.is_active) {
          return false;
        }
        if (this.filterStatus === 'inactive' && loc.is_active) {
          return false;
        }

        // Filtro por búsqueda
        if (this.searchQuery.trim()) {
          const q = this.searchQuery.trim().toLowerCase();
          const matchCode = (loc.site_code || '').toLowerCase().includes(q);
          const matchName = (loc.name || '').toLowerCase().includes(q);
          const matchAddress = (loc.address || '').toLowerCase().includes(q);
          const matchContact = (loc.contact_name || '').toLowerCase().includes(q);
          const matchPhone = (loc.contact_phone || '').toLowerCase().includes(q);

          if (!matchCode && !matchName && !matchAddress && !matchContact && !matchPhone) {
            return false;
          }
        }

        return true;
      });
    },

    /**
     * Comprueba si la sede a desactivar puede ser dada de baja (bloqueada si tiene máquinas activas).
     */
    canConfirmDeactivate() {
      if (!this.locationToDeactivate) return false;
      const activeCount = Number(this.locationToDeactivate.active_machines_count || this.locationToDeactivate.machine_count || 0);
      return activeCount === 0;
    },

    /**
     * Resumen de contadores de sedes para visualización rápida.
     */
    summaryMetrics() {
      const total = this.locations.length;
      const active = this.locations.filter(l => l.is_active).length;
      const inactive = total - active;
      const totalMachines = this.locations.reduce((acc, l) => acc + Number(l.active_machines_count || l.machine_count || 0), 0);
      return { total, active, inactive, totalMachines };
    }
  },
  mounted() {
    this.loadLocations();
    this.loadZones();
  },
  methods: {
    /**
     * Carga el listado de sedes desde el backend administrativo (RF-01).
     */
    /**
     * Carga el catálogo territorial para poder pintar la zona de cada sede y ofrecer
     * la excepción manual (Módulo 17, RF-03.4 y RF-03.2).
     *
     * Un fallo del catálogo no puede tumbar el panel de sedes: se declara y la tabla
     * sigue mostrando las sedes, con la insignia de «Sin Zona Asignada» como verdad
     * visible de lo que no se pudo resolver.
     */
    async loadZones() {
      try {
        const res = await (api.coordinator && api.coordinator.getZones
          ? api.coordinator.getZones()
          : api.get('/coordinator/zones'));
        const payload = res && res.data !== undefined ? res.data : res;
        const zones = Array.isArray(payload) ? payload : (payload && Array.isArray(payload.zones) ? payload.zones : []);

        this.zones = zones.filter(zone => zone && zone.is_active !== false);
        this.zonesError = '';
      } catch (err) {
        this.zones = [];
        this.zonesError = err.message || 'No se pudo cargar el catálogo territorial de zonas.';
      }
    },

    /** Zona operativa viva de una sede, o `null` cuando no tiene demarcación. */
    locationZone(location) {
      if (!location || location.zone_id === null || location.zone_id === undefined || location.zone_id === '') {
        return null;
      }

      return this.zones.find(zone => Number(zone.id) === Number(location.zone_id)) || null;
    },

    /** Etiqueta de la insignia territorial de la sede (RF-03.4). */
    locationZoneLabel(location) {
      const zone = this.locationZone(location);

      return zone ? zone.name : 'Sin Zona Asignada';
    },

    /** Color corporativo de la demarcación, si el catálogo lo declara. */
    locationZoneColor(location) {
      const zone = this.locationZone(location);

      return zone && zone.color_hex ? zone.color_hex : null;
    },

    async loadLocations() {
      this.isLoading = true;
      this.errorMessage = '';

      try {
        const params = {};
        if (this.filterStatus !== 'all') {
          params.status = this.filterStatus;
        }
        if (this.searchQuery.trim()) {
          params.search = this.searchQuery.trim();
        }

        const res = await (api.admin ? api.admin.getLocations(params) : api.get('/coordinator/locations', { params }));
        this.locations = res.data || res || [];
      } catch (err) {
        this.errorMessage = err.message || 'Error al cargar las sedes administrativas.';
      } finally {
        this.isLoading = false;
      }
    },

    /**
     * Valida el formato del código de sede (Mayúsculas, guiones, alfanumérico).
     */
    validateSiteCode(code) {
      if (!code || !code.trim()) {
        return 'El código de sede es obligatorio.';
      }
      const clean = code.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{3,32}$/.test(clean)) {
        return 'El código debe tener entre 3 y 32 caracteres (letras, números y guiones).';
      }
      return null;
    },

    /**
     * Valida el correo oficial de la sede (RF-02.1).
     *
     * Es obligatorio y no una comodidad: es el destinatario de todos los avisos del
     * centro (apertura, bloqueo de acceso, cuarentena sanitaria, resolución y
     * cancelación). Una sede sin buzón válido se quedaría muda ante el servicio.
     *
     * @param {string} email
     * @returns {string|null} Mensaje de error, o null si es válido.
     */
    validateEmail(email) {
      const clean = String(email || '').trim();
      if (clean === '') {
        return 'El correo electrónico oficial de la sede es obligatorio.';
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
        return 'Introduzca una dirección de correo electrónico válida.';
      }
      return null;
    },

    /**
     * Valida formato de teléfono de 9 dígitos en España.
     */
    validatePhone(phone) {
      if (!phone || !phone.trim()) return null;
      const clean = phone.trim().replace(/\s+/g, '');
      if (!/^[6789]\d{8}$/.test(clean)) {
        return 'El teléfono debe contener 9 dígitos y comenzar por 6, 7, 8 o 9.';
      }
      return null;
    },

    /**
     * Valida el código postal de la sede (Resolución QA 7, Módulo 17).
     *
     * Es obligatorio y de cinco dígitos exactos: es la llave con la que la sede hereda
     * su zona operativa. Sin él, la sede queda fuera de todo cuadrante y el triaje no
     * puede recomendar a nadie por afinidad territorial.
     */
    validatePostalCode(postalCode) {
      const clean = String(postalCode ?? '').trim();
      if (clean === '') {
        return 'El código postal de la sede es obligatorio.';
      }
      if (!/^\d{5}$/.test(clean)) {
        return 'El código postal debe tener exactamente cinco dígitos.';
      }
      return null;
    },

    validateCoordinates(latitude, longitude) {
      if (latitude === '' || longitude === '' || !Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude))) {
        return 'La latitud y la longitud son obligatorias y deben ser numéricas.';
      }
      const lat = Number(latitude);
      const lng = Number(longitude);
      if (lat < 27 || lat > 44.5 || lng < -18.5 || lng > 5 || (lat === 0 && lng === 0)) {
        return 'Las coordenadas deben estar dentro del territorio operativo permitido.';
      }
      return null;
    },

    /**
     * Solicita al servicio abierto estándar de geocodificación las coordenadas de la
     * dirección introducida y propone el resultado en una previsualización de
     * confirmación (RF-MAP-01), permitiendo siempre la corrección manual.
     */
    async geocodeAddress(scope) {
      const form = scope === 'create' ? this.createForm : this.editForm;
      const errors = scope === 'create' ? this.createErrors : this.editErrors;
      const address = (form.address || '').trim();

      if (!address) {
        errors.geocode = 'Introduce la dirección completa antes de geocodificar.';
        return;
      }
      delete errors.geocode;

      if (scope === 'create') {
        this.isGeocodingCreate = true;
      } else {
        this.isGeocodingEdit = true;
      }

      try {
        const queryUrl = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=es&q='
          + encodeURIComponent(address);
        const response = await fetch(queryUrl, { headers: { Accept: 'application/json' } });
        if (!response.ok) {
          throw new Error('Geocoding request failed.');
        }
        const results = await response.json();
        const firstResult = Array.isArray(results) ? results[0] : null;
        const latitude = firstResult ? Number(firstResult.lat) : NaN;
        const longitude = firstResult ? Number(firstResult.lon) : NaN;
        if (!firstResult || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          throw new Error('No geocoding result found.');
        }
        if (this.validateCoordinates(latitude, longitude) !== null) {
          throw new Error('OUT_OF_TERRITORY');
        }

        const suggestion = {
          latitude,
          longitude,
          label: firstResult.display_name || address
        };
        if (scope === 'create') {
          this.createSuggestion = suggestion;
        } else {
          this.editSuggestion = suggestion;
        }
      } catch (err) {
        errors.geocode = err && err.message === 'OUT_OF_TERRITORY'
          ? 'La dirección geocodificada queda fuera del territorio operativo permitido; revísela e introduzca las coordenadas manualmente.'
          : 'No se ha podido geocodificar la dirección. Revísela e introduzca las coordenadas manualmente.';
      } finally {
        if (scope === 'create') {
          this.isGeocodingCreate = false;
        } else {
          this.isGeocodingEdit = false;
        }
      }
    },

    /**
     * Confirma la previsualización cargando las coordenadas sugeridas en el
     * formulario, donde el coordinador puede ajustarlas manualmente.
     */
    applyGeocodeSuggestion(scope) {
      const suggestion = scope === 'create' ? this.createSuggestion : this.editSuggestion;
      if (!suggestion) return;

      if (scope === 'create') {
        this.createForm.latitude = String(suggestion.latitude);
        this.createForm.longitude = String(suggestion.longitude);
        this.createSuggestion = null;
        delete this.createErrors.coordinates;
      } else {
        this.editForm.latitude = String(suggestion.latitude);
        this.editForm.longitude = String(suggestion.longitude);
        this.editSuggestion = null;
        delete this.editErrors.coordinates;
      }
    },

    /**
     * Descarta la sugerencia pendiente sin alterar los campos del formulario.
     */
    dismissGeocodeSuggestion(scope) {
      if (scope === 'create') {
        this.createSuggestion = null;
      } else {
        this.editSuggestion = null;
      }
    },

    /**
     * Abre el modal de alta de nueva sede.
     */
    openCreateModal() {
      this.createForm = {
        site_code: '',
        name: '',
        address: '',
        postal_code: '',
        contact_name: '',
        contact_phone: '',
        contact_email: '',
        latitude: '',
        longitude: '',
        sla_tier: 'STANDARD'
      };
      this.createErrors = {};
      this.createSuggestion = null;
      this.isGeocodingCreate = false;
      this.showCreateModal = true;
    },

    /**
     * Cierra el modal de alta.
     */
    closeCreateModal() {
      this.showCreateModal = false;
      this.createErrors = {};
    },

    /**
     * Envía la solicitud de alta de sede.
     */
    async submitCreate() {
      this.createErrors = {};

      const codeError = this.validateSiteCode(this.createForm.site_code);
      if (codeError) this.createErrors.site_code = codeError;

      if (!this.createForm.name || !this.createForm.name.trim()) {
        this.createErrors.name = 'El nombre de la sede es obligatorio.';
      }
      if (!this.createForm.address || !this.createForm.address.trim()) {
        this.createErrors.address = 'La dirección de la sede es obligatoria.';
      }

      const postalCodeError = this.validatePostalCode(this.createForm.postal_code);
      if (postalCodeError) this.createErrors.postal_code = postalCodeError;

      const phoneError = this.validatePhone(this.createForm.contact_phone);
      if (phoneError) this.createErrors.contact_phone = phoneError;

      const emailError = this.validateEmail(this.createForm.contact_email);
      if (emailError) this.createErrors.contact_email = emailError;

      const coordinateError = this.validateCoordinates(this.createForm.latitude, this.createForm.longitude);
      if (coordinateError) this.createErrors.coordinates = coordinateError;

      if (Object.keys(this.createErrors).length > 0) {
        return;
      }

      this.isSubmittingCreate = true;
      try {
        const payload = {
          site_code: this.createForm.site_code.trim().toUpperCase(),
          name: this.createForm.name.trim(),
          address: this.createForm.address.trim(),
          postal_code: this.createForm.postal_code.trim(),
          contact_name: this.createForm.contact_name ? this.createForm.contact_name.trim() : null,
          contact_phone: this.createForm.contact_phone ? this.createForm.contact_phone.trim().replace(/\s+/g, '') : null,
          contact_email: this.createForm.contact_email.trim().toLowerCase(),
          latitude: Number(this.createForm.latitude),
          longitude: Number(this.createForm.longitude),
          sla_tier: this.createForm.sla_tier
        };

        const res = await (api.admin ? api.admin.createLocation(payload) : api.post('/coordinator/locations', payload));
        const accessCode = res?.data?.access_code || res?.access_code || '';

        this.showSuccessNotification(`Sede "${payload.site_code}" dada de alta exitosamente.`);
        this.closeCreateModal();

        // La clave solo existe en esta respuesta: se muestra una vez para entrega en mano.
        if (accessCode) {
          this.openAccessCodeModal(payload.site_code, accessCode, 'issued');
        }

        await this.loadLocations();
      } catch (err) {
        if (err.code === 'INACTIVE_RECORD_COLLISION' || err.code === 'LOCATION_ALREADY_EXISTS_ACTIVE') {
          this.createErrors.site_code = err.message || 'El código de sede ya existe en el sistema.';
        } else {
          this.createErrors.general = err.message || 'Error al crear la sede.';
        }
      } finally {
        this.isSubmittingCreate = false;
      }
    },

    /**
     * Abre el modal de edición de sede.
     */
    openEditModal(location) {
      this.editForm = {
        id: location.id,
        site_code: location.site_code,
        name: location.name,
        address: location.address,
        postal_code: location.postal_code || '',
        contact_name: location.contact_name || '',
        contact_phone: location.contact_phone || '',
        contact_email: location.contact_email || '',
        latitude: location.latitude ?? '',
        longitude: location.longitude ?? '',
        sla_tier: location.sla_tier || 'STANDARD',
        // La excepción manual se muestra como una selección explícita; la herencia
        // por CP es el estado por defecto (RF-03.2 / RF-03.3).
        zone_selection: location.is_manual_override
          ? (location.zone_id !== null && location.zone_id !== undefined ? String(location.zone_id) : 'none')
          : ''
      };
      this.editOriginalZone = {
        zone_id: location.zone_id === null || location.zone_id === undefined ? null : Number(location.zone_id),
        is_manual_override: Boolean(location.is_manual_override)
      };
      this.editErrors = {};
      this.editSuggestion = null;
      this.isGeocodingEdit = false;
      this.showEditModal = true;
    },

    /**
     * Cierra el modal de edición.
     */
    closeEditModal() {
      this.showEditModal = false;
      this.editErrors = {};
    },

    /**
     * Traduce la selección territorial del formulario en la llamada de excepción manual
     * (RF-03.2). Devuelve también si hubo cambio real, para no auditar una excepción
     * que el coordinador no ha tocado.
     *
     * @returns {{changed: boolean, manualOverride: boolean, zoneId: number|null}}
     */
    resolveZoneIntent() {
      const selection = String(this.editForm.zone_selection || '');
      const manualOverride = selection !== '';
      const zoneId = selection === '' || selection === 'none' ? null : Number(selection);
      const original = this.editOriginalZone || { zone_id: null, is_manual_override: false };

      const changed = manualOverride !== Boolean(original.is_manual_override)
        || (manualOverride && Number(zoneId) !== Number(original.zone_id));

      return { changed, manualOverride, zoneId };
    },

    /**
     * Envía la edición de sede.
     */
    async submitEdit() {
      this.editErrors = {};

      if (!this.editForm.name || !this.editForm.name.trim()) {
        this.editErrors.name = 'El nombre de la sede es obligatorio.';
      }
      if (!this.editForm.address || !this.editForm.address.trim()) {
        this.editErrors.address = 'La dirección de la sede es obligatoria.';
      }

      const postalCodeError = this.validatePostalCode(this.editForm.postal_code);
      if (postalCodeError) this.editErrors.postal_code = postalCodeError;

      const phoneError = this.validatePhone(this.editForm.contact_phone);
      if (phoneError) this.editErrors.contact_phone = phoneError;

      const emailError = this.validateEmail(this.editForm.contact_email);
      if (emailError) this.editErrors.contact_email = emailError;

      const coordinateError = this.validateCoordinates(this.editForm.latitude, this.editForm.longitude);
      if (coordinateError) this.editErrors.coordinates = coordinateError;

      if (Object.keys(this.editErrors).length > 0) {
        return;
      }

      this.isSubmittingEdit = true;
      try {
        const payload = {
          name: this.editForm.name.trim(),
          address: this.editForm.address.trim(),
          postal_code: this.editForm.postal_code.trim(),
          contact_name: this.editForm.contact_name ? this.editForm.contact_name.trim() : null,
          contact_phone: this.editForm.contact_phone ? this.editForm.contact_phone.trim().replace(/\s+/g, '') : null,
          contact_email: this.editForm.contact_email.trim().toLowerCase(),
          latitude: Number(this.editForm.latitude),
          longitude: Number(this.editForm.longitude),
          sla_tier: this.editForm.sla_tier
        };

        await (api.admin ? api.admin.updateLocation(this.editForm.id, payload) : api.put(`/coordinator/locations/${this.editForm.id}`, payload));

        // Excepción manual de zona (RF-03.2 / RF-03.3): se aplica **después** del
        // guardado porque el PUT puede recolocar la herencia al cambiar el CP; el
        // override es lo último que decide, y solo viaja si el coordinador lo cambió.
        const zoneIntent = this.resolveZoneIntent();
        if (zoneIntent.changed) {
          try {
            await api.coordinator.overrideLocationZone(
              this.editForm.id,
              zoneIntent.zoneId,
              zoneIntent.manualOverride
            );
          } catch (zoneError) {
            this.editErrors.general = `Los datos de la sede se guardaron, pero la zona no se pudo aplicar: ${zoneError.message || 'error desconocido'}. Revisa el catálogo territorial y vuelve a intentarlo.`;
            await this.loadLocations();

            return;
          }
        }

        this.showSuccessNotification(`Sede "${this.editForm.site_code}" actualizada correctamente.`);
        this.closeEditModal();
        await this.loadLocations();
      } catch (err) {
        this.editErrors.general = err.message || 'Error al actualizar la sede.';
      } finally {
        this.isSubmittingEdit = false;
      }
    },

    /**
     * Abre el diálogo de confirmación de baja lógica para una sede.
     */
    openDeactivateModal(location) {
      this.locationToDeactivate = location;
      const activeCount = Number(location.active_machines_count || location.machine_count || 0);

      if (activeCount > 0) {
        this.deactivateWarning = `No es posible dar de baja esta sede porque tiene ${activeCount} máquina(s) operativa(s) activa(s). Reubique o dé de baja las máquinas antes de desactivar la sede.`;
      } else {
        this.deactivateWarning = '';
      }

      this.showDeactivateModal = true;
    },

    /**
     * Cierra el diálogo de baja lógica.
     */
    closeDeactivateModal() {
      this.showDeactivateModal = false;
      this.locationToDeactivate = null;
      this.deactivateWarning = '';
    },

    /**
     * Confirma la baja lógica de la sede en backend (EARS 1.4).
     */
    async confirmDeactivate() {
      if (!this.locationToDeactivate || !this.canConfirmDeactivate) return;

      this.isSubmittingDeactivate = true;
      try {
        await (api.admin ? api.admin.deactivateLocation(this.locationToDeactivate.id) : api.patch(`/coordinator/locations/${this.locationToDeactivate.id}/deactivate`));
        this.showSuccessNotification(`Sede "${this.locationToDeactivate.site_code}" dada de baja lógica correctamente.`);
        this.closeDeactivateModal();
        await this.loadLocations();
      } catch (err) {
        this.deactivateWarning = err.message || 'Error al desactivar la sede.';
      } finally {
        this.isSubmittingDeactivate = false;
      }
    },

    /**
     * Reactiva una sede previamente dada de baja lógica (EARS 1.6).
     */
    async reactivateLocation(location) {
      if (!location || location.is_active) return;

      this.isReactivatingId = location.id;
      try {
        await (api.admin ? api.admin.reactivateLocation(location.id) : api.patch(`/coordinator/locations/${location.id}/reactivate`));
        this.showSuccessNotification(`Sede "${location.site_code}" reactivada exitosamente.`);
        await this.loadLocations();
      } catch (err) {
        this.errorMessage = err.message || 'Error al reactivar la sede.';
      } finally {
        this.isReactivatingId = null;
      }
    },

    /**
     * Muestra la clave de centro recién emitida para su entrega en mano (S-4).
     *
     * La base de datos solo guarda su huella: cerrado este aviso, la clave no vuelve
     * a ser recuperable desde la interfaz y solo cabe reemitirla.
     */
    openAccessCodeModal(siteCode, accessCode, action = 'issued') {
      this.accessCodeSite = siteCode;
      this.issuedAccessCode = accessCode;
      this.accessCodeAction = action;
      this.showAccessCodeModal = true;
    },

    /**
     * Cierra el aviso de clave mostrada y descarta el valor en memoria.
     */
    closeAccessCodeModal() {
      this.showAccessCodeModal = false;
      this.accessCodeSite = '';
      this.issuedAccessCode = '';
      this.accessCodeAction = '';
    },

    /**
     * Copia la clave al portapapeles para facilitar la entrega (nunca a un canal con historial).
     */
    async copyIssuedAccessCode() {
      if (!this.issuedAccessCode) return false;
      try {
        if (navigator?.clipboard?.writeText) {
          await navigator.clipboard.writeText(this.issuedAccessCode);
          return true;
        }
      } catch (err) {
        return false;
      }
      return false;
    },

    /**
     * Abre la confirmación de reemisión de la clave de centro de una sede.
     */
    openReissueModal(location) {
      if (!location) return;
      this.locationToReissue = location;
      this.showReissueModal = true;
    },

    /**
     * Cierra la confirmación de reemisión sin emitir nada.
     */
    closeReissueModal() {
      this.showReissueModal = false;
      this.locationToReissue = null;
    },

    /**
     * Reemite la clave de centro (RF-01, EARS 1.5): la anterior deja de valer al instante
     * y la nueva se muestra una sola vez para su entrega en mano.
     */
    async confirmReissue() {
      if (!this.locationToReissue) return;

      this.isSubmittingReissue = true;
      try {
        const res = await (api.admin
          ? api.admin.reissueLocationAccessCode(this.locationToReissue.id)
          : api.post(`/coordinator/locations/${this.locationToReissue.id}/access-code`));
        const accessCode = res?.data?.access_code || res?.access_code || '';
        const siteCode = this.locationToReissue.site_code;

        this.closeReissueModal();
        this.showSuccessNotification(`Clave de centro de "${siteCode}" reemitida. La anterior ya no es válida.`);

        if (accessCode) {
          this.openAccessCodeModal(siteCode, accessCode, 'reissued');
        }

        await this.loadLocations();
      } catch (err) {
        this.errorMessage = err.message || 'Error al reemitir la clave de centro.';
        this.closeReissueModal();
      } finally {
        this.isSubmittingReissue = false;
      }
    },

    /**
     * Muestra mensaje flotante temporal de confirmación.
     */
    showSuccessNotification(msg) {
      this.successMessage = msg;
      setTimeout(() => {
        if (this.successMessage === msg) {
          this.successMessage = '';
        }
      }, 4000);
    }
  },
  template: `
    <div class="admin-locations-tab">
      <!-- Barra Superior de Resumen y Acciones -->
      <div class="admin-tab-header card mb-4">
        <div class="card-body d-flex flex-wrap justify-content-between align-items-center gap-3">
          <div>
            <h2 class="h5 mb-1 text-primary fw-bold"><VgIcon name="building" /> Gestión y Catálogo de Sedes</h2>
            <p class="text-muted small mb-0">
              Alta, edición y control de sedes clientes. Cero borrado físico conforme a la Constitución (Art. III.1).
            </p>
          </div>
          <div>
            <button 
              type="button" 
              class="vg-btn vg-btn-primary"
              @click="openCreateModal"
            >
              <VgIcon name="plus" size="sm" />
              <span>Nueva Sede</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Notificaciones de Éxito o Error -->
      <div v-if="successMessage" class="alert alert-success alert-dismissible fade show" role="alert">
        <span><VgIcon name="check-circle" size="sm" /> {{ successMessage }}</span>
        <button type="button" class="vg-btn vg-btn-ghost vg-btn-icon vg-btn-close" @click="successMessage = ''" aria-label="Cerrar"></button>
      </div>

      <div v-if="errorMessage" class="alert alert-danger alert-dismissible fade show" role="alert">
        <span><VgIcon name="alert-triangle" size="sm" /> {{ errorMessage }}</span>
        <button type="button" class="vg-btn vg-btn-ghost vg-btn-icon vg-btn-close" @click="errorMessage = ''" aria-label="Cerrar"></button>
      </div>

      <!-- Barra de Filtros y Búsqueda -->
      <div class="card mb-4 shadow-sm">
        <div class="card-body">
          <div class="row g-3 align-items-center">
            <div class="col-md-5">
              <div class="input-group">
                <span class="input-group-text bg-white"><VgIcon name="search" size="sm" /></span>
                <input 
                  type="text" 
                  id="admin-location-search"
                  class="form-control" 
                  placeholder="Buscar sede o dirección..."
                  aria-label="Buscar sede o dirección"
                  v-model="searchQuery"
                  @input="loadLocations"
                />
                <button 
                  v-if="searchQuery" 
                  class="vg-btn vg-btn-secondary" 
                  type="button" 
                  @click="searchQuery = ''; loadLocations()"
                  aria-label="Limpiar búsqueda" title="Limpiar búsqueda"
                ><VgIcon name="x" size="sm" /></button>
              </div>
            </div>

            <div class="col-md-4">
              <div class="d-flex align-items-center gap-2">
                <label for="admin-locations-status-filter" class="form-label mb-0 small text-muted text-nowrap">Estado:</label>
                <select id="admin-locations-status-filter" class="form-select form-select-sm" v-model="filterStatus" @change="loadLocations">
                  <option value="all">Todas las Sedes</option>
                  <option value="active">Solo Sedes Activas</option>
                  <option value="inactive">Solo Sedes de Baja</option>
                </select>
              </div>
            </div>

            <div class="col-md-3 text-md-end text-muted small">
              <span class="badge bg-light text-dark border">
                Total: {{ summaryMetrics.total }} | Activas: {{ summaryMetrics.active }}
              </span>
            </div>
          </div>
        </div>
      </div>

      <!-- Tabla de Sedes -->
      <div class="card shadow-sm mb-4">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0 vg-admin-locations-table">
            <thead class="table-light text-secondary small text-uppercase">
              <tr>
                <th scope="col">Código</th>
                <th scope="col">Nombre y Dirección</th>
                <th scope="col">Contacto</th>
                <th scope="col">Zona operativa</th>
                <th scope="col" class="text-center">Máquinas</th>
                <th scope="col" class="text-center">Estado</th>
                <th scope="col" class="text-end">Acciones</th>
              </tr>
            </thead>
            <tbody>
              <!-- Spinner de carga -->
              <tr v-if="isLoading">
                <td colspan="7" class="text-center py-4 text-muted">
                  <div class="spinner-border spinner-border-sm text-primary me-2" role="status"></div>
                  <span>Cargando sedes...</span>
                </td>
              </tr>

              <!-- Sin resultados -->
              <tr v-else-if="filteredLocations.length === 0">
                <td colspan="7" class="text-center py-5 text-muted">
                  <div class="mb-2"><VgIcon name="building" size="lg" /></div>
                  <p class="mb-0 fw-semibold">No se encontraron sedes coincidentes.</p>
                  <small>Modifique los filtros o registre una nueva sede.</small>
                </td>
              </tr>

              <!-- Filas de datos -->
              <tr v-else v-for="loc in filteredLocations" :key="loc.id" :class="{'table-light text-muted': !loc.is_active}">
                <!-- Código -->
                <td>
                  <span class="badge bg-dark font-monospace text-wrap">{{ loc.site_code }}</span>
                  <div v-if="loc.is_active && loc.has_access_code === false" class="mt-1">
                    <span class="badge bg-warning text-dark" title="La sede no tiene clave de centro emitida: no puede iniciar sesión en el portal">
                      <VgIcon name="key" size="sm" /> Pendiente de entrega
                    </span>
                  </div>
                </td>

                <!-- Nombre y Dirección -->
                <td>
                  <div class="fw-bold vg-admin-locations-table__text" :title="loc.name">{{ loc.name }}</div>
                  <div class="small text-muted vg-admin-locations-table__text" :title="loc.address">
                    <VgIcon name="map-pin" size="sm" /> {{ loc.address }}
                  </div>
                  <div v-if="loc.postal_code" class="small text-muted font-monospace" data-testid="location-postal-code">
                    <VgIcon name="mail" size="sm" /> CP {{ loc.postal_code }}
                  </div>
                  <div v-if="loc.sla_tier_label" class="mt-1" data-testid="location-sla-tier">
                    <span class="vg-chip">{{ loc.sla_tier_label }}</span>
                  </div>
                </td>

                <!-- Contacto -->
                <td>
                  <div v-if="loc.contact_name" class="small fw-semibold vg-admin-locations-table__text" :title="loc.contact_name">
                    <VgIcon name="user" size="sm" /> {{ loc.contact_name }}
                  </div>
                  <div v-if="loc.contact_phone" class="small text-muted font-monospace">
                    <VgIcon name="phone" size="sm" /> {{ loc.contact_phone }}
                  </div>
                  <span v-if="!loc.contact_name && !loc.contact_phone" class="text-muted small fst-italic">Sin datos</span>
                </td>

                <!-- Zona operativa heredada o forzada (Módulo 17, RF-03.4) -->
                <td data-testid="location-zone-cell">
                  <span
                    v-if="locationZone(loc)"
                    class="d-inline-flex align-items-center gap-1 small fw-semibold"
                    data-testid="location-zone-badge"
                    :title="'Zona operativa: ' + locationZone(loc).name"
                  >
                    <i class="route-dot" :style="{ background: locationZoneColor(loc) }"></i>
                    {{ locationZoneLabel(loc) }}
                  </span>
                  <span
                    v-else
                    class="badge bg-warning text-dark"
                    data-testid="location-zone-unassigned"
                    title="El código postal de la sede no resuelve ninguna zona activa"
                  >
                    Sin Zona Asignada
                  </span>
                  <div v-if="loc.is_manual_override" class="small text-muted mt-1" data-testid="location-zone-forced">
                    <VgIcon name="settings" size="sm" /> Forzada
                  </div>
                </td>

                <!-- Conteo de Máquinas -->
                <td class="text-center">
                  <span 
                    class="badge rounded-pill"
                    :class="(loc.active_machines_count || loc.machine_count || 0) > 0 ? 'bg-primary' : 'bg-secondary'"
                    :title="(loc.active_machines_count || loc.machine_count || 0) + ' máquinas activas instaladas'"
                  >
                    {{ loc.active_machines_count || loc.machine_count || 0 }}
                  </span>
                </td>

                <!-- Estado Activo / Inactivo -->
                <td class="text-center">
                  <span v-if="loc.is_active" class="badge bg-success">Activa</span>
                  <span v-else class="badge bg-danger" title="Dada de baja lógica">Inactiva</span>
                </td>

                <!-- Acciones -->
                <td class="text-end">
                  <div class="vg-row-actions" role="group">
                    <!-- Editar -->
                    <button 
                      type="button" 
                      class="vg-btn vg-btn-sm vg-btn-secondary"
                      title="Editar datos descriptivos de la sede"
                      @click="openEditModal(loc)"
                    >
                      <VgIcon name="pencil" size="sm" /> Editar
                    </button>

                    <!-- Clave de centro (si está activa) -->
                    <button 
                      v-if="loc.is_active" 
                      type="button" 
                      class="vg-btn vg-btn-sm vg-btn-primary-outline"
                      title="Reemitir la clave de centro (invalida la anterior)"
                      @click="openReissueModal(loc)"
                    >
                      <VgIcon name="key" size="sm" /> Clave
                    </button>

                    <!-- Reactivar (si está inactiva) -->
                    <button 
                      v-if="!loc.is_active" 
                      type="button" 
                      class="vg-btn vg-btn-sm vg-btn-success-soft"
                      title="Reactivar sede dada de baja"
                      :disabled="isReactivatingId === loc.id"
                      @click="reactivateLocation(loc)"
                    >
                      <span v-if="isReactivatingId === loc.id" class="spinner-border spinner-border-sm me-1" role="status"></span>
                      <span><VgIcon name="refresh-cw" size="sm" /> Reactivar</span>
                    </button>

                    <!-- Dar de Baja (si está activa) -->
                    <button 
                      v-else 
                      type="button" 
                      class="vg-btn vg-btn-sm vg-btn-danger-soft"
                      title="Dar de baja lógica a la sede"
                      @click="openDeactivateModal(loc)"
                    >
                      <VgIcon name="trash" size="sm" /> Dar de baja
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- MODAL ALTA DE SEDE -->
      <div v-if="showCreateModal" class="modal fade show d-block" tabindex="-1" style="background-color: rgba(0,0,0,0.5);" role="dialog" aria-modal="true">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content border-0 shadow">
            <div class="modal-header bg-primary text-white">
              <h5 class="modal-title fw-bold"><VgIcon name="plus" /> Alta de Nueva Sede</h5>
              <button type="button" class="vg-btn vg-btn-ghost vg-btn-ghost-inverse vg-btn-icon vg-btn-close" @click="closeCreateModal" aria-label="Cerrar"></button>
            </div>
            <div class="modal-body">
              <div v-if="createErrors.general" class="alert alert-danger py-2 small mb-3">
                {{ createErrors.general }}
              </div>

              <form @submit.prevent="submitCreate">
                <!-- Código de sede -->
                <div class="mb-3">
                  <label class="form-label small fw-bold">Código de Sede (Inmutable) <span class="text-danger">*</span></label>
                  <input 
                    type="text" 
                    class="form-control font-monospace" 
                    :class="{'is-invalid': createErrors.site_code}"
                    placeholder="Ej: SEDE-MAD-01" 
                    v-model="createForm.site_code"
                    maxlength="32"
                    required
                  />
                  <div v-if="createErrors.site_code" class="invalid-feedback small">
                    {{ createErrors.site_code }}
                  </div>
                  <small class="text-muted form-text">Código alfanumérico único permanente. Se guardará en mayúsculas.</small>
                </div>

                <!-- Nombre -->
                <div class="mb-3">
                  <label class="form-label small fw-bold">Nombre de la Sede <span class="text-danger">*</span></label>
                  <input 
                    type="text" 
                    class="form-control" 
                    :class="{'is-invalid': createErrors.name}"
                    placeholder="Ej: Hospital Clínico - Edificio Sur" 
                    v-model="createForm.name"
                    maxlength="150"
                    required
                  />
                  <div v-if="createErrors.name" class="invalid-feedback small">{{ createErrors.name }}</div>
                </div>

                <!-- Dirección -->
                <div class="mb-3">
                  <label class="form-label small fw-bold">Dirección Completa <span class="text-danger">*</span></label>
                  <input 
                    type="text" 
                    class="form-control" 
                    :class="{'is-invalid': createErrors.address}"
                    placeholder="Ej: Calle Gran Vía 28, 28013 Madrid" 
                    v-model="createForm.address"
                    maxlength="255"
                    required
                  />
                  <div v-if="createErrors.address" class="invalid-feedback small">{{ createErrors.address }}</div>
                </div>

                <!-- Nivel de SLA (Módulo 30, RF-02.2): perfil contractual que se sella
                     en cada aviso abierto desde esta sede. -->
                <div class="mb-3">
                  <label class="form-label small fw-bold" for="create-sla-tier">Nivel de SLA</label>
                  <select
                    id="create-sla-tier"
                    class="form-select"
                    v-model="createForm.sla_tier"
                    data-testid="create-sla-tier"
                  >
                    <option value="STANDARD">Estándar · objetivo nominal 24 h</option>
                    <option value="PRIORITY_CORPORATE">Prioritario Corporativo · objetivo nominal 12 h</option>
                    <option value="CRITICAL_INFRASTRUCTURE_24_7">Infraestructura Crítica 24x7 · objetivo nominal 8 h</option>
                  </select>
                  <small class="text-muted form-text">El contrato se sella al abrir cada aviso: cambiarlo aquí no altera los tickets ya emitidos.</small>
                </div>

                <!-- Código postal (QA 7): llave de la herencia territorial de la sede.
                     Sin CP la sede queda fuera de todo cuadrante y el triaje no puede
                     recomendarla por afinidad (Módulo 17, RF-03.1). -->
                <div class="mb-3">
                  <label class="form-label small fw-bold" for="create-postal-code">
                    Código Postal <span class="text-danger">*</span>
                  </label>
                  <input
                    id="create-postal-code"
                    type="text"
                    inputmode="numeric"
                    maxlength="5"
                    class="form-control font-monospace"
                    :class="{'is-invalid': createErrors.postal_code}"
                    placeholder="Ej: 08005"
                    v-model="createForm.postal_code"
                    data-testid="create-postal-code"
                    required
                  />
                  <div v-if="createErrors.postal_code" class="invalid-feedback small">{{ createErrors.postal_code }}</div>
                  <small class="text-muted form-text">Cinco dígitos. Resuelve la zona operativa heredada de la sede.</small>
                </div>

                <!-- Geocodificación asistida de la dirección (RF-MAP-01) -->
                <div class="mb-3">
                  <button type="button" class="vg-btn vg-btn-sm vg-btn-primary-outline" @click="geocodeAddress('create')" :disabled="isGeocodingCreate">
                    <span v-if="isGeocodingCreate" class="spinner-border spinner-border-sm me-1" role="status"></span>
                    <VgIcon name="map-pin" size="sm" /> Geocodificar dirección
                  </button>
                  <div v-if="createErrors.geocode" class="text-danger small mt-1">{{ createErrors.geocode }}</div>
                  <div v-if="createSuggestion" class="alert alert-info py-2 small mt-2 mb-0">
                    <strong>Coordenadas sugeridas:</strong> {{ createSuggestion.latitude }}, {{ createSuggestion.longitude }}
                    <div class="text-muted">{{ createSuggestion.label }}</div>
                    <div class="mt-2">
                      <button type="button" class="vg-btn vg-btn-sm vg-btn-primary me-2" @click="applyGeocodeSuggestion('create')">Usar coordenadas</button>
                      <button type="button" class="vg-btn vg-btn-sm vg-btn-secondary" @click="dismissGeocodeSuggestion('create')">Descartar</button>
                    </div>
                  </div>
                </div>

                <!-- Coordenadas geográficas obligatorias -->
                <div class="row g-2">
                  <div class="col-md-6 mb-3">
                    <label class="form-label small fw-bold">Latitud <span class="text-danger">*</span></label>
                    <input type="number" step="any" class="form-control" v-model="createForm.latitude" required />
                  </div>
                  <div class="col-md-6 mb-3">
                    <label class="form-label small fw-bold">Longitud <span class="text-danger">*</span></label>
                    <input type="number" step="any" class="form-control" v-model="createForm.longitude" required />
                  </div>
                  <div v-if="createErrors.coordinates" class="col-12 text-danger small">{{ createErrors.coordinates }}</div>
                </div>

                <!-- Contacto -->
                <div class="row g-2">
                  <div class="col-md-6 mb-3">
                    <label class="form-label small fw-bold">Persona de Contacto</label>
                    <input 
                      type="text" 
                      class="form-control" 
                      placeholder="Ej: Marta Gómez" 
                      v-model="createForm.contact_name"
                      maxlength="100"
                    />
                  </div>
                  <div class="col-md-6 mb-3">
                    <label class="form-label small fw-bold">Teléfono de Contacto</label>
                    <input 
                      type="tel" 
                      class="form-control font-monospace" 
                      :class="{'is-invalid': createErrors.contact_phone}"
                      placeholder="Ej: 600112233" 
                      v-model="createForm.contact_phone"
                      maxlength="15"
                    />
                    <div v-if="createErrors.contact_phone" class="invalid-feedback small">{{ createErrors.contact_phone }}</div>
                  </div>

                  <!-- Correo oficial de la Sede (RF-02.1): destinatario de todos los
                       avisos del centro. Obligatorio: sin buzón válido la sede no se
                       entera de una pausa de acceso ni de una cuarentena sanitaria. -->
                  <div class="col-12 mb-3">
                    <label class="form-label small fw-bold" for="create-contact-email">
                      Correo oficial de la sede <span class="text-danger">*</span>
                    </label>
                    <input
                      id="create-contact-email"
                      type="email"
                      class="form-control font-monospace"
                      :class="{'is-invalid': createErrors.contact_email}"
                      placeholder="Ej: recepcion.hospital@cliente.es"
                      v-model="createForm.contact_email"
                      maxlength="150"
                      autocomplete="email"
                      required
                      data-testid="create-contact-email"
                    />
                    <div v-if="createErrors.contact_email" class="invalid-feedback small">{{ createErrors.contact_email }}</div>
                    <div class="form-text small">
                      Buzón institucional que recibe los avisos de apertura, pausa, cuarentena, resolución y cancelación de esta sede.
                    </div>
                  </div>
                </div>

                <div class="modal-footer px-0 pb-0 pt-3 border-top">
                  <button type="button" class="vg-btn vg-btn-secondary" @click="closeCreateModal">Cancelar</button>
                  <button type="submit" class="vg-btn vg-btn-primary" :disabled="isSubmittingCreate">
                    <span v-if="isSubmittingCreate" class="spinner-border spinner-border-sm me-1" role="status"></span>
                    <span>Guardar Sede</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>

      <!-- MODAL EDICIÓN DE SEDE -->
      <div v-if="showEditModal" class="modal fade show d-block" tabindex="-1" style="background-color: rgba(0,0,0,0.5);" role="dialog" aria-modal="true">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content border-0 shadow">
            <div class="modal-header bg-secondary text-white">
              <h5 class="modal-title fw-bold"><VgIcon name="pencil" /> Editar Sede</h5>
              <button type="button" class="vg-btn vg-btn-ghost vg-btn-ghost-inverse vg-btn-icon vg-btn-close" @click="closeEditModal" aria-label="Cerrar"></button>
            </div>
            <div class="modal-body">
              <div v-if="editErrors.general" class="alert alert-danger py-2 small mb-3">
                {{ editErrors.general }}
              </div>

              <form @submit.prevent="submitEdit">
                <!-- Código de sede solo lectura -->
                <div class="mb-3">
                  <label class="form-label small fw-bold">Código de Sede</label>
                  <div class="input-group">
                    <span class="input-group-text bg-light text-muted"><VgIcon name="lock" size="sm" /></span>
                    <input 
                      type="text" 
                      class="form-control font-monospace bg-light" 
                      :value="editForm.site_code" 
                      disabled
                    />
                  </div>
                  <small class="text-muted form-text">El código de sede es inmutable y no puede modificarse tras el alta.</small>
                </div>

                <!-- Nombre -->
                <div class="mb-3">
                  <label class="form-label small fw-bold">Nombre de la Sede <span class="text-danger">*</span></label>
                  <input 
                    type="text" 
                    class="form-control" 
                    :class="{'is-invalid': editErrors.name}"
                    v-model="editForm.name"
                    maxlength="150"
                    required
                  />
                  <div v-if="editErrors.name" class="invalid-feedback small">{{ editErrors.name }}</div>
                </div>

                <!-- Dirección -->
                <div class="mb-3">
                  <label class="form-label small fw-bold">Dirección Completa <span class="text-danger">*</span></label>
                  <input 
                    type="text" 
                    class="form-control" 
                    :class="{'is-invalid': editErrors.address}"
                    v-model="editForm.address"
                    maxlength="255"
                    required
                  />
                  <div v-if="editErrors.address" class="invalid-feedback small">{{ editErrors.address }}</div>
                </div>

                <!-- Código postal (QA 7): cambiarlo recoloca la sede en la zona que
                     resuelva el nuevo CP, salvo que su asignación sea manual. -->
                <div class="mb-3">
                  <label class="form-label small fw-bold" for="edit-postal-code">
                    Código Postal <span class="text-danger">*</span>
                  </label>
                  <input
                    id="edit-postal-code"
                    type="text"
                    inputmode="numeric"
                    maxlength="5"
                    class="form-control font-monospace"
                    :class="{'is-invalid': editErrors.postal_code}"
                    v-model="editForm.postal_code"
                    data-testid="edit-postal-code"
                    required
                  />
                  <div v-if="editErrors.postal_code" class="invalid-feedback small">{{ editErrors.postal_code }}</div>
                  <small class="text-muted form-text">Si la sede tiene una zona forzada a mano, el CP no la recoloca.</small>
                </div>

                <!-- Nivel de SLA (Módulo 30, RF-02.2): cambiarlo no reescribe el
                     contrato ya sellado en los avisos previos. -->
                <div class="mb-3">
                  <label class="form-label small fw-bold" for="edit-sla-tier">Nivel de SLA</label>
                  <select
                    id="edit-sla-tier"
                    class="form-select"
                    v-model="editForm.sla_tier"
                    data-testid="edit-sla-tier"
                  >
                    <option value="STANDARD">Estándar · objetivo nominal 24 h</option>
                    <option value="PRIORITY_CORPORATE">Prioritario Corporativo · objetivo nominal 12 h</option>
                    <option value="CRITICAL_INFRASTRUCTURE_24_7">Infraestructura Crítica 24x7 · objetivo nominal 8 h</option>
                  </select>
                  <small class="text-muted form-text">Solo afecta a los avisos abiertos tras el cambio; los tickets existentes conservan su contrato sellado.</small>
                </div>

                <!-- Zona operativa: herencia o excepción manual (Módulo 17, RF-03.2) -->
                <div class="mb-3">
                  <label class="form-label small fw-bold" for="edit-zone-selection">Zona Operativa</label>
                  <select
                    id="edit-zone-selection"
                    class="form-select"
                    v-model="editForm.zone_selection"
                    data-testid="edit-zone-selection"
                  >
                    <option value="">Heredar del código postal (automática)</option>
                    <option value="none">Sin zona (forzada)</option>
                    <option v-for="zone in zones" :key="zone.id" :value="String(zone.id)">
                      {{ zone.name }} ({{ zone.code }})
                    </option>
                  </select>
                  <small class="text-muted form-text">Forzar una zona anula la herencia por CP; «Heredar» la restablece.</small>
                  <div v-if="zonesError" class="text-danger small mt-1" data-testid="edit-zone-error">{{ zonesError }}</div>
                </div>

                <!-- Geocodificación asistida de la dirección (RF-MAP-01) -->
                <div class="mb-3">
                  <button type="button" class="vg-btn vg-btn-sm vg-btn-primary-outline" @click="geocodeAddress('edit')" :disabled="isGeocodingEdit">
                    <span v-if="isGeocodingEdit" class="spinner-border spinner-border-sm me-1" role="status"></span>
                    <VgIcon name="map-pin" size="sm" /> Geocodificar dirección
                  </button>
                  <div v-if="editErrors.geocode" class="text-danger small mt-1">{{ editErrors.geocode }}</div>
                  <div v-if="editSuggestion" class="alert alert-info py-2 small mt-2 mb-0">
                    <strong>Coordenadas sugeridas:</strong> {{ editSuggestion.latitude }}, {{ editSuggestion.longitude }}
                    <div class="text-muted">{{ editSuggestion.label }}</div>
                    <div class="mt-2">
                      <button type="button" class="vg-btn vg-btn-sm vg-btn-primary me-2" @click="applyGeocodeSuggestion('edit')">Usar coordenadas</button>
                      <button type="button" class="vg-btn vg-btn-sm vg-btn-secondary" @click="dismissGeocodeSuggestion('edit')">Descartar</button>
                    </div>
                  </div>
                </div>

                <!-- Coordenadas geográficas obligatorias -->
                <div class="row g-2">
                  <div class="col-md-6 mb-3">
                    <label class="form-label small fw-bold">Latitud <span class="text-danger">*</span></label>
                    <input type="number" step="any" class="form-control" v-model="editForm.latitude" required />
                  </div>
                  <div class="col-md-6 mb-3">
                    <label class="form-label small fw-bold">Longitud <span class="text-danger">*</span></label>
                    <input type="number" step="any" class="form-control" v-model="editForm.longitude" required />
                  </div>
                  <div v-if="editErrors.coordinates" class="col-12 text-danger small">{{ editErrors.coordinates }}</div>
                </div>

                <!-- Contacto -->
                <div class="row g-2">
                  <div class="col-md-6 mb-3">
                    <label class="form-label small fw-bold">Persona de Contacto</label>
                    <input 
                      type="text" 
                      class="form-control" 
                      v-model="editForm.contact_name"
                      maxlength="100"
                    />
                  </div>
                  <div class="col-md-6 mb-3">
                    <label class="form-label small fw-bold">Teléfono de Contacto</label>
                    <input 
                      type="tel" 
                      class="form-control font-monospace" 
                      :class="{'is-invalid': editErrors.contact_phone}"
                      v-model="editForm.contact_phone"
                      maxlength="15"
                    />
                    <div v-if="editErrors.contact_phone" class="invalid-feedback small">{{ editErrors.contact_phone }}</div>
                  </div>

                  <!-- Correo oficial de la Sede (RF-02.1). Corregirlo aquí repara de
                       paso los envíos en «Fallo definitivo» que se reintenten después
                       (RF-06.4): el reintento toma el buzón vigente. -->
                  <div class="col-12 mb-3">
                    <label class="form-label small fw-bold" for="edit-contact-email">
                      Correo oficial de la sede <span class="text-danger">*</span>
                    </label>
                    <input
                      id="edit-contact-email"
                      type="email"
                      class="form-control font-monospace"
                      :class="{'is-invalid': editErrors.contact_email}"
                      placeholder="Ej: recepcion.hospital@cliente.es"
                      v-model="editForm.contact_email"
                      maxlength="150"
                      autocomplete="email"
                      required
                      data-testid="edit-contact-email"
                    />
                    <div v-if="editErrors.contact_email" class="invalid-feedback small">{{ editErrors.contact_email }}</div>
                    <div class="form-text small">
                      Si el buzón anterior fallaba, el reintento de los envíos pendientes usará esta dirección corregida.
                    </div>
                  </div>
                </div>

                <div class="modal-footer px-0 pb-0 pt-3 border-top">
                  <button type="button" class="vg-btn vg-btn-secondary" @click="closeEditModal">Cancelar</button>
                  <button type="submit" class="vg-btn vg-btn-primary" :disabled="isSubmittingEdit">
                    <span v-if="isSubmittingEdit" class="spinner-border spinner-border-sm me-1" role="status"></span>
                    <span>Actualizar Sede</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>

      <!-- MODAL CONFIRMACIÓN DE BAJA LÓGICA -->
      <div v-if="showDeactivateModal && locationToDeactivate" class="modal fade show d-block" tabindex="-1" style="background-color: rgba(0,0,0,0.5);" role="dialog" aria-modal="true">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content border-0 shadow">
            <div class="modal-header bg-danger text-white">
              <h5 class="modal-title fw-bold"><VgIcon name="alert-triangle" /> Confirmar Baja Lógica de Sede</h5>
              <button type="button" class="vg-btn vg-btn-ghost vg-btn-ghost-inverse vg-btn-icon vg-btn-close" @click="closeDeactivateModal" aria-label="Cerrar"></button>
            </div>
            <div class="modal-body">
              <!-- Alerta bloqueante si contiene máquinas activas -->
              <div v-if="!canConfirmDeactivate" class="alert alert-danger d-flex align-items-start gap-2 mb-3">
                <span><VgIcon name="ban" size="lg" /></span>
                <div>
                  <h6 class="fw-bold mb-1">Operación Bloqueada por Integridad del Parque</h6>
                  <p class="small mb-0">{{ deactivateWarning }}</p>
                </div>
              </div>

              <!-- Explicación de baja lógica si está vacía -->
              <div v-else class="alert alert-warning mb-3 small">
                <span>
                  Está a punto de dar de baja lógica la sede <strong>{{ locationToDeactivate.site_code }}</strong> ({{ locationToDeactivate.name }}).
                  Conforme a la Constitución (Art. III.1), los registros históricos no se eliminarán físicamente y la sede podrá ser reactivada en cualquier momento.
                </span>
              </div>

              <p class="small text-muted mb-0">
                <strong>Código:</strong> {{ locationToDeactivate.site_code }}<br>
                <strong>Máquinas asociadas activas:</strong> {{ locationToDeactivate.active_machines_count || locationToDeactivate.machine_count || 0 }}
              </p>
            </div>
            <div class="modal-footer border-top">
              <button type="button" class="vg-btn vg-btn-secondary" @click="closeDeactivateModal">Cancelar</button>
              <button 
                type="button" 
                class="vg-btn vg-btn-danger" 
                :disabled="!canConfirmDeactivate || isSubmittingDeactivate"
                @click="confirmDeactivate"
              >
                <span v-if="isSubmittingDeactivate" class="spinner-border spinner-border-sm me-1" role="status"></span>
                <span>Confirmar Baja</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- MODAL CONFIRMACIÓN DE REEMISIÓN DE CLAVE DE CENTRO (S-4) -->
      <div v-if="showReissueModal && locationToReissue" class="modal fade show d-block" tabindex="-1" style="background-color: rgba(0,0,0,0.5);" role="dialog" aria-modal="true">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content border-0 shadow">
            <div class="modal-header bg-primary text-white">
              <h5 class="modal-title fw-bold"><VgIcon name="key" /> Reemitir Clave de Centro</h5>
              <button type="button" class="vg-btn vg-btn-ghost vg-btn-ghost-inverse vg-btn-icon vg-btn-close" @click="closeReissueModal" aria-label="Cerrar"></button>
            </div>
            <div class="modal-body">
              <div class="alert alert-warning mb-3 small">
                <span>
                  Se emitirá una clave nueva para <strong>{{ locationToReissue.site_code }}</strong> ({{ locationToReissue.name }}).
                  La clave anterior dejará de funcionar al instante y no puede recuperarse.
                </span>
              </div>
              <p class="small text-muted mb-0">
                La clave nueva se mostrará <strong>una sola vez</strong>: entréguela en mano al responsable del centro
                y no la envíe por correo ni por chat.
              </p>
            </div>
            <div class="modal-footer border-top">
              <button type="button" class="vg-btn vg-btn-secondary" @click="closeReissueModal">Cancelar</button>
              <button 
                type="button" 
                class="vg-btn vg-btn-primary" 
                :disabled="isSubmittingReissue"
                @click="confirmReissue"
              >
                <span v-if="isSubmittingReissue" class="spinner-border spinner-border-sm me-1" role="status"></span>
                <span>Reemitir clave</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- MODAL CLAVE DE CENTRO: MOSTRAR UNA SOLA VEZ (S-4) -->
      <div v-if="showAccessCodeModal" class="modal fade show d-block" tabindex="-1" style="background-color: rgba(0,0,0,0.5);" role="dialog" aria-modal="true">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content border-0 shadow">
            <div class="modal-header bg-dark text-white">
              <h5 class="modal-title fw-bold"><VgIcon name="key" /> Clave de Centro de {{ accessCodeSite }}</h5>
              <button type="button" class="vg-btn vg-btn-ghost vg-btn-ghost-inverse vg-btn-icon vg-btn-close" @click="closeAccessCodeModal" aria-label="Cerrar"></button>
            </div>
            <div class="modal-body text-center">
              <p class="small text-muted mb-2">
                {{ accessCodeAction === 'reissued' ? 'Clave reemitida. La anterior ya no es válida.' : 'Sede dada de alta con su clave de centro.' }}
              </p>
              <div class="alert alert-light border mb-2" data-testid="issued-access-code">
                <span class="font-monospace fs-4 fw-bold">{{ issuedAccessCode }}</span>
              </div>
              <p class="small text-danger fw-semibold mb-0">
                Esta clave solo se muestra una vez. Anótela y entréguela en mano: no se puede recuperar después.
              </p>
            </div>
            <div class="modal-footer border-top">
              <button type="button" class="vg-btn vg-btn-secondary" @click="copyIssuedAccessCode">Copiar</button>
              <button type="button" class="vg-btn vg-btn-primary" @click="closeAccessCodeModal">Entregada, cerrar</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `
};

export default AdminLocationsTab;
