/**
 * VendGuard - Native HTTP API Client (api.js)
 * 
 * Provides a robust, lightweight wrapper around browser native fetch() API.
 * Adheres to Dogma Vanilla (no axios, no external dependencies).
 * 
 * Key Responsibilities:
 * - Automatically attaches Bearer tokens (auth_token_... or site_token_...) to Authorization header.
 * - Auto-detects JSON payloads vs multipart/form-data (file uploads).
 * - Transforms backend envelope errors ({ success: false, error: { code, message, details } }) into ApiError.
 * - Exposes high-level domain methods for all VendGuard REST endpoints.
 */

/**
 * Custom error class representing API failures.
 */
export class ApiError extends Error {
  /**
   * @param {number} status - HTTP status code
   * @param {string} code - Application error code (e.g., 'MACHINE_HAS_ACTIVE_INCIDENT')
   * @param {string} message - Human-readable error message
   * @param {Object|null} [details=null] - Additional validation or business details
   * @param {Object|null} [raw=null] - Raw response payload
   */
  constructor(status, code, message, details = null, raw = null) {
    super(message || `API request failed with status ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'UNKNOWN_ERROR';
    this.details = details || null;
    this.raw = raw || null;
  }
}

/**
 * Tiempo de espera ordinario estricto de toda petición HTTP contra el backend (EARS-04.1).
 *
 * Cinco segundos en el cliente **y** cinco segundos en el tiempo de conexión del driver PDO
 * (`ATTR_TIMEOUT`): la coherencia temporal es extremo a extremo a propósito. Un cliente más
 * paciente que el servidor sólo consigue que el operario espere por una respuesta que ya no
 * va a llegar, y un cliente más impaciente corta operaciones que el motor sí iba a completar.
 */
export const REQUEST_TIMEOUT_MS = 5000;

/**
 * Plazo propio de las subidas `multipart/form-data` (EARS-04.1, Módulo 24).
 *
 * Cinco segundos bastan de sobra para un JSON pequeño, pero no para mover hasta 5 MB de
 * evidencia fotográfica desde una máquina de vending en un sótano con cobertura mala: el
 * temporizador mide **la transferencia completa**, y abortar a los 5 s convertía una subida
 * legítima en un `REQUEST_TIMEOUT` que dejaba la cola reintentando para siempre.
 *
 * Treinta segundos cubren 5 MB a ~1,4 Mbps sostenidos y siguen acotando la espera del operario.
 * Solo cambia el plazo del **cuerpo**: el tiempo de conexión del driver PDO mide la ejecución de
 * la consulta, no la recepción del archivo, así que el techo del servidor sigue intacto.
 */
export const UPLOAD_TIMEOUT_MS = 30000;

/**
 * Evento nativo con el que el transporte publica el estado de la conexión (RF-04.3, RF-04.4).
 *
 * El consumidor canónico es `components/ConnectionStateBanner.js`, que reconoce los estados
 * `idle`, `disconnected` y `reconnected`. Un estado que el banner no conozca lo deja donde
 * estaba: aquí se emite lo que ha pasado de verdad, no lo que al banner le convenga.
 */
export const NETWORK_STATUS_EVENT = 'vendguard:network-status';

/**
 * Evento nativo con el que el transporte publica si tiene operaciones en curso (RF-04.2).
 *
 * Sirve a las superficies que quieran reflejar el trabajo pendiente (y a cualquier botón que
 * deba apagarse mientras hay un envío vivo). Es un canal **aparte** del de conexión porque
 * `idle` ya significa «no hay nada que contar» en el banner, y completar una petición con
 * éxito no es lo mismo que recuperar la conexión.
 */
export const REQUEST_STATE_EVENT = 'vendguard:request-state';

/**
 * Construye la señal de aborto del tiempo de espera ordinario (EARS-04.1).
 *
 * Se prefiere el reloj del navegador (`AbortSignal.timeout`), que es el mecanismo nativo y no
 * necesita limpieza. Donde no existe se levanta un `AbortController` con su temporizador, y el
 * `cancel()` devuelto permite apagarlo cuando la respuesta llega antes: un temporizador vivo
 * sobre una petición ya resuelta es una fuga silenciosa.
 *
 * El tiempo es un parámetro (y no la constante a pelo) para que la certificación pueda medir el
 * mecanismo con un reloj corto en lugar de esperar cinco segundos reales por caso.
 *
 * @param {number} [timeoutMs=REQUEST_TIMEOUT_MS] Tiempo de espera en milisegundos.
 * @returns {{signal: (AbortSignal|undefined), hasTimedOut: (function(): boolean), cancel: (function(): void)}}
 */
export function buildTimeoutSignal(timeoutMs = REQUEST_TIMEOUT_MS) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return {
      signal: AbortSignal.timeout(timeoutMs),
      hasTimedOut: () => false,
      cancel: () => {}
    };
  }

  if (typeof AbortController !== 'undefined') {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    return {
      signal: controller.signal,
      hasTimedOut: () => timedOut,
      cancel: () => clearTimeout(timer)
    };
  }

  return { signal: undefined, hasTimedOut: () => false, cancel: () => {} };
}

/**
 * Combina la señal del llamante con el reloj ordinario de la casa (EARS-04.1).
 *
 * Que una pantalla quiera poder cancelar su petición **no puede desactivar el techo de 5,0
 * segundos**: el contrato es que toda petición al backend tiene plazo, y una señal ajena que
 * sustituyese al reloj abriría un agujero silencioso por el que una consulta colgada se queda
 * esperando indefinidamente. Aquí se encadenan las dos: la primera que salte decide, y el motivo
 * de cada una llega intacto —`AbortError` si canceló quien pidió, `TimeoutError` si venció el
 * plazo— porque de ese nombre depende que el sistema sepa si debe avisar al operario.
 *
 * @param {(AbortSignal|undefined)} callerSignal Señal del llamante, si la trajo.
 * @param {{signal: (AbortSignal|undefined), hasTimedOut: Function, cancel: Function}} timeout Reloj de la casa.
 * @returns {{signal: (AbortSignal|undefined), hasTimedOut: Function, cancel: Function}}
 */
export function combineWithTimeoutSignal(callerSignal, timeout) {
  const timeoutSignal = timeout?.signal;
  const timedOut = () => (typeof timeout?.hasTimedOut === 'function' ? timeout.hasTimedOut() === true : false);

  if (!callerSignal || typeof AbortController === 'undefined') {
    return {
      signal: callerSignal ?? timeoutSignal,
      hasTimedOut: timedOut,
      cancel: () => timeout?.cancel?.()
    };
  }

  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(callerSignal.reason);
  const abortFromTimeout = () => controller.abort(
    typeof DOMException !== 'undefined'
      ? new DOMException('The operation was aborted due to timeout', 'TimeoutError')
      : undefined
  );

  if (callerSignal.aborted) {
    abortFromCaller();
  } else {
    callerSignal.addEventListener('abort', abortFromCaller, { once: true });
  }

  if (timeoutSignal) {
    if (timeoutSignal.aborted) {
      abortFromTimeout();
    } else {
      timeoutSignal.addEventListener('abort', abortFromTimeout, { once: true });
    }
  }

  return {
    signal: controller.signal,
    hasTimedOut: timedOut,
    cancel: () => {
      callerSignal.removeEventListener?.('abort', abortFromCaller);
      timeoutSignal?.removeEventListener?.('abort', abortFromTimeout);
      timeout?.cancel?.();
    }
  };
}

/**
 * Construye un cuerpo `multipart/form-data` con los campos de un objeto y un
 * archivo opcional (Módulo 24, contrato §6.3, Art. V.5).
 *
 * Multipart no conserva anidamiento: los valores compuestos viajan serializados
 * como JSON bajo su propia clave, y los escalares como texto. Se usa en los dos
 * puntos que adjuntan evidencia fotográfica —el volcado de conflicto y el envío
 * de una operación encolada con foto— para que el cuerpo se forme en un solo
 * sitio.
 *
 * @param {Object} fields Campos a enviar
 * @param {(Blob|File|null)} [file=null] Archivo adjunto
 * @param {string|null} [fileName=null] Nombre del archivo si el blob no lo trae
 * @returns {FormData}
 */
export function buildMultipartBody(fields, file = null, fileName = null) {
  const formData = new FormData();

  for (const [key, value] of Object.entries(fields ?? {})) {
    if (value === undefined || value === null) {
      continue;
    }
    formData.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }

  if (file) {
    if (fileName) {
      formData.append('photo', file, fileName);
    } else {
      formData.append('photo', file);
    }
  }

  return formData;
}

/**
 * Bloque de mensajes que carga cada petición del hilo: los 50 más recientes del
 * expediente (Módulo 10, RF-01.2 de specs/10-incident-comments/spec.md).
 */
const COMMENT_THREAD_PAGE_SIZE = 50;

/**
 * Construye la cadena de consulta de la paginación cursorizada del hilo a partir de
 * los parámetros normalizados `{ limit, beforeId }` (Módulo 10, RF-01.2, RF-01.3).
 *
 * El backend espera `limit` y `before_id`; `before_id` se omite cuando no se solicita
 * un bloque anterior, de modo que el servidor devuelve siempre el tramo más reciente.
 *
 * @param {{limit?: number|string, beforeId?: number|string|null}} [params={}]
 * @returns {string} Cadena de consulta (`?...`) lista para concatenar, o cadena vacía.
 */
/**
 * Query del motor Pareto 80/20 (contrato §6.1).
 *
 * Solo se envían las claves que el servidor interpreta; los valores vacíos se
 * omiten para que un input en blanco de la barra de filtros no se convierta en
 * `manufacturer=` y rompa la comparación. Las fechas `start_date`/`end_date`
 * de la vista se traducen al par canónico `from`/`to`.
 *
 * @param {Object} [params={}]
 * @returns {string} Query string con `?` o cadena vacía.
 */
function buildParetoQuery(params = {}) {
  const filters = params ?? {};
  const query = new URLSearchParams();
  const pairs = [
    ['period_days', filters.period_days ?? filters.periodDays],
    ['period', filters.period],
    ['from', filters.from ?? filters.start_date],
    ['to', filters.to ?? filters.end_date],
    ['manufacturer', filters.manufacturer],
    ['machine_model', filters.machine_model ?? filters.machineModel],
    ['category', filters.category],
    ['location_id', filters.location_id ?? filters.locationId],
    ['technician_id', filters.technician_id ?? filters.technicianId]
  ];

  for (const [key, value] of pairs) {
    if (value !== null && value !== undefined && String(value).trim() !== '') {
      query.set(key, String(value).trim());
    }
  }

  const vitalFewOnly = filters.vital_few_only ?? filters.vitalFewOnly;
  if (vitalFewOnly === true || vitalFewOnly === 1 || vitalFewOnly === '1' || vitalFewOnly === 'true') {
    query.set('vital_few_only', '1');
  }

  const qs = query.toString();

  return qs ? `?${qs}` : '';
}

function buildCommentQuery(params = {}) {
  const query = new URLSearchParams();
  const limit = params.limit ?? COMMENT_THREAD_PAGE_SIZE;

  if (limit !== undefined && limit !== null && limit !== '') {
    query.set('limit', String(limit));
  }

  if (params.beforeId !== undefined && params.beforeId !== null && params.beforeId !== '') {
    query.set('before_id', String(params.beforeId));
  }

  const qs = query.toString();
  return qs ? `?${qs}` : '';
}

/**
 * Normaliza el cuerpo de publicación de un mensaje al contrato REST del hilo
 * (Módulo 10, RF-03, RF-04.1). Acepta indistintamente:
 * - `FormData`: envío atómico multipart con `comment_text`, `is_internal` y `photo`.
 * - Objeto plano JSON: `{ comment_text, is_internal? }`.
 * - Texto plano + bandera opcional: atajo retrospectivo previo a este módulo que se
 *   traduce a `{ comment_text, is_internal }` para no romper llamadas existentes.
 *
 * @param {FormData|Object|string} formDataOrJson
 * @param {boolean|undefined} [legacyIsInternal]
 * @returns {Object|FormData} Cuerpo listo para `post()`.
 */
function normalizeCommentBody(formDataOrJson, legacyIsInternal = undefined) {
  if (typeof FormData !== 'undefined' && formDataOrJson instanceof FormData) {
    return formDataOrJson;
  }

  if (typeof formDataOrJson === 'string') {
    const payload = { comment_text: formDataOrJson };
    if (typeof legacyIsInternal === 'boolean') {
      payload.is_internal = legacyIsInternal;
    }
    return payload;
  }

  if (formDataOrJson && typeof formDataOrJson === 'object') {
    return formDataOrJson;
  }

  return {};
}

/**
 * Native REST API Client for VendGuard.
 */
export class ApiClient {
  /**
   * @param {string} [baseUrl='/api'] - Base URL for all API calls
   */
  constructor(baseUrl = '/api') {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = null;
    this.siteCode = null;
    this.onUnauthorized = null;
    /**
     * Operaciones de escritura vivas, por clave de duplicado (RF-04.2).
     *
     * Un doble clic accidental —o un formulario que se reenvía porque el operario no vio
     * ninguna señal— no puede convertirse en dos altas. La segunda entrega idéntica mientras
     * la primera sigue en el aire **recibe la respuesta de la primera** en lugar de salir a la
     * red otra vez: es la forma del transporte de impedir la petición duplicada.
     *
     * @type {Map<string, Promise<any>>}
     */
    this.pendingMutations = new Map();
    /** @type {number} Peticiones en curso (lecturas incluidas), para quien quiera reflejarlas. */
    this.pendingRequests = 0;
    /**
     * ¿La conexión está caída según este cliente?
     *
     * Se levanta al publicar `disconnected` y se baja con el **primer éxito posterior**, que es
     * la única prueba honesta de que la conexión ha vuelto: nadie firma la recuperación sin
     * haber recibido una respuesta.
     */
    this.networkIsDown = false;
  }

  /**
   * Sets the active authentication token.
   * @param {string|null} token
   */
  setToken(token) {
    this.token = token ? String(token).trim() : null;
  }

  /**
   * Gets the active authentication token.
   * @returns {string|null}
   */
  getToken() {
    return this.token;
  }

  /**
   * Sets the active site code (for location portal context).
   * @param {string|null} siteCode
   */
  setSiteCode(siteCode) {
    this.siteCode = siteCode ? String(siteCode).trim() : null;
  }

  /**
   * Gets the active site code.
   * @returns {string|null}
   */
  getSiteCode() {
    return this.siteCode;
  }

  /**
   * Clears all authentication state.
   */
  clearAuth() {
    this.token = null;
    this.siteCode = null;
  }

  /**
   * Registers a callback invoked whenever HTTP 401 Unauthorized occurs.
   * @param {Function|null} callback
   */
  setOnUnauthorized(callback) {
    this.onUnauthorized = typeof callback === 'function' ? callback : null;
  }

  /**
   * Core request dispatcher wrapping fetch().
   * 
   * @param {string} endpoint - Relative path (e.g. '/auth/login') or absolute URL
   * @param {Object} [options={}] - Fetch configuration options
   * @returns {Promise<any>} Response data unpacked from JSON envelope
   * @throws {ApiError}
   */
  async request(endpoint, options = {}) {
    // Query params are part of the contract of every verb, not only GET. The
    // absence filters and the user role filter used to be silently dropped here.
    const params = options.params;
    let endpointWithParams = endpoint;
    if (params !== undefined && params !== null) {
      const search = new URLSearchParams();
      if (typeof URLSearchParams !== 'undefined' && params instanceof URLSearchParams) {
        params.forEach((value, key) => search.append(key, String(value)));
      } else if (typeof params === 'object') {
        Object.entries(params).forEach(([key, value]) => {
          if (value === undefined || value === null) {
            return;
          }
          if (Array.isArray(value)) {
            value.forEach((item) => {
              if (item !== undefined && item !== null) {
                search.append(key, String(item));
              }
            });
            return;
          }
          search.append(key, String(value));
        });
      }

      if ([...search.keys()].length > 0) {
        const separator = endpointWithParams.includes('?') ? '&' : '?';
        endpointWithParams += separator + search.toString();
      }
    }

    const isAbsolute = /^https?:\/\//i.test(endpointWithParams);
    let cleanEndpoint = endpointWithParams.startsWith('/') ? endpointWithParams : `/${endpointWithParams}`;
    if (!isAbsolute && cleanEndpoint.startsWith('/api/')) {
      cleanEndpoint = cleanEndpoint.substring(4);
    }
    const url = isAbsolute ? endpointWithParams : `${this.baseUrl}${cleanEndpoint}`;

    const headers = { ...(options.headers || {}) };
    const method = (options.method || 'GET').toUpperCase();

    // Attach Bearer token if available and not explicitly provided
    if (this.token && !headers['Authorization']) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    // Prepare body: handle JSON vs FormData
    let body = options.body;
    if (body !== undefined && body !== null) {
      const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
      if (!isFormData && typeof body === 'object') {
        if (!headers['Content-Type']) {
          headers['Content-Type'] = 'application/json; charset=utf-8';
        }
        body = JSON.stringify(body);
      }
      // If FormData, let browser automatically calculate boundary and Content-Type
    }

    const config = {
      ...options,
      method,
      headers,
      body
    };

    // EARS-04.1 — Tiempo de espera ordinario estricto en TODA petición. Si el llamante trae su
    // propia señal se encadenan las dos: quien cancela sigue pudiendo cancelar y el plazo sigue
    // mordiendo. El motivo de cada una viaja distinto para que el sistema sepa si tiene que
    // avisar al operario (avería) o callarse (cancelación deliberada).
    //
    // La única excepción es el cuerpo `multipart/form-data`: mover hasta 5 MB de foto no cabe en
    // 5,0 s, así que la subida tiene plazo propio (`UPLOAD_TIMEOUT_MS`) en lugar de convertir una
    // transferencia lenta pero viva en un fallo de red.
    const isUpload = typeof FormData !== 'undefined' && config.body instanceof FormData;
    const timeoutMs = isUpload ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
    const timeout = buildTimeoutSignal(timeoutMs);
    const linkedSignal = combineWithTimeoutSignal(options.signal, timeout);
    config.signal = linkedSignal.signal;

    // EARS-04.2 — Una segunda entrega idéntica mientras la primera sigue viva no sale a la red:
    // recibe la respuesta de la primera. Sin esto, un doble clic accidental son dos altas.
    const duplicateKey = this.duplicateRequestKey(method, url, config.body);
    const inFlight = duplicateKey === null ? undefined : this.pendingMutations.get(duplicateKey);
    if (inFlight !== undefined) {
      return inFlight;
    }

    const operation = this.dispatchRequest({
      endpoint,
      url,
      config,
      callerOptions: options,
      callerSignal: options.signal,
      hasTimedOut: linkedSignal.hasTimedOut,
      timeoutMs,
      cancelTimeout: linkedSignal.cancel
    });

    if (duplicateKey !== null) {
      this.pendingMutations.set(duplicateKey, operation);
      // La limpieza no puede dejar una promesa rechazada sin dueño: el `catch` explícito se
      // queda con el fallo (que el llamante ya está viendo) antes de retirar la clave.
      operation.catch(() => {}).then(() => this.pendingMutations.delete(duplicateKey));
    }

    return operation;
  }

  /**
   * Ejecuta la petición ya construida y traduce sus desenlaces (EARS-04.1 a EARS-04.4).
   *
   * Vive separada de `request()` porque éste tiene que poder **registrar** la promesa antes de
   * que nadie la espere: un guardián de duplicados que se instala después del `await` llega
   * tarde justo en el caso que existe para cubrir.
   *
   * @param {{endpoint: string, url: string, config: Object, callerOptions: Object,
   *   callerSignal: (AbortSignal|undefined), hasTimedOut: Function, timeoutMs: number,
   *   cancelTimeout: Function}} transport
   * @returns {Promise<any>}
   */
  async dispatchRequest(transport) {
    const {
      endpoint,
      url,
      config,
      callerOptions,
      callerSignal,
      hasTimedOut,
      timeoutMs,
      cancelTimeout
    } = transport;

    this.pendingRequests++;
    this.announceRequestState();

    let response;
    try {
      response = await fetch(url, config);
    } catch (networkError) {
      const failure = this.describeTransportFailure(networkError, { hasTimedOut, callerSignal, timeoutMs });

      // Una cancelación deliberada no es una avería de red: quien canceló ya lo sabe, y anunciar
      // una desconexión global por su decisión sería mentir al resto de la aplicación.
      if (failure.announce) {
        this.networkIsDown = true;
        this.announceNetworkStatus('disconnected', {
          message: failure.error.message,
          retry: () => this.request(endpoint, callerOptions)
        });
      }

      throw failure.error;
    } finally {
      cancelTimeout();
      this.pendingRequests = Math.max(0, this.pendingRequests - 1);
      this.announceRequestState();
    }

    // EARS-04.3 — El primer éxito después de una caída es la prueba de que la conexión volvió:
    // aquí es el transporte quien firma la recuperación, no un temporizador que la suponga.
    if (this.networkIsDown) {
      this.networkIsDown = false;
      this.announceNetworkStatus('reconnected');
    }

    // Handle 204 No Content
    if (response.status === 204) {
      return null;
    }

    // Parse JSON response
    let json = null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      try {
        json = await response.json();
      } catch (parseError) {
        json = null;
      }
    }

    // Handle HTTP error responses (!2xx)
    if (!response.ok) {
      const errorCode = json?.error?.code || `HTTP_${response.status}`;
      const errorMessage = json?.error?.message || response.statusText || 'Error en la petición';
      const errorDetails = json?.error?.details || null;

      // Notify unauthorized handler on 401
      if (response.status === 401 && this.onUnauthorized) {
        try {
          this.onUnauthorized(errorCode, errorMessage);
        } catch (e) {
          // Prevent listener errors from masking original failure
        }
      }

      throw new ApiError(response.status, errorCode, errorMessage, errorDetails, json);
    }

    // Successful response (2xx): Unpack VendGuard envelope { success: true, data: ... }
    if (json && typeof json === 'object') {
      if ('data' in json) {
        return json.data;
      }
      return json;
    }

    return null;
  }

  // --- Resiliencia de red (RF-04, EARS-04.1 a EARS-04.4) ---

  /**
   * Clave de duplicado de una operación de escritura, o `null` si no se vigila.
   *
   * Las lecturas no se vigilan nunca: dos consultas iguales simultáneas son legítimas y
   * compartir su respuesta sería ahorrar por la vía de mentir. Las escrituras sí, porque ahí el
   * segundo envío idéntico es, por definición, el mismo hecho dos veces.
   *
   * **Las subidas de archivo quedan fuera a propósito.** Su cuerpo es un `FormData`, y dos
   * ficheros distintos viajan al mismo endpoint: fusionarlos entregaría al primero la respuesta
   * del segundo y descartaría una evidencia en silencio, que es peor que una petición de más.
   *
   * @param {string} method
   * @param {string} url
   * @param {*} body Cuerpo ya serializado (o sin serializar si no es JSON).
   * @returns {string|null}
   */
  duplicateRequestKey(method, url, body) {
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      return null;
    }
    if (body === undefined || body === null) {
      return `${method} ${url}`;
    }
    if (typeof body === 'string') {
      return `${method} ${url} ${body}`;
    }
    return null;
  }

  /**
   * Traduce un fallo de transporte a la excepción de la aplicación y decide si es una avería
   * que deba anunciarse (EARS-04.1, EARS-04.3).
   *
   * Los tres desenlaces que de verdad existen son distintos y no se pueden mezclar: una
   * **cancelación deliberada** (el llamante abortó: no se anuncia nada a nadie), un **tiempo de
   * espera agotado** (el servidor no llegó a responder en el plazo estricto) y una **caída de
   * red** (la petición no encontró a nadie). Los dos últimos sí se anuncian, porque el operario
   * tiene que saber que lo suyo no se ha perdido.
   *
   * @param {*} networkError Error lanzado por `fetch`.
   * @param {{hasTimedOut?: Function, callerSignal?: AbortSignal, timeoutMs?: number}} [transport={}]
   * @returns {{announce: boolean, error: ApiError}}
   */
  describeTransportFailure(networkError, transport = {}) {
    const timedOut = (typeof transport.hasTimedOut === 'function' && transport.hasTimedOut() === true)
      || networkError?.name === 'TimeoutError';
    const callerAborted = networkError?.name === 'AbortError'
      && transport.callerSignal?.aborted === true;

    if (callerAborted) {
      return {
        announce: false,
        error: new ApiError(
          0,
          'REQUEST_ABORTED',
          'La petición se canceló antes de completarse.',
          null,
          networkError
        )
      };
    }

    const appliedTimeoutMs = Number.isFinite(transport.timeoutMs) ? transport.timeoutMs : REQUEST_TIMEOUT_MS;
    const seconds = (appliedTimeoutMs / 1000).toFixed(1).replace('.', ',');
    const message = timedOut
      ? `El servidor ha tardado más de ${seconds} segundos en responder. Lo que has escrito sigue en el formulario: reintenta cuando recuperes la conexión.`
      : 'Error de conexión con el servidor. Lo que has escrito sigue en el formulario: comprueba tu conexión y reintenta.';

    return {
      announce: true,
      error: new ApiError(
        0,
        timedOut ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
        message,
        null,
        networkError
      )
    };
  }

  /**
   * Publica un evento nativo en la ventana, si hay ventana que lo reciba.
   *
   * El transporte tiene que poder correr también fuera del navegador (las suites de Node
   * importan este módulo), así que la ausencia de ventana no es un error: simplemente nadie
   * escucha.
   *
   * @param {string} eventName
   * @param {Object} detail
   * @returns {void}
   */
  announce(eventName, detail) {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') {
      return;
    }
    if (typeof CustomEvent === 'undefined') {
      return;
    }
    window.dispatchEvent(new CustomEvent(eventName, { detail }));
  }

  /**
   * Anuncia el estado de la conexión al banner global (RF-04.3, RF-04.4).
   *
   * @param {string} status `disconnected` o `reconnected`.
   * @param {{message?: string, retry?: Function}} [detail={}]
   * @returns {void}
   */
  announceNetworkStatus(status, detail = {}) {
    this.announce(NETWORK_STATUS_EVENT, { status, ...detail });
  }

  /**
   * Anuncia cuántas operaciones hay en curso (RF-04.2).
   *
   * @returns {void}
   */
  announceRequestState() {
    this.announce(REQUEST_STATE_EVENT, {
      pending: this.pendingRequests,
      isBusy: this.pendingRequests > 0
    });
  }

  /**
   * Peticiones en curso ahora mismo.
   *
   * @returns {number}
   */
  getPendingRequestCount() {
    return this.pendingRequests;
  }

  /**
   * ¿Hay alguna operación viva?
   *
   * Es la señal con la que una superficie puede apagar sus envíos mientras otro está en el aire
   * y evitar así la petición duplicada accidental (EARS-04.2).
   *
   * @returns {boolean}
   */
  isBusy() {
    return this.pendingRequests > 0;
  }

  // --- Convenience HTTP Verbs ---

  get(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: 'GET' });
  }

  post(endpoint, body = {}, options = {}) {
    return this.request(endpoint, { ...options, method: 'POST', body });
  }

  put(endpoint, body = {}, options = {}) {
    return this.request(endpoint, { ...options, method: 'PUT', body });
  }

  patch(endpoint, body = {}, options = {}) {
    return this.request(endpoint, { ...options, method: 'PATCH', body });
  }

  delete(endpoint, bodyOrOptions = {}, options = {}) {
    if (bodyOrOptions && (bodyOrOptions.body !== undefined || bodyOrOptions.headers !== undefined || bodyOrOptions.params !== undefined || bodyOrOptions.signal !== undefined)) {
      return this.request(endpoint, { ...bodyOrOptions, method: 'DELETE' });
    }
    const body = Object.keys(bodyOrOptions).length > 0 ? bodyOrOptions : undefined;
    return this.request(endpoint, { ...options, method: 'DELETE', body });
  }

  /**
   * Helper for file/form uploads using FormData.
   * @param {string} endpoint
   * @param {FormData} formData
   * @param {Object} [options={}]
   */
  upload(endpoint, formData, options = {}) {
    return this.request(endpoint, {
      ...options,
      method: 'POST',
      body: formData
    });
  }

  /**
   * Triggers an authenticated file download using fetch and an invisible anchor link.
   * @param {string} endpoint
   * @param {string} defaultFilename
   * @param {Object} [params={}]
   */
  async downloadFile(endpoint, defaultFilename = 'export.csv', params = {}) {
    const isAbsolute = /^https?:\/\//i.test(endpoint);
    const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
    let url = isAbsolute ? endpoint : `${this.baseUrl}${cleanEndpoint}`;

    const queryParams = { ...params };
    const q = new URLSearchParams(queryParams).toString();
    if (q) {
      url += (url.includes('?') ? '&' : '?') + q;
    }

    const headers = {};
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    // EARS-04.1 — La descarga es una operación de red como cualquier otra: el mismo reloj
    // estricto, o una exportación colgada deja al coordinador esperando sin saberlo.
    const timeout = buildTimeoutSignal();

    let response;
    try {
      response = await fetch(url, { method: 'GET', headers, signal: timeout.signal });
    } catch (networkError) {
      timeout.cancel();
      const failure = this.describeTransportFailure(networkError, { hasTimedOut: timeout.hasTimedOut });

      if (failure.announce) {
        this.networkIsDown = true;
        this.announceNetworkStatus('disconnected', {
          message: failure.error.message,
          retry: () => this.downloadFile(endpoint, defaultFilename, params)
        });
      }

      throw failure.error;
    }

    timeout.cancel();

    if (!response.ok) {
      let errorMsg = `Error al descargar archivo (${response.status})`;
      try {
        const json = await response.json();
        errorMsg = json?.error?.message || errorMsg;
      } catch (e) {}
      throw new ApiError(response.status, 'DOWNLOAD_ERROR', errorMsg);
    }

    // La descarga también es una prueba de que la conexión volvió (EARS-04.3).
    if (this.networkIsDown) {
      this.networkIsDown = false;
      this.announceNetworkStatus('reconnected');
    }

    let filename = defaultFilename;
    const disposition = response.headers.get('content-disposition');
    if (disposition && disposition.includes('filename=')) {
      const match = disposition.match(/filename="?([^";]+)"?/i);
      if (match && match[1]) {
        filename = match[1].trim();
      }
    }

    const blob = await response.blob();
    const downloadUrl = (typeof window !== 'undefined' && window.URL) ? window.URL.createObjectURL(blob) : null;
    if (downloadUrl && typeof document !== 'undefined') {
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => window.URL.revokeObjectURL(downloadUrl), 1000);
    }
    return true;
  }

  // =========================================================================
  // ROOT CAUSE TAXONOMY (Módulo 25 · RF-01 a RF-05, contratos §4–§6)
  // =========================================================================

  /**
   * Catálogo activo de causas raíz y soluciones para el técnico (contrato §4.1).
   *
   * `preferred_category` no filtra: ordena primero las causas de la categoría
   * de la avería y las transversales `OTHER`, y marca `is_suggested_for_category`.
   * Se acepta tanto la cadena como el objeto de filtros para no obligar a la
   * vista a conocer la forma exacta de la query.
   *
   * @param {string|{preferred_category?: string, preferredCategory?: string}|null} [preferredCategory=null]
   * @returns {Promise<{preferred_category: string|null, items: Array<Object>}>}
   */
  getTechnicianRootCauses(preferredCategory = null) {
    const value = preferredCategory !== null && typeof preferredCategory === 'object'
      ? (preferredCategory.preferred_category ?? preferredCategory.preferredCategory ?? null)
      : preferredCategory;
    const query = new URLSearchParams();
    if (value !== null && value !== undefined && String(value).trim() !== '') {
      query.set('preferred_category', String(value).trim().toUpperCase());
    }
    const qs = query.toString();

    return this.get(`/technician/root-causes${qs ? `?${qs}` : ''}`);
  }

  /**
   * Catálogo completo del coordinador, activas e inactivas (contrato §5.1).
   *
   * @param {{only_active?: boolean|number|string, onlyActive?: boolean|number|string, category?: string}} [filters={}]
   * @returns {Promise<{items: Array<Object>}>}
   */
  getCoordinatorRootCauses(filters = {}) {
    const query = new URLSearchParams();
    const onlyActive = filters?.only_active ?? filters?.onlyActive ?? null;
    if (onlyActive === true || onlyActive === 1 || onlyActive === '1' || onlyActive === 'true') {
      query.set('only_active', '1');
    }
    if (filters?.category !== null && filters?.category !== undefined
      && String(filters.category).trim() !== '') {
      query.set('category', String(filters.category).trim().toUpperCase());
    }
    const qs = query.toString();

    return this.get(`/coordinator/root-causes${qs ? `?${qs}` : ''}`);
  }

  /**
   * Alta atómica de una causa raíz con su solución predeterminada inicial
   * (contrato §5.2, `QA 1`). El servidor rechaza el payload sin
   * `initial_solution`; la vista no debe inventarla.
   *
   * @param {Object} payload
   * @returns {Promise<Object>}
   */
  createRootCause(payload) {
    return this.post('/coordinator/root-causes', payload);
  }

  /**
   * Edición de una causa raíz y su vigencia (contrato §5.3). `code` y
   * `category` son inmutables en el servidor (`C4`).
   *
   * @param {number|string} rootCauseId
   * @param {Object} payload
   * @returns {Promise<Object>}
   */
  updateRootCause(rootCauseId, payload) {
    return this.put(`/coordinator/root-causes/${encodeURIComponent(rootCauseId)}`, payload);
  }

  /**
   * Añade una solución estandarizada a una causa existente (contrato §5.4).
   *
   * @param {number|string} rootCauseId
   * @param {Object} payload
   * @returns {Promise<Object>}
   */
  createStandardSolution(rootCauseId, payload) {
    return this.post(
      `/coordinator/root-causes/${encodeURIComponent(rootCauseId)}/solutions`,
      payload
    );
  }

  /**
   * Edita, conmuta como predeterminada o activa/desactiva una solución
   * (contrato §5.5, `C2`). El servidor aplica las guardas de la última
   * solución activa y de la predeterminada vigente.
   *
   * @param {number|string} rootCauseId
   * @param {number|string} solutionId
   * @param {Object} payload
   * @returns {Promise<Object>}
   */
  updateStandardSolution(rootCauseId, solutionId, payload) {
    return this.put(
      `/coordinator/root-causes/${encodeURIComponent(rootCauseId)}/solutions/${encodeURIComponent(solutionId)}`,
      payload
    );
  }

  /**
   * Informe Pareto 80/20 del periodo y filtros activos (contrato §6.1).
   *
   * @param {{period_days?: number|string, period?: string, from?: string, to?: string,
   *   manufacturer?: string, machine_model?: string, category?: string,
   *   location_id?: number|string, technician_id?: number|string,
   *   vital_few_only?: boolean|string|number}} [filters={}]
   * @returns {Promise<Object>}
   */
  getRootCausesPareto(filters = {}) {
    return this.get(`/coordinator/metrics/root-causes-pareto${buildParetoQuery(filters)}`);
  }

  /**
   * Descarga el CSV `UTF-8 BOM` en dos secciones (contrato §6.2). El nombre
   * definitivo lo decide el servidor mediante `Content-Disposition`.
   *
   * @param {Object} [filters={}]
   * @returns {Promise<boolean>}
   */
  exportRootCausesParetoCsv(filters = {}) {
    const today = new Date().toISOString().slice(0, 10);

    return this.downloadFile(
      '/coordinator/metrics/root-causes-pareto/export',
      `vendguard_pareto_garantias_${today}.csv`,
      filters
    );
  }

  /**
   * Cuadro de Mando de Reposición, Roturas y Mermas (Módulo 38, contrato §2).
   *
   * Envía únicamente los filtros con valor: `URLSearchParams` convertiría un
   * `undefined` en la cadena "undefined" y el validador lo rechazaría como un
   * identificador no entero. Sin fechas, el servidor aplica los últimos 30 días.
   *
   * @param {{from?: string, to?: string, zone_id?: number|string|null,
   *   location_id?: number|string|null, restocker_id?: number|string|null}} [filters={}]
   * @returns {Promise<Object>}
   */
  getRestockingBi(filters = {}) {
    const params = {};
    const pairs = [
      ['from', filters.from],
      ['to', filters.to],
      ['zone_id', filters.zone_id ?? filters.zoneId],
      ['location_id', filters.location_id ?? filters.locationId],
      ['restocker_id', filters.restocker_id ?? filters.restockerId]
    ];

    for (const [key, value] of pairs) {
      if (value !== null && value !== undefined && String(value).trim() !== '') {
        params[key] = String(value).trim();
      }
    }

    const q = new URLSearchParams(params).toString();

    return this.get(`/coordinator/metrics/restocking${q ? `?${q}` : ''}`);
  }

  /**
   * Descarga autenticada del CSV de cinco secciones (Módulo 38, RF-06.3).
   *
   * Usa `fetch` + `Blob` a través de `downloadFile`: el token viaja en la
   * cabecera `Authorization`, nunca en la URL, y el nombre definitivo lo impone
   * el `Content-Disposition` del servidor.
   *
   * @param {{from?: string, to?: string, zone_id?: number|string|null,
   *   location_id?: number|string|null, restocker_id?: number|string|null}} [filters={}]
   * @returns {Promise<boolean>}
   */
  downloadRestockingBiCsv(filters = {}) {
    const today = new Date().toISOString().slice(0, 10);
    const params = {};
    const pairs = [
      ['from', filters.from],
      ['to', filters.to],
      ['zone_id', filters.zone_id ?? filters.zoneId],
      ['location_id', filters.location_id ?? filters.locationId],
      ['restocker_id', filters.restocker_id ?? filters.restockerId]
    ];

    for (const [key, value] of pairs) {
      if (value !== null && value !== undefined && String(value).trim() !== '') {
        params[key] = String(value).trim();
      }
    }

    return this.downloadFile(
      '/coordinator/metrics/restocking/export',
      `vendguard_restocking_bi_${today}.csv`,
      params
    );
  }

  /**
   * Cuenta de Explotación y Rentabilidad Real por Máquina y Sede (Módulo 42).
   *
   * Envía únicamente los filtros con valor: `URLSearchParams` convertiría un
   * `undefined` en la cadena "undefined" y el validador lo rechazaría. Sin
   * fechas, el servidor aplica los últimos 30 días en `Europe/Madrid`.
   *
   * @param {{from?: string, to?: string, zone_id?: number|string|null,
   *   location_id?: number|string|null, machine_type?: string|null,
   *   profitability_status?: string|null}} [filters={}]
   * @returns {Promise<Object>}
   */
  getUnitEconomicsBi(filters = {}) {
    const params = {};
    const pairs = [
      ['from', filters.from],
      ['to', filters.to],
      ['zone_id', filters.zone_id ?? filters.zoneId],
      ['location_id', filters.location_id ?? filters.locationId],
      ['machine_type', filters.machine_type],
      ['profitability_status', filters.profitability_status]
    ];

    for (const [key, value] of pairs) {
      if (value !== null && value !== undefined && String(value).trim() !== '') {
        params[key] = String(value).trim();
      }
    }

    const q = new URLSearchParams(params).toString();

    return this.get(`/coordinator/metrics/unit-economics${q ? `?${q}` : ''}`);
  }

  /**
   * Descarga autenticada del CSV de cinco secciones (Módulo 42, RF-06.2).
   *
   * Usa `fetch` + `Blob` a través de `downloadFile`: el token viaja en la
   * cabecera `Authorization`, nunca en la URL, y el nombre definitivo lo impone
   * el `Content-Disposition` del servidor.
   *
   * @param {{from?: string, to?: string, zone_id?: number|string|null,
   *   location_id?: number|string|null, machine_type?: string|null,
   *   profitability_status?: string|null}} [filters={}]
   * @returns {Promise<boolean>}
   */
  downloadUnitEconomicsBiCsv(filters = {}) {
    const today = new Date().toISOString().slice(0, 10);
    const params = {};
    const pairs = [
      ['from', filters.from],
      ['to', filters.to],
      ['zone_id', filters.zone_id ?? filters.zoneId],
      ['location_id', filters.location_id ?? filters.locationId],
      ['machine_type', filters.machine_type],
      ['profitability_status', filters.profitability_status]
    ];

    for (const [key, value] of pairs) {
      if (value !== null && value !== undefined && String(value).trim() !== '') {
        params[key] = String(value).trim();
      }
    }

    return this.downloadFile(
      '/coordinator/metrics/unit-economics/export',
      `vendguard_unit_economics_bi_${today}.csv`,
      params
    );
  }

  // =========================================================================
  // HIGH-LEVEL DOMAIN METHODS (VendGuard REST Contracts)
  // =========================================================================

  /**
   * 1. Authentication & Location Access
   */
  auth = {
    /**
     * Authenticates location responsible with the two site credentials (RF-01).
     * The site code identifies the centre; the access code — issued at the site's
     * creation and handed over in person — is the credential that opens the door.
     * @param {string} siteCode - e.g. 'SEDE-BCN-01'
     * @param {string} accessCode - e.g. 'K7M4P-2QX9R'
     * @returns {Promise<{ token: string, location: Object }>}
     */
    siteLogin: async (siteCode, accessCode) => {
      const data = await this.post('/auth/site-login', { site_code: siteCode, access_code: accessCode });
      if (data?.token) {
        this.setToken(data.token);
        this.setSiteCode(siteCode);
      }
      return data;
    },

    /**
     * Authenticates internal staff (Coordinator or Technician) (RF-04).
     * @param {string} email
     * @param {string} password
     * @returns {Promise<{ token: string, user: Object }>}
     */
    internalLogin: async (email, password) => {
      const data = await this.post('/auth/login', { email, password });
      if (data?.token) {
        this.setToken(data.token);
      }
      return data;
    }
  };

  /**
   * 2. Location Portal (Informant / Site Responsible)
   */
  locations = {
    /**
     * Retrieves machines catalog for a specific location.
     * @param {string} siteCode
     * @returns {Promise<Array<Object>>}
     */
    getMachines: (siteCode) => {
      const code = siteCode || this.siteCode;
      return this.get(`/locations/${encodeURIComponent(code)}/machines`);
    }
  };  /**
   * 2b. Site Portal: Sanitary Certificates & Refund Desk (RF-PREV-06, RF-PREV-07, RF-REF-06, Art. V.4)
   */
  site = {
    /**
     * Retrieves sanitary status and semaphores for all machines in authenticated location.
     * @returns {Promise<Object>}
     */
    getSanitaryStatus: () => {
      return this.get('/site/sanitary-status');
    },

    /**
     * Retrieves individual official sanitary certificate for a machine.
     * @param {string} machineCode
     * @param {string} [format='json']
     * @returns {Promise<Object|string>}
     */
    getMachineCertificate: (machineCode, format = 'json') => {
      if (format === 'html') {
        return this.get(`/site/certificates/machine/${encodeURIComponent(machineCode)}?format=html`, {
          headers: { 'Accept': 'text/html' }
        });
      }
      return this.get(`/site/certificates/machine/${encodeURIComponent(machineCode)}`);
    },

    /**
     * Retrieves global consolidated sanitary certificate for authenticated location.
     * @param {string} [format='json']
     * @returns {Promise<Object|string>}
     */
    getGlobalCertificate: (format = 'json') => {
      if (format === 'html') {
        return this.get('/site/certificates/global?format=html', {
          headers: { 'Accept': 'text/html' }
        });
      }
      return this.get('/site/certificates/global');
    },

    /**
     * Lists the refund cases held at the authenticated site with anonymized
     * claimant names and no payment instruments (RF-REF-06, RF-REF-10, Art. V.4).
     * @returns {Promise<{total: number, ready_for_pickup_total: number, refunds: Array<Object>}>}
     */
    getRefunds: () => {
      return this.get('/location/refunds');
    },

    /**
     * Releases the cash envelope of a case against the 4-digit pickup PIN typed
     * by the receptionist (RF-REF-06).
     * @param {number|string} refundId
     * @param {string} pickupPin
     * @returns {Promise<Object>}
     */
    deliverRefund: (refundId, pickupPin) => {
      return this.post(`/location/refunds/${encodeURIComponent(refundId)}/deliver`, {
        pickup_pin: String(pickupPin ?? '')
      });
    },

    /**
     * Página del Archivo Histórico de Actuaciones de la sede autenticada (RF-01).
     * Solo viajan los filtros del contrato; los vacíos se omiten para que el
     * backend aplique sus valores por defecto.
     * @param {Object} [params={}]
     * @returns {Promise<Object>}
     */
    getServiceHistory: (params = {}) => {
      const allowed = ['month', 'machine_id', 'status', 'sla_outcome', 'q', 'page', 'per_page'];
      const search = new URLSearchParams();
      for (const key of allowed) {
        const value = params[key];
        if (value !== undefined && value !== null && String(value).trim() !== '') {
          search.append(key, String(value).trim());
        }
      }
      const qs = search.toString() ? `?${search.toString()}` : '';
      return this.get(`/site/service-history${qs}`);
    },

    /**
     * Resumen mensual de SLA sin auditoría (RF-02, D4).
     * @param {string} month - `YYYY-MM`
     * @returns {Promise<Object>}
     */
    getMonthlySlaSummary: (month) => {
      return this.get(`/site/service-history/sla-summary?month=${encodeURIComponent(month)}`);
    },

    /**
     * Informe mensual A4 de SLA; el backend firma VIEW_SITE_SLA_REPORT (RF-04).
     * @param {string} month - `YYYY-MM`
     * @returns {Promise<Object>}
     */
    getMonthlySlaReport: (month) => {
      return this.get(`/site/service-history/sla-report?month=${encodeURIComponent(month)}`);
    },

    /**
     * Albarán A4 proyectado de una incidencia terminada (RF-03, Q1).
     * @param {number|string} incidentId
     * @param {number|string|null} [sheetId=null]
     * @returns {Promise<Object>}
     */
    getServiceSheet: (incidentId, sheetId = null) => {
      const suffix = sheetId !== null && sheetId !== undefined && String(sheetId).trim() !== ''
        ? `?sheet_id=${encodeURIComponent(sheetId)}`
        : '';
      return this.get(`/site/incidents/${encodeURIComponent(incidentId)}/service-sheet${suffix}`);
    }
  };

  /**
   * 3b. Encuesta de satisfacción de la sede (Módulo 20, contratos §10.1).
   *
   * Dos únicas llamadas: descubrir los servicios resueltos sin valorar —con el
   * total real en `pending_total`, no el recorte de 20— y valorar el episodio
   * vigente de una avería. La sede viaja en el token: ninguna de las dos recibe
   * ni envía código de centro.
   */
  satisfaction = {
    /**
     * Episodios pendientes de valorar de la sede autenticada (RF-05.1, R3).
     * @returns {Promise<{items: Array<Object>, pending_total: number}>}
     */
    getPending: () => {
      return this.get('/location/satisfaction-surveys/pending');
    },

    /**
     * Puntúa el episodio de resolución vigente de la avería (RF-02.1).
     * @param {number|string} incidentId
     * @param {{rating: number, comment?: string}} payload
     * @returns {Promise<Object>}
     */
    submit: (incidentId, payload = {}) => {
      return this.post(`/location/incidents/${encodeURIComponent(incidentId)}/satisfaction-survey`, payload);
    }
  };

  /**
   * 3a. Notification Center: Outbox & Corporate Emergency Channel (Módulo 14).
   *
   * Superficie de Coordinación para supervisar la bandeja de salida garantizada
   * (RF-06.3), reencolar o cancelar envíos con destino refrescado (RF-06.4) y
   * configurar y probar el Webhook corporativo (RF-06.5). Las rutas y los sobres
   * son los del contrato técnico §4.1 a §4.6; el cliente devuelve `data` ya
   * desenvuelto, igual que el resto de dominios.
   */
  notifications = {
    /**
     * Lists the outbox with summary counters, filters and pagination (RF-06.3).
     * @param {Object} [filters={}] - { status, channel, priority, ticket_code, limit, offset }
     * @returns {Promise<{summary: Object, items: Array<Object>, pagination: Object}>}
     */
    getOutbox: (filters = {}) => {
      const allowed = ['status', 'channel', 'priority', 'ticket_code', 'limit', 'offset'];
      const params = new URLSearchParams();
      for (const key of allowed) {
        const value = filters[key];
        if (value !== undefined && value !== null && String(value).trim() !== '') {
          params.append(key, String(value).trim());
        }
      }
      const qs = params.toString() ? `?${params.toString()}` : '';
      return this.get(`/coordinator/notifications/outbox${qs}`);
    },

    /**
     * Requeues one failed notification, refreshing its recipient with the current
     * site mailbox or webhook URL (RF-06.4).
     * @param {number|string} id
     * @returns {Promise<Object>}
     */
    retryItem: (id) => {
      return this.post(`/coordinator/notifications/outbox/${encodeURIComponent(id)}/retry`);
    },

    /**
     * Requeues every notification currently in FAILED_PERMANENT (RF-06.4).
     * @returns {Promise<{retried_count: number, retried_ids: Array<number>}>}
     */
    retryAllFailed: () => {
      return this.post('/coordinator/notifications/outbox/retry-all-failed');
    },

    /**
     * Cancels a pending or failed notification, documenting the reason (RF-06.4).
     * @param {number|string} id
     * @param {string|null} [reason=null]
     * @returns {Promise<Object>}
     */
    cancelItem: (id, reason = null) => {
      const trimmed = reason === null || reason === undefined ? '' : String(reason).trim();
      return this.post(
        `/coordinator/notifications/outbox/${encodeURIComponent(id)}/cancel`,
        trimmed !== '' ? { reason: trimmed } : {}
      );
    },

    /**
     * Reads the corporate emergency channel set-up and the active on-call list (RF-06.5).
     * @returns {Promise<Object>}
     */
    getSettings: () => {
      return this.get('/coordinator/notifications/settings');
    },

    /**
     * Saves the corporate emergency channel (webhook name, HTTPS URL and switch).
     * The server re-validates the destination against SSRF (RF-06.5.1).
     * @param {{webhook_name?: string, webhook_url?: string|null, is_webhook_enabled: boolean}} payload
     * @returns {Promise<Object>}
     */
    updateSettings: (payload = {}) => {
      const body = {
        is_webhook_enabled: Boolean(payload.is_webhook_enabled)
      };
      if (payload.webhook_name !== undefined && payload.webhook_name !== null) {
        body.webhook_name = String(payload.webhook_name).trim();
      }
      if (payload.webhook_url !== undefined && payload.webhook_url !== null) {
        const url = String(payload.webhook_url).trim();
        body.webhook_url = url;
      }
      return this.put('/coordinator/notifications/settings', body);
    },

    /**
     * Runs the interactive connection test against the corporate channel, with the
     * 5-second timeout enforced by the server (RF-06.5.2).
     * @param {{webhook_name?: string, webhook_url?: string}} [payload={}]
     * @returns {Promise<{test_passed: boolean, status: string, http_code: ?number, duration_ms: number, tested_at: string, error: ?string}>}
     */
    testWebhook: (payload = {}) => {
      const body = {};
      if (payload.webhook_name !== undefined && payload.webhook_name !== null && String(payload.webhook_name).trim() !== '') {
        body.webhook_name = String(payload.webhook_name).trim();
      }
      if (payload.webhook_url !== undefined && payload.webhook_url !== null && String(payload.webhook_url).trim() !== '') {
        body.webhook_url = String(payload.webhook_url).trim();
      }
      return this.post('/coordinator/notifications/settings/test-webhook', body);
    }
  };

  /**
   * 3. Incidents (Reporting, Comments, Reopening)
   */
  incidents = {
    /**
     * Reports a new machine incident (RF-02, RF-03).
     * Supports both plain JSON object or FormData with attached image.
     * @param {Object|FormData} payload
     * @returns {Promise<Object>}
     */
    create: (payload) => {
      return this.post('/incidents', payload);
    },

    /**
     * Retrieves the site-scoped conversation thread of an incident by its ticket code
     * (Módulo 10, RF-01.2, RF-01.3). The server filters internal notes out, so a site
     * manager never receives them (RNF-01, Art. V.4).
     * @param {string} ticketCode e.g. 'TICK-2026-00142' (accepts an optional leading '#')
     * @param {{limit?: number|string, beforeId?: number|string|null}} [params={}]
     * @returns {Promise<Object>} IncidentCommentThreadDto
     */
    getComments: (ticketCode, params = {}) => {
      return this.get(`/incidents/${encodeURIComponent(ticketCode)}/comments${buildCommentQuery(params)}`);
    },

    /**
     * Adds a public comment or additional photo to an active incident (RF-02 / EARS 2.3;
     * Módulo 10, RF-03.2, RF-04.1). Accepts a JSON payload `{ comment_text }` or a
     * `FormData` instance for atomic multipart upload with an optional photo.
     * @param {string} ticketCode
     * @param {Object|FormData} formDataOrJson
     * @returns {Promise<Object>} Updated IncidentCommentThreadDto
     */
    addComment: (ticketCode, formDataOrJson) => {
      return this.post(
        `/incidents/${encodeURIComponent(ticketCode)}/comments`,
        normalizeCommentBody(formDataOrJson)
      );
    },

    /**
     * Reopens an incident within 48h warranty window (RF-09).
     * @param {string} ticketCode
     * @param {string} reason
     * @returns {Promise<Object>}
     */
    reopen: (ticketCode, reason) => {
      return this.post(`/incidents/${encodeURIComponent(ticketCode)}/reopen`, { reason });
    }
  };

  /**
   * 3c. Troubleshooting Guides (Módulo 28, RF-01, RF-04, RF-05)
   */
  getTroubleshootingGuidesByModel(machineModel, breakdownType = null, machineType = null, machineId = null) {
    const params = new URLSearchParams();
    params.set('machine_model', String(machineModel ?? ''));
    if (breakdownType) {
      params.set('breakdown_type', String(breakdownType));
    }
    if (machineType) {
      params.set('machine_type', String(machineType));
    }
    if (machineId !== null && machineId !== undefined && String(machineId).trim() !== '') {
      params.set('machine_id', String(machineId).trim());
    }

    return this.get(`/troubleshooting-guides/by-model?${params.toString()}`);
  }

  /**
   * Catálogo administrativo con cobertura del parque (contrato §3.3, QA 1).
   * @param {{machine_model?: string, breakdown_type?: string, status?: string, search?: string}} [filters={}]
   * @returns {Promise<{coverage_summary: Object, guides: Array<Object>}>}
   */
  getCoordinatorTroubleshootingGuides(filters = {}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== null && value !== '') {
        params.append(key, String(value));
      }
    }
    const qs = params.toString() ? `?${params.toString()}` : '';

    return this.get(`/coordinator/troubleshooting-guides${qs}`);
  }

  /** Alta auditada de una guía rápida (contrato §3.4, RF-04.1). */
  createTroubleshootingGuide(payload = {}) {
    return this.post('/coordinator/troubleshooting-guides', payload);
  }

  /** Edición de los campos mutables de una guía (contrato §3.5, C1). */
  updateTroubleshootingGuide(guideId, payload = {}) {
    return this.put(
      `/coordinator/troubleshooting-guides/${encodeURIComponent(guideId)}`,
      payload
    );
  }

  /** Baja o reactivación lógica auditada (contrato §3.6, Art. III.1). */
  updateTroubleshootingGuideStatus(guideId, isActive) {
    return this.patch(
      `/coordinator/troubleshooting-guides/${encodeURIComponent(guideId)}/status`,
      { is_active: Boolean(isActive) }
    );
  }

  /**
   * 4. Coordinator Operations (Triage, Assignment, Cancellation)
   */
  coordinator = {
    /**
     * Retrieves global incidents list with filtering and SLA tracking (RF-05, RF-11).
     * @param {Object} [filters={}] - { status, urgency, location_id, machine_id, technician_id }
     * @returns {Promise<Array<Object>>}
     */
    getIncidents: (filters = {}) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(filters)) {
        if (value !== undefined && value !== null && value !== '') {
          params.append(key, String(value));
        }
      }
      const qs = params.toString() ? `?${params.toString()}` : '';
      return this.get(`/coordinator/incidents${qs}`);
    },

    /**
     * Ranking explicado de técnicos idóneos para una avería (Módulo 17, RF-04.1, contrato §3.6).
     *
     * Devuelve `{ incident, recommendation, ranked_technicians }`: la recomendación declara
     * el escalado sanitario y la zona desatendida, y cada puesto trae su desglose, sus
     * insignias y la distancia de referencia. El panel de triaje lo usa para destacar al
     * sugerido y para saber cuándo el descarte exige justificación (Art. V.1).
     * @param {number|string} incidentId
     * @returns {Promise<Object>}
     */
    getSuggestedTechnicians: (incidentId) => {
      return this.get(`/coordinator/incidents/${encodeURIComponent(incidentId)}/suggested-technicians`);
    },

    /**
     * Escalafón de reponedores de la zona de la sede, con el #1 recomendado
     * (Módulo 36, RF-02.1.1).
     * @param {number|string} incidentId
     * @returns {Promise<Array<Object>>}
     */
    getSuggestedRestockers: (incidentId) => {
      return this.get(`/coordinator/incidents/${encodeURIComponent(incidentId)}/suggested-restockers`);
    },

    /**
     * Conmuta el nivel operativo del expediente y asigna su custodio (Módulo 36,
     * RF-05.3).
     * @param {number|string} incidentId
     * @param {'L1_RESTOCKER'|'L2_SAT'} dispatchLevel
     * @param {number|string} assigneeId
     * @param {string} [level1IssueType] Motivo L1 del despacho manual (H-36-07)
     * @param {string|null} [urgencyOverride] Urgencia final elegida (opcional)
     * @param {string|null} [urgencyReason] Motivo obligatorio si se reclasifica
     * @returns {Promise<Object>}
     */
    changeDispatchLevel: (
      incidentId,
      dispatchLevel,
      assigneeId,
      level1IssueType = '',
      urgencyOverride = null,
      urgencyReason = null
    ) => {
      const payload = {
        dispatch_level: dispatchLevel,
        assignee_id: Number(assigneeId)
      };
      if (level1IssueType) {
        payload.level1_issue_type = level1IssueType;
      }
      if (urgencyOverride) {
        payload.urgency_override = urgencyOverride;
      }
      if (urgencyReason) {
        payload.urgency_override_reason = urgencyReason;
      }

      return this.post(`/coordinator/incidents/${encodeURIComponent(incidentId)}/dispatch-level`, payload);
    },

    /**
     * Assigns incident to a technician, with optional urgency reclassification (RF-05).
     * @param {number|string} incidentId
     * @param {number|string} technicianId
     * @param {string|null} [urgency=null]
     * @param {string|null} [urgencyReason=null]
     * @returns {Promise<Object>}
     */
    assignTechnician: (incidentId, technicianId, urgency = null, urgencyReason = null, reassignmentReason = null, overrideJustification = null) => {
      const body = {
        technician_id: Number(technicianId)
      };
      if (urgency) {
        body.urgency = urgency;
        body.urgency_override = urgency;
      }
      if (urgencyReason) {
        body.urgency_reason = urgencyReason;
        body.urgency_override_reason = urgencyReason;
      }
      if (reassignmentReason) {
        // Canonical key of the endpoint plus the compact alias of the technical plan (§2.2).
        body.reassignment_reason = reassignmentReason;
        body.reason = reassignmentReason;
      }
      if (overrideJustification) {
        // Art. V.1: la justificación del descarte sanitario convive con el motivo de
        // reasignación; una razona la cadena de frío y el otro el cambio de titular.
        body.override_justification = String(overrideJustification);
      }
      return this.patch(`/coordinator/incidents/${incidentId}/assign`, body);
    },

    /**
     * Cancels an incident with mandatory reason (Soft Delete) (RF-06).
     * @param {number|string} incidentId
     * @param {string} cancellationReason
     * @returns {Promise<Object>}
     */
    cancelIncident: (incidentId, cancellationReason) => {
      return this.patch(`/coordinator/incidents/${incidentId}/cancel`, {
        cancellation_reason: cancellationReason
      });
    },

    /**
     * Pauses an incident on "Pendiente de Información" with SLA freeze (Módulo 11, RF-01).
     * @param {number|string} incidentId
     * @param {string} reasonCategory
     * @param {string} reasonText
     * @returns {Promise<Object>} IncidentPauseResponseDto
     */
    pauseIncidentPendingInfo: (incidentId, reasonCategory, reasonText) => {
      return this.post(`/coordinator/incidents/${encodeURIComponent(incidentId)}/pause-pending-info`, {
        reason_category: reasonCategory,
        reason_text: reasonText
      });
    },

    /**
     * Resumes an incident from "Pendiente de Información" (Módulo 11, RF-02.2, RF-02.3).
     * Target status is optional and defaults to ASSIGNED (or IN_PROGRESS); REGISTERED
     * re-enters the assignment queue and is only legal when the incident has no
     * responsible technician (cierre de F-5, §6.4).
     * @param {number|string} incidentId
     * @param {string|null} [targetStatus='ASSIGNED']
     * @param {string|null} [resumeNote=null]
     * @returns {Promise<Object>} IncidentPauseResponseDto
     */
    resumeIncidentPendingInfo: (incidentId, targetStatus = 'ASSIGNED', resumeNote = null) => {
      const body = {};
      if (targetStatus !== null && targetStatus !== undefined && targetStatus !== '') {
        body.target_status = targetStatus;
      }
      if (resumeNote !== null && resumeNote !== undefined && String(resumeNote).trim() !== '') {
        body.resume_note = String(resumeNote).trim();
      }
      return this.post(`/coordinator/incidents/${encodeURIComponent(incidentId)}/resume-pending-info`, body);
    },

    /**
     * Cancels an incident after prolonged client inactivity (72 business hours) (Módulo 11, RF-04.3).
     * @param {number|string} incidentId
     * @param {string} cancellationReason
     * @returns {Promise<Object>}
     */
    cancelIncidentInactivity: (incidentId, cancellationReason) => {
      return this.post(`/coordinator/incidents/${encodeURIComponent(incidentId)}/cancel-inactivity`, {
        cancellation_reason: cancellationReason
      });
    },

    /**
     * Retrieves the enriched detail file of one incident for the triage modal (Módulo 09, RF-01).
     * @param {number|string} incidentId Incident id or ticket code with optional '#'.
     * @returns {Promise<Object>}
     */
    getIncidentDetail: (incidentId) => {
      return this.get(`/coordinator/incidents/${encodeURIComponent(incidentId)}/detail`);
    },

    /**
     * Lee el albarán de servicio de cualquier avería (Módulo 19, RF-05, RD-17).
     *
     * La coordinación alcanza cualquier expediente; el cliente no duplica esa decisión.
     * @param {number|string} incidentId
     * @param {number|string|null} [sheetId=null] Hoja histórica concreta del historial
     * @returns {Promise<Object>}
     */
    getServiceSheet: (incidentId, sheetId = null) => {
      const hasSheetId = sheetId !== null && sheetId !== undefined && sheetId !== '';
      const qs = hasSheetId ? `?sheet_id=${encodeURIComponent(sheetId)}` : '';
      return this.get(`/coordinator/incidents/${encodeURIComponent(incidentId)}/service-sheet${qs}`);
    },

    /**
     * Retrieves the full conversation thread of an incident (public comments and internal
     * workshop notes) for the operations coordinator (Módulo 10, RF-01.2, RF-02.3).
     * @param {number|string} incidentId Incident id or ticket code with optional '#'.
     * @param {{limit?: number|string, beforeId?: number|string|null}} [params={}]
     * @returns {Promise<Object>} IncidentCommentThreadDto
     */
    getComments: (incidentId, params = {}) => {
      return this.get(`/coordinator/incidents/${encodeURIComponent(incidentId)}/comments${buildCommentQuery(params)}`);
    },

    /**
     * Appends a coordinator comment or internal workshop note to the incident thread
     * (Módulo 09 RF-05; Módulo 10, RF-03.3, RF-04.1). Accepts a `FormData` instance for
     * atomic multipart upload with an optional photo, a plain JSON payload
     * `{ comment_text, is_internal? }`, or the retrospective `(incidentId, text, isInternal)`
     * shortcut used by the triage detail modal.
     * @param {number|string} incidentId Incident id or ticket code with optional '#'.
     * @param {FormData|Object|string} formDataOrJson
     * @param {boolean} [legacyIsInternal=false] Internal note flag for the text shortcut.
     * @returns {Promise<Object>} Updated IncidentCommentThreadDto
     */
    addComment: (incidentId, formDataOrJson, legacyIsInternal = false) => {
      return this.post(
        `/coordinator/incidents/${encodeURIComponent(incidentId)}/comments`,
        normalizeCommentBody(formDataOrJson, legacyIsInternal)
      );
    },

    /**
     * Retrieves all active locations with installed machines count (RF-FLEET-02).
     * @returns {Promise<Array<Object>>}
     */
    getLocations: () => {
      return this.get('/coordinator/locations');
    },

    /**
     * Retrieves machines installed at a specific location with operational status (RF-FLEET-03).
     * @param {number|string} locationId
     * @returns {Promise<{ location: Object, machines: Array<Object> }>}
     */
    getLocationMachines: (locationId) => {
      return this.get(`/coordinator/locations/${locationId}/machines`);
    },

    // Catálogo maestro y planograma por máquina (Módulo 32: RF-01–RF-05).
    getProducts: (filters = {}) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(filters)) {
        if (value !== undefined && value !== null && value !== '') {
          params.append(key, String(value));
        }
      }
      const qs = params.toString() ? `?${params.toString()}` : '';
      return this.get(`/coordinator/products${qs}`);
    },
    createProduct: (payload) => {
      return this.post('/coordinator/products', payload);
    },
    updateProduct: (productId, payload) => {
      return this.put(`/coordinator/products/${encodeURIComponent(productId)}`, payload);
    },
    changeProductStatus: (productId, isActive) => {
      return this.patch(`/coordinator/products/${encodeURIComponent(productId)}/status`, {
        is_active: Boolean(isActive)
      });
    },
    getMachinePlanogram: (machineId) => {
      return this.get(`/coordinator/machines/${encodeURIComponent(machineId)}/planogram`);
    },
    saveMachinePlanogram: (machineId, slots) => {
      return this.put(`/coordinator/machines/${encodeURIComponent(machineId)}/planogram`, { slots });
    },
    savePlanogramSlot: (machineId, slotCode, payload) => {
      return this.put(
        `/coordinator/machines/${encodeURIComponent(machineId)}/planogram/slots/${encodeURIComponent(slotCode)}`,
        payload
      );
    },
    deactivatePlanogramSlot: (machineId, slotCode) => {
      return this.delete(
        `/coordinator/machines/${encodeURIComponent(machineId)}/planogram/slots/${encodeURIComponent(slotCode)}`
      );
    },
    applyPlanogramPreset: (machineId, initialStockMode = 'ZERO') => {
      return this.post(`/coordinator/machines/${encodeURIComponent(machineId)}/planogram/apply-preset`, {
        initial_stock_mode: initialStockMode
      });
    },
    clonePlanogram: (machineId, sourceMachineId, initialStockMode = 'ZERO') => {
      return this.post(`/coordinator/machines/${encodeURIComponent(machineId)}/planogram/clone`, {
        source_machine_id: Number(sourceMachineId),
        initial_stock_mode: initialStockMode
      });
    },

    // Mantenimiento Preventivo (Módulo 05: RF-PREV-01, RF-PREV-02, RF-PREV-06)
    getPreventiveDashboard: () => {
      return this.get('/coordinator/preventive/dashboard');
    },
    getPreventiveOrders: (filters = {}) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(filters)) {
        if (value !== undefined && value !== null && value !== '') {
          params.append(key, String(value));
        }
      }
      const qs = params.toString() ? `?${params.toString()}` : '';
      return this.get(`/coordinator/preventive/orders${qs}`);
    },
    createPreventiveOrder: (payload) => {
      return this.post('/coordinator/preventive/orders', payload);
    },
    /**
     * Retrieves the integral detail file of one preventive order for the coordinator
     * ficha modal (Módulo 05, RF-PD-01). Read-only: one aggregated request, no writes.
     * @param {number|string} orderId Order id or order code (ej: PREV-2026-0001).
     * @returns {Promise<Object>}
     */
    getPreventiveOrderDetail: (orderId) => {
      return this.get(`/coordinator/preventive/orders/${encodeURIComponent(orderId)}/detail`);
    },
    generateDuePreventiveOrders: (horizonDays = 5) => {
      return this.post('/coordinator/preventive/generate-due', { horizon_days: Number(horizonDays) });
    },
    /**
     * Assigns or reassigns a preventive order. The justified reason is mandatory when the
     * order already had a different responsible technician (RF-PREV-02, EARS 2.6).
     */
    assignPreventiveOrder: (orderId, technicianId, scheduledDate, reassignmentReason = null) => {
      const body = {
        technician_id: Number(technicianId),
        scheduled_date: scheduledDate
      };
      if (reassignmentReason) {
        body.reassignment_reason = String(reassignmentReason);
      }
      return this.patch(`/coordinator/preventive/orders/${orderId}/assign`, body);
    },
    cancelPreventiveOrder: (orderId, reason) => {
      return this.patch(`/coordinator/preventive/orders/${orderId}/cancel`, {
        reason: String(reason)
      });
    },
    getPreventiveSettings: () => {
      return this.get('/coordinator/preventive/settings');
    },
    updatePreventiveSettings: (payload) => {
      return this.patch('/coordinator/preventive/settings', payload);
    },
    getMachinePreventiveConfig: (machineId) => {
      return this.get(`/coordinator/machines/${machineId}/preventive-config`);
    },
    updateMachinePreventiveConfig: (machineId, payload) => {
      return this.patch(`/coordinator/machines/${machineId}/preventive-config`, payload);
    },

    // Desgaste por uso (Módulo 40: RF-02, RF-06, RF-07, Q5, Q6)
    getWearRules: (filters = {}) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(filters)) {
        if (value !== undefined && value !== null && value !== '') {
          params.append(key, String(value));
        }
      }
      const qs = params.toString() ? `?${params.toString()}` : '';
      return this.get(`/coordinator/wear-rules${qs}`);
    },
    createWearRule: (payload) => {
      return this.post('/coordinator/wear-rules', payload);
    },
    updateWearRule: (ruleId, payload) => {
      return this.put(`/coordinator/wear-rules/${encodeURIComponent(ruleId)}`, payload);
    },
    getUsageWearOverview: (filters = {}) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(filters)) {
        if (value !== undefined && value !== null && value !== '') {
          params.append(key, String(value));
        }
      }
      const qs = params.toString() ? `?${params.toString()}` : '';
      return this.get(`/coordinator/usage-wear/overview${qs}`);
    },
    getMachineUsageWear: (machineId, pagination = {}) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(pagination)) {
        if (value !== undefined && value !== null && value !== '') {
          params.append(key, String(value));
        }
      }
      const qs = params.toString() ? `?${params.toString()}` : '';
      return this.get(`/coordinator/machines/${encodeURIComponent(machineId)}/usage-wear${qs}`);
    },
    recordUsageReading: (machineId, payload) => {
      return this.post(`/coordinator/machines/${encodeURIComponent(machineId)}/usage-readings`, payload);
    },
    voidUsageReading: (readingId, voidReason) => {
      return this.post(`/coordinator/usage-readings/${encodeURIComponent(readingId)}/void`, {
        void_reason: String(voidReason)
      });
    },
    resetMachineWear: (machineId, ruleId, resetReason) => {
      return this.post(
        `/coordinator/machines/${encodeURIComponent(machineId)}/wear/${encodeURIComponent(ruleId)}/reset`,
        { reset_reason: String(resetReason) }
      );
    },
    triggerUsageWearOrder: (machineId) => {
      return this.post(`/coordinator/machines/${encodeURIComponent(machineId)}/usage-wear/trigger`);
    },
    cancelUsageWearOrder: (orderId, cancellationReason) => {
      return this.post(`/coordinator/usage-wear/orders/${encodeURIComponent(orderId)}/cancel`, {
        cancellation_reason: String(cancellationReason)
      });
    },
    generateUsageWearOrders: () => {
      return this.post('/coordinator/preventive-orders/generate-usage-wear');
    },
    exportUsageWearCsv: (filters = {}) => {
      return this.downloadFile('/coordinator/usage-wear/export-csv', 'usage-wear.csv', filters);
    },

    /**
     * Operación del barrido sanitario (Módulo 11: T-PAUSE-41, RF-07). Lectura única: el
     * latido del barrido, la tendencia de 24 h, los expedientes aplazados por contención
     * de fila y el nivel de escalado cuando el aplazamiento persiste. Sin escrituras: el
     * seguimiento lo cierra el propio barrido en la primera pasada que ya no aplaza.
     * @returns {Promise<Object>}
     */
    getSanitarySweepContention: () => {
      return this.get('/coordinator/sanitary-sweep/contention');
    },

    // Máquinas y Personal para Mantenimiento y Operaciones (RF-02, RF-03)
    getMachines: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/machines${q ? `?${q}` : ''}`);
    },
    getUsers: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/users${q ? `?${q}` : ''}`);
    },

    // Libro registro de Actas de Merma APPCC (Módulo 29, RF-05.2, QA 4).
    // El panel y el CSV son exclusivos de Coordinación; el ajuste económico
    // exige justificación y se audita con el valor anterior y el nuevo.
    getCoordinatorSanitarySpoilageRecords: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/sanitary-spoilage-records${q ? `?${q}` : ''}`);
    },
    adjustCoordinatorSpoilageLossEstimate: (recordId, payload) => {
      return this.patch(
        `/coordinator/sanitary-spoilage-records/${encodeURIComponent(recordId)}/loss-estimate`,
        payload
      );
    },
    exportCoordinatorSanitarySpoilageCsv: (params = {}) => {
      return this.downloadFile(
        '/coordinator/sanitary-spoilage-records/export-csv',
        'actas_merma_appcc.csv',
        params
      );
    },

    // Retirada sanitaria transversal de lotes (Módulo 41, RF-02 a RF-08,
    // Q1=A, Q2=A, QA-3, QA-6, Art. V.4). Coordinación activa, cierra, anula,
    // depura la línea M33 y ejecuta en nombre de un actor designado; el cliente
    // nunca envía importes.
    getBatchRecallPreview: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/batch-recalls/preview${q ? `?${q}` : ''}`);
    },
    getBatchRecalls: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/batch-recalls${q ? `?${q}` : ''}`);
    },
    getBatchRecall: (campaignId) => {
      return this.get(`/coordinator/batch-recalls/${encodeURIComponent(campaignId)}`);
    },
    createBatchRecall: (payload) => {
      return this.post('/coordinator/batch-recalls', payload);
    },
    closeBatchRecall: (campaignId, payload = {}) => {
      return this.post(`/coordinator/batch-recalls/${encodeURIComponent(campaignId)}/close`, payload);
    },
    cancelBatchRecall: (campaignId, payload = {}) => {
      return this.post(`/coordinator/batch-recalls/${encodeURIComponent(campaignId)}/cancel`, payload);
    },
    getBatchRecallReport: (campaignId) => {
      return this.get(`/coordinator/batch-recalls/${encodeURIComponent(campaignId)}/report`);
    },
    exportBatchRecallCsv: (campaignId) => {
      return this.downloadFile(
        '/coordinator/batch-recalls/export-csv',
        'retiradas_sanitarias_lotes.csv',
        { campaign_id: campaignId }
      );
    },
    executeBatchRecallMachine: (machineId, payload) => {
      return this.post(`/coordinator/batch-recalls/machines/${encodeURIComponent(machineId)}/execute`, payload);
    },
    executeBatchRecallVanTarget: (targetId, payload) => {
      return this.post(`/coordinator/batch-recalls/van-targets/${encodeURIComponent(targetId)}/execute`, payload);
    },
    uploadBatchRecallEvidence: (photo, photoName = null) => {
      const formData = new FormData();
      formData.append('photo', photo, photoName || photo?.name || 'batch-recall-evidence');
      return this.upload('/coordinator/batch-recalls/evidence-photo', formData);
    },
    purgeBatchRecallOrderItem: (targetId, payload) => {
      return this.post(`/coordinator/batch-recalls/van-targets/${encodeURIComponent(targetId)}/purge-order-item`, payload);
    },

    // Gestión de Repuestos (Módulo 06 - RF-REP-01, RF-REP-02, RF-REP-08, RF-REP-09)
    getSparePartsCatalog: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/spare-parts${q ? `?${q}` : ''}`);
    },
    createSparePart: (payload) => {
      return this.post('/coordinator/spare-parts', payload);
    },
    updateSparePart: (id, payload) => {
      return this.put(`/coordinator/spare-parts/${id}`, payload);
    },
    toggleSparePartStatus: (id, isActive) => {
      return this.patch(`/coordinator/spare-parts/${id}/status`, { is_active: isActive });
    },
    getSparePartModels: () => {
      return this.get('/coordinator/spare-parts/models');
    },
    getSparePartsAnalytics: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/spare-parts/analytics${q ? `?${q}` : ''}`);
    },
    downloadSparePartsCsv: (params = {}) => {
      return this.downloadFile('/coordinator/spare-parts/export', 'repuestos_intervenciones.csv', params);
    },
    getSparePartsPendingReview: () => {
      return this.get('/coordinator/spare-parts/requests/pending-review');
    },

    // Bandeja de taller central (Módulo 27, RF-02 a RF-05).
    //
    // Cinco puertos y un solo recurso: la bandeja pagina y filtra en servidor, el
    // ciclo se mueve con tres mutaciones y la descarga conserva el token en la
    // cabecera. El componente no compone rutas ni serializa filtros.
    fetchCoordinatorWorkshopItems: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/workshop-items${q ? `?${q}` : ''}`);
    },
    receiveCoordinatorWorkshopItem: (id, payload = {}) => {
      return this.post(`/coordinator/workshop-items/${encodeURIComponent(id)}/receive`, payload);
    },
    startBenchCoordinatorWorkshopItem: (id) => {
      return this.post(`/coordinator/workshop-items/${encodeURIComponent(id)}/start-bench`, {});
    },
    resolveCoordinatorWorkshopItem: (id, payload) => {
      return this.post(`/coordinator/workshop-items/${encodeURIComponent(id)}/resolve`, payload);
    },
    exportCoordinatorWorkshopItemsCsv: (params = {}) => {
      return this.downloadFile(
        '/coordinator/workshop-items/export',
        'taller_piezas_recuperadas.csv',
        params
      );
    },

    // Stock de repuestos de las furgonetas (Módulo 18 - RF-03, RF-04.2)
    getVanStocks: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/van-stocks${q ? `?${q}` : ''}`);
    },
    setVanStock: (payload) => {
      return this.put('/coordinator/van-stocks', payload);
    },

    // Órdenes de carga de producto y stock por lote (Módulo 33).
    //
    // La propuesta es una lectura pura; el ciclo se mueve con mutaciones
    // separadas y el ajuste de lote exige motivo en el servidor. Ninguna
    // proyección de esta superficie transporta costes ni precios.
    getRestockerVanStocks: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/restocker-van-stocks${q ? `?${q}` : ''}`);
    },
    getRestockVisits: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/restock-visits${q ? `?${q}` : ''}`);
    },
    getRestockVisit: (visitId) => {
      return this.get(`/coordinator/restock-visits/${encodeURIComponent(visitId)}`);
    },

    // Recaudación, cambio y arqueo de caja (Módulo 35).
    //
    // La lectura financiera es exclusiva de Coordinación; las mutaciones de
    // recepción y arqueo viajan separadas del listado para que el componente no
    // conozca las rutas ni confunda una transición con una recarga de KPIs.
    getCashCollections: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/cash-collections${q ? `?${q}` : ''}`);
    },
    getCashCollection: (collectionId) => {
      return this.get(`/coordinator/cash-collections/${encodeURIComponent(collectionId)}`);
    },
    deliverCashCollectionToVault: (collectionId) => {
      return this.post(`/coordinator/cash-collections/${encodeURIComponent(collectionId)}/deliver-to-vault`);
    },
    reconcileCashCollection: (collectionId, payload) => {
      return this.post(`/coordinator/cash-collections/${encodeURIComponent(collectionId)}/reconcile`, payload);
    },
    getCashCollectionReceptionReceipt: (collectionId) => {
      return this.get(`/coordinator/cash-collections/${encodeURIComponent(collectionId)}/reception-receipt`);
    },
    exportCashCollectionsCsv: (params = {}) => {
      return this.downloadFile('/coordinator/cash-collections/export-csv', 'recaudaciones.csv', params);
    },

    // Libro EVA-DTS `.dex` (Módulo 39, RF-07.1/RF-07.2, C6, QA-2/QA-3/QA-5).
    //
    // La lectura financiera es exclusiva de Coordinación. El original solo
    // abandona el servidor por `/raw`; el alta manual sella la puerta
    // COORDINATOR_CONSOLE y la anulación es lógica, nunca un DELETE.
    getDexAudits: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/dex-audits${q ? `?${q}` : ''}`);
    },
    getDexAudit: (auditId) => {
      return this.get(`/coordinator/dex-audits/${encodeURIComponent(auditId)}`);
    },
    importDexAudit: (machineId, payload) => {
      return this.post(`/coordinator/machines/${encodeURIComponent(machineId)}/dex-audits`, payload);
    },
    downloadDexAuditRaw: (auditId, auditCode = 'volcado') => {
      return this.downloadFile(
        `/coordinator/dex-audits/${encodeURIComponent(auditId)}/raw`,
        `${auditCode}.dex`
      );
    },
    voidDexAudit: (auditId, payload) => {
      return this.post(`/coordinator/dex-audits/${encodeURIComponent(auditId)}/void`, payload);
    },
    exportDexAuditsCsv: (params = {}) => {
      return this.downloadFile('/coordinator/dex-audits/export-csv', 'dex-audits.csv', params);
    },
    adjustRestockerVanStock: (restockerId, payload) => {
      return this.put(`/coordinator/restocker-van-stocks/${encodeURIComponent(restockerId)}`, payload);
    },
    getProductLoadingProposal: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/product-loading-orders/proposal${q ? `?${q}` : ''}`);
    },
    getProductLoadingOrders: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/product-loading-orders${q ? `?${q}` : ''}`);
    },
    getProductLoadingOrder: (orderId) => {
      return this.get(`/coordinator/product-loading-orders/${encodeURIComponent(orderId)}`);
    },
    getProductLoadingPickingSheet: (orderId) => {
      return this.get(`/coordinator/product-loading-orders/${encodeURIComponent(orderId)}/picking-sheet`);
    },
    createProductLoadingOrder: (payload) => {
      return this.post('/coordinator/product-loading-orders', payload);
    },
    generateProductLoadingBatch: (payload = {}) => {
      return this.post('/coordinator/product-loading-orders/batch', payload);
    },
    updateProductLoadingOrder: (orderId, payload) => {
      return this.put(`/coordinator/product-loading-orders/${encodeURIComponent(orderId)}`, payload);
    },
    dispatchProductLoadingOrder: (orderId, payload) => {
      return this.post(`/coordinator/product-loading-orders/${encodeURIComponent(orderId)}/dispatch`, payload);
    },
    reconcileProductLoadingOrder: (orderId, payload) => {
      return this.post(`/coordinator/product-loading-orders/${encodeURIComponent(orderId)}/reconcile`, payload);
    },
    cancelProductLoadingOrder: (orderId, reason) => {
      return this.post(`/coordinator/product-loading-orders/${encodeURIComponent(orderId)}/cancel`, {
        cancel_reason: String(reason ?? '')
      });
    },

    // Planificador de rutas periódicas de carga (Módulo 37).
    //
    // La agenda versionada y la excepción diaria son superficies distintas: la
    // primera se lee/escribe por máquina y la segunda solo vive en un
    // `service_date`. El tablero es una lectura instantánea de un único día y no
    // se mezcla con el catálogo de agendas.
    getRestockSchedules: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/restock-schedules${q ? `?${q}` : ''}`);
    },
    createRestockSchedule: (payload) => {
      return this.post('/coordinator/restock-schedules', payload);
    },
    updateRestockSchedule: (machineId, payload) => {
      return this.put(`/coordinator/restock-schedules/machine/${encodeURIComponent(machineId)}`, payload);
    },
    bulkRestockSchedules: (payload) => {
      return this.post('/coordinator/restock-schedules/bulk', payload);
    },
    deactivateRestockSchedule: (scheduleId) => {
      return this.patch(`/coordinator/restock-schedules/${encodeURIComponent(scheduleId)}/deactivate`);
    },
    getRestockRouteDay: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/restock-route/day${q ? `?${q}` : ''}`);
    },
    createRestockRouteOverride: (payload) => {
      return this.post('/coordinator/restock-route/overrides', payload);
    },
    revokeRestockRouteOverride: (overrideId) => {
      return this.post(`/coordinator/restock-route/overrides/${encodeURIComponent(overrideId)}/revoke`);
    },

    // Órdenes de carga de furgoneta (Módulo 23, contrato §5.2 a §5.9).
    //
    // El pre-cálculo y el ciclo del albarán son superficies distintas: la propuesta
    // es una lectura que jamás persiste nada y la orden es la mutación auditada.
    // Se mantienen como métodos separados para que el componente no tenga que
    // conocer ni las rutas ni la forma en que viajan los filtros.
    getVanRestockProposals: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/van-restock-orders/proposals${q ? `?${q}` : ''}`);
    },
    getVanRestockOrders: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/van-restock-orders${q ? `?${q}` : ''}`);
    },
    getVanRestockOrder: (orderId) => {
      return this.get(`/coordinator/van-restock-orders/${encodeURIComponent(orderId)}`);
    },
    createVanRestockOrder: (payload) => {
      return this.post('/coordinator/van-restock-orders', payload);
    },
    generateVanRestockBatch: (payload = {}) => {
      return this.post('/coordinator/van-restock-orders/generate-batch', payload);
    },
    updateVanRestockOrder: (orderId, payload) => {
      return this.put(`/coordinator/van-restock-orders/${encodeURIComponent(orderId)}`, payload);
    },
    dispatchVanRestockOrder: (orderId, payload) => {
      return this.post(`/coordinator/van-restock-orders/${encodeURIComponent(orderId)}/dispatch`, payload);
    },
    cancelVanRestockOrder: (orderId, cancellationReason) => {
      return this.post(`/coordinator/van-restock-orders/${encodeURIComponent(orderId)}/cancel`, {
        cancellation_reason: String(cancellationReason ?? '')
      });
    },

    // Gestión de Reintegros e Importe Retenido (Módulo 08 - RF-REF-03, RF-REF-07, RF-REF-08)
    /**
     * Retrieves the global refund inbox with full financial detail and filters.
     * @param {Object} [filters={}] - { status, location_id, machine_id, requires_approval_only, stranded_only, incident_status, from, to, limit, offset }
     * @returns {Promise<Object>}
     */
    getRefunds: (filters = {}) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(filters)) {
        if (value !== undefined && value !== null && value !== '') {
          params.append(key, String(value));
        }
      }
      const qs = params.toString() ? `?${params.toString()}` : '';
      return this.get(`/coordinator/refunds${qs}`);
    },

    /**
     * Grants the formal double approval of the final payable amount (RF-REF-03).
     * @param {number|string} refundId
     * @param {number} approvedAmount
     * @param {string} [notes='']
     * @returns {Promise<Object>}
     */
    approveRefund: (refundId, approvedAmount, notes = '') => {
      return this.post(`/coordinator/refunds/${encodeURIComponent(refundId)}/approve`, {
        approved_amount: Number(approvedAmount),
        notes: String(notes ?? '')
      });
    },

    /**
     * Registers the digital settlement together with its bank/payment reference (RF-REF-07).
     * @param {number|string} refundId
     * @param {string} paymentReference
     * @param {number|null} [paidAmount=null] Defaults server-side to the approved amount.
     * @returns {Promise<Object>}
     */
    payRefund: (refundId, paymentReference, paidAmount = null) => {
      const body = { payment_reference: String(paymentReference ?? '') };
      if (paidAmount !== null && paidAmount !== undefined && paidAmount !== '') {
        body.paid_amount = Number(paidAmount);
      }
      return this.post(`/coordinator/refunds/${encodeURIComponent(refundId)}/pay`, body);
    },

    /**
     * Rejects a claim with a mandatory written justification of at least 20 characters (RF-REF-08).
     * @param {number|string} refundId
     * @param {string} rejectionReason
     * @returns {Promise<Object>}
     */
    rejectRefund: (refundId, rejectionReason) => {
      return this.post(`/coordinator/refunds/${encodeURIComponent(refundId)}/reject`, {
        rejection_reason: String(rejectionReason ?? '')
      });
    },

    /**
     * Regularizes a case stranded in PENDING_INSPECTION by filing its balance
     * verdict from Coordination, when the incident was cancelled or the
     * technician can no longer reach the machine (RF-REF-04, RF-REF-09).
     * @param {number|string} refundId
     * @param {{finding: string, recoveredAmount?: number|null, cashCustodyAction?: string|null, receptionistName?: string, justification?: string}} payload
     * @returns {Promise<Object>}
     */
    regularizeRefund: (refundId, payload = {}) => {
      const body = {
        finding: String(payload.finding ?? '')
      };

      if (payload.recoveredAmount !== undefined && payload.recoveredAmount !== null && payload.recoveredAmount !== '') {
        body.recovered_amount = Number(payload.recoveredAmount);
      }

      if (payload.cashCustodyAction) {
        body.cash_custody_action = String(payload.cashCustodyAction);
      }

      if (payload.receptionistName) {
        body.receptionist_name = String(payload.receptionistName);
      }

      if (payload.justification) {
        body.justification = String(payload.justification);
      }

      return this.post(`/coordinator/refunds/${encodeURIComponent(refundId)}/regularize`, body);
    },

    // Zonificación operativa (Módulo 17: RF-01, RF-02, RF-03). El catálogo devuelve las
    // zonas con sus contadores y la lista de códigos postales vigentes; el traslado de CP
    // puede responder 409 y el coordinador confirma con `confirm_transfers`.
    /**
     * Catálogo completo de zonas (activas e inactivas) con sus contadores y la lista de
     * códigos postales vigentes; incluye el trabajo pendiente de configuración
     * (`unassigned_locations_count`).
     * @param {{include_inactive?: boolean|string}} [params={}]
     * @returns {Promise<{zones: Array<Object>, unassigned_locations_count: number}>}
     */
    getZones: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/zones${q ? `?${q}` : ''}`);
    },
    createZone: (payload) => {
      return this.post('/coordinator/zones', payload);
    },
    getZone: (zoneId) => {
      return this.get(`/coordinator/zones/${encodeURIComponent(zoneId)}`);
    },
    updateZone: (zoneId, payload) => {
      return this.put(`/coordinator/zones/${encodeURIComponent(zoneId)}`, payload);
    },
    /**
     * Asigna o sustituye en bloque los códigos postales de una zona (RF-01.2, QA 4).
     * Sin `confirmTransfers` un traslado responde 409 con `error.conflicts`.
     */
    assignZonePostalCodes: (zoneId, postalCodes, confirmTransfers = false) => {
      const body = { postal_codes: postalCodes };
      if (confirmTransfers) {
        body.confirm_transfers = true;
      }
      return this.post(`/coordinator/zones/${encodeURIComponent(zoneId)}/postal-codes`, body);
    },
    /**
     * Vincula a un técnico al cuadrante de la zona como titular (`isPrimary`) o suplente
     * (RF-02.1). Un segundo titular vivo exige `confirmPrimaryOverride` (QA 9).
     */
    assignZoneTechnician: (zoneId, technicianId, isPrimary = false, confirmPrimaryOverride = false) => {
      const body = {
        technician_id: Number(technicianId),
        is_primary: Boolean(isPrimary)
      };
      if (confirmPrimaryOverride) {
        body.confirm_primary_override = true;
      }
      return this.post(`/coordinator/zones/${encodeURIComponent(zoneId)}/technicians`, body);
    },
    /**
     * Baja lógica del cuadrante (RF-02.2 / QA 10): la vinculación se extingue con
     * `removed_at` y el histórico se conserva.
     */
    removeZoneTechnician: (zoneId, technicianId) => {
      return this.delete(`/coordinator/zones/${encodeURIComponent(zoneId)}/technicians/${encodeURIComponent(technicianId)}`);
    },
    /**
     * Cuadrante vivo de una zona con la identidad de cada técnico (RF-02.3 / QA 15).
     * Se pide al abrir el modal: el catálogo solo publica contadores para no pagar una
     * consulta por zona (RNF-01).
     * @returns {Promise<{zone_id: number, technicians: Array<Object>}>}
     */
    getZoneTechnicians: (zoneId) => {
      return this.get(`/coordinator/zones/${encodeURIComponent(zoneId)}/technicians`);
    },
    /**
     * Consulta inversa del cuadrante (RF-02.3 / QA 15): cada técnico con sus zonas vivas.
     * Un técnico activo sin zona viaja con `zones: []`, que es trabajo pendiente, no un error.
     * @returns {Promise<{technicians: Array<Object>}>}
     */
    getTechnicianQuadrants: () => {
      return this.get('/coordinator/technicians/quadrants');
    },
    /**
     * Fuerza la zona de una sede (`manualOverride = true`) o restablece la herencia por
     * código postal (`false`) (RF-03.2).
     */
    overrideLocationZone: (locationId, zoneId, manualOverride = true) => {
      const body = { is_manual_override: Boolean(manualOverride) };
      if (zoneId !== null && zoneId !== undefined && zoneId !== '') {
        body.zone_id = Number(zoneId);
      }
      return this.post(`/coordinator/locations/${encodeURIComponent(locationId)}/override-zone`, body);
    },

    /**
     * Rectifica las marcas horarias de un turno cerrado (Módulo 22, RF-03, contrato §5.3).
     * El motivo exige al menos 20 caracteres reales (Art. V.1); la respuesta trae la sesión
     * con sus marcas originales intactas y las métricas recalculadas.
     * @param {number|string} shiftId
     * @param {{started_at: string, closed_at: string, meal_break_seconds: number, reason: string}} payload
     * @returns {Promise<Object>}
     */
    adjustShift: (shiftId, payload) => {
      return this.patch(`/coordinator/shifts/${encodeURIComponent(shiftId)}/adjust`, payload);
    },

    /**
     * Bitácora inmutable de eventos de una sesión (Módulo 22, RF-01.1, contrato §5.4).
     * @param {number|string} shiftId
     * @returns {Promise<{logs: Array<Object>}>}
     */
    getShiftLogs: (shiftId) => {
      return this.get(`/coordinator/shifts/${encodeURIComponent(shiftId)}/logs`);
    }
  };

  /**
   * 4b. Restocker Operations (Módulo 32: lectura territorial del planograma)
   *
   * El backend resuelve el `user_id` del token y devuelve 403 fuera de las
   * zonas vivas del reponedor. La proyección omite coste y margen (Art. V.4).
   */
  restocker = {
    /**
     * Visitas de reposición in situ del propio reponedor (Módulo 34, RF-05.1).
     * La respuesta omite costes y márgenes (Art. V.4).
     * @param {{machine_id?: number|string, status?: string, limit?: number|string}} [params={}]
     * @returns {Promise<Object>}
     */
    getVisits: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/restocker/visits${q ? `?${q}` : ''}`);
    },

    /**
     * Registro idempotente de una visita in situ (Módulo 34, RF-02/RF-03/D4).
     * @param {number|string} machineId
     * @param {Object} payload
     * @returns {Promise<Object>}
     */
    createRestockVisit: (machineId, payload) => {
      return this.post(`/restocker/machines/${encodeURIComponent(machineId)}/visits`, payload);
    },

    // Retirada sanitaria de lotes del reponedor (Módulo 41, RF-03 a RF-06,
    // C3, QA-1, QA-6, Art. V.4 y Art. V.5). El actor sale del token y la
    // ejecución exige conexión; la foto se sube por el canal de evidencias.
    getPendingBatchRecalls: () => {
      return this.get('/restocker/batch-recalls/pending');
    },
    executeBatchRecallMachine: (machineId, payload) => {
      return this.post(`/restocker/batch-recalls/machines/${encodeURIComponent(machineId)}/execute`, payload);
    },
    executeBatchRecallVanTarget: (targetId, payload) => {
      return this.post(`/restocker/batch-recalls/van-targets/${encodeURIComponent(targetId)}/execute`, payload);
    },

    /**
     * Sube la evidencia fotográfica de una visita (Art. V.5).
     * @param {(Blob|File)} photo
     * @param {string|null} [photoName=null]
     * @returns {Promise<Object>}
     */
    uploadVisitPhoto: (photo, photoName = null) => {
      const formData = new FormData();
      formData.append('photo', photo, photoName || photo?.name || 'visit-evidence');
      return this.upload('/restocker/visits/photo', formData);
    },

    /**
     * Archiva en auditoría un conflicto offline irresoluble (Módulo 34, C3).
     * @param {Object} payload
     * @returns {Promise<Object>}
     */
    dumpVisitConflict: (payload) => {
      return this.post('/restocker/visits/conflict-dump', payload);
    },

    /**
     * Último contador visible de una máquina del perímetro (Módulo 40, RF-06).
     * La proyección del Reponedor no incluye costes ni auditoría interna.
     * @param {number|string} machineId
     * @returns {Promise<Object>}
     */
    getLatestUsageReading: (machineId) => {
      return this.get(`/restocker/machines/${encodeURIComponent(machineId)}/usage-readings`);
    },

    /**
     * Captura manual opcional del contador global en unidades (Módulo 40, RF-06).
     * @param {number|string} machineId
     * @param {Object} payload
     * @returns {Promise<Object>}
     */
    recordUsageReading: (machineId, payload) => {
      return this.post(`/restocker/machines/${encodeURIComponent(machineId)}/usage-readings`, payload);
    },

    /**
     * Captura independiente de recaudación, cambio y conserjería (Módulo 35,
     * RF-02/RF-03, D1/D3). El `restock_visit_id` viaja nulo.
     * @param {number|string} machineId
     * @param {Object} payload
     * @returns {Promise<Object>}
     */
    createCashCollection: (machineId, payload) => {
      return this.post(`/restocker/machines/${encodeURIComponent(machineId)}/cash-collections`, payload);
    },

    /**
     * Historial propio de bolsas precintadas y cambios de ruta bajo Arqueo
     * Ciego (Módulo 35, RF-05.1, C2, Art. V.4).
     * @param {{machine_id?: number|string, status?: string, limit?: number|string}} [params={}]
     * @returns {Promise<Object>}
     */
    getCashCollections: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/restocker/cash-collections${q ? `?${q}` : ''}`);
    },

    /**
     * Comprobante limpio de entrega en conserjería (Módulo 35, QA 2).
     * @param {number|string} collectionId
     * @returns {Promise<Object>}
     */
    getCashCollectionReceptionReceipt: (collectionId) => {
      return this.get(`/restocker/cash-collections/${encodeURIComponent(collectionId)}/reception-receipt`);
    },

    /**
     * Archiva en auditoría una recaudación offline rechazada con 409
     * (Módulo 35, RF-05.1, C4, Art. III.3).
     * @param {Object} payload
     * @returns {Promise<Object>}
     */
    dumpCashCollectionConflict: (payload) => {
      return this.post('/restocker/cash-collections/conflict-dump', payload);
    },

    /**
     * Read-only planogram of a machine inside the restocker's live zones.
     * @param {number|string} machineId
     * @returns {Promise<Object>}
     */
    getMachinePlanogram: (machineId) => {
      return this.get(`/restocker/machines/${encodeURIComponent(machineId)}/planogram`);
    },

    /** Inicia la intervención de un aviso de Nivel 1 (Módulo 36, RF-03.1). */
    startL1Incident: (incidentId, payload = {}) => {
      return this.post(`/restocker/incidents/${encodeURIComponent(incidentId)}/start`, payload);
    },

    /** Resuelve in situ un aviso de Nivel 1 con taxonomía y textos mínimos (RF-03.2). */
    resolveL1Incident: (incidentId, payload) => {
      return this.post(`/restocker/incidents/${encodeURIComponent(incidentId)}/resolve`, payload);
    },

    /** Escala al SAT desde una máquina de las zonas vivas (RF-04.1, Art. V.5). */
    escalateMachineToSat: (machineId, payload) => {
      return this.post(`/restocker/machines/${encodeURIComponent(machineId)}/escalate-to-sat`, payload);
    },

    /**
     * Importa un volcado EVA-DTS `.dex` de una máquina de ruta (Módulo 39,
     * RF-03.2, D1/D2). El servidor es el único parser autoritativo y devuelve
     * la proyección sin CA3 ni importes por carril.
     * @param {number|string} machineId
     * @param {Object} payload
     * @returns {Promise<Object>}
     */
    importDexAudit: (machineId, payload) => {
      return this.post(`/restocker/machines/${encodeURIComponent(machineId)}/dex-audits`, payload);
    },

    /**
     * Historial de auditorías `.dex` de una máquina, en unidades y sin euros
     * por carril (Módulo 39, RF-04.3, Art. V.4).
     * @param {number|string} machineId
     * @returns {Promise<Object>}
     */
    getDexAudits: (machineId) => {
      return this.get(`/restocker/machines/${encodeURIComponent(machineId)}/dex-audits`);
    },

    /** Archiva un `.dex` offline rechazado sin borrar la evidencia (Módulo 39, C5). */
    dumpDexAuditConflict: (payload) => {
      return this.post('/restocker/dex-audits/conflict-dump', payload);
    },

    /** Archiva en auditoría una operación offline rechazada (C2, Art. III.3). */
    dumpIncidentConflict: (payload) => {
      return this.post('/restocker/incidents/conflict-dump', payload);
    },

    /**
     * Stock FEFO del propio reponedor autenticado (Módulo 33, RF-05.2, Art. V.4).
     * La respuesta no transporta costes ni márgenes.
     * @returns {Promise<Object>}
     */
    getVanStocks: () => {
      return this.get('/restocker/van-stocks');
    },

    /** Sube la evidencia fotográfica de una avería escalada (Art. V.5). */
    uploadIncidentPhoto: (photo, photoName = null) => {
      const formData = new FormData();
      formData.append('photo', photo, photoName || photo?.name || 'incident-evidence');
      return this.upload('/restocker/incidents/upload-photo', formData);
    },

    /**
     * Recepción en un toque de la orden propia en `DISPATCHED` (D3).
     * @param {number|string} orderId
     * @returns {Promise<Object>}
     */
    confirmLoadingOrder: (orderId) => {
      return this.post(`/restocker/product-loading-orders/${encodeURIComponent(orderId)}/confirm`, {});
    },

    /**
     * Liquidación al cierre de la orden propia (D3, QA 4, Art. V.1).
     * @param {number|string} orderId
     * @param {Object} payload
     * @returns {Promise<Object>}
     */
    reconcileLoadingOrder: (orderId, payload) => {
      return this.post(`/restocker/product-loading-orders/${encodeURIComponent(orderId)}/reconcile`, payload);
    },

    /**
     * Omisión de una parada de la ruta efectiva de hoy (Módulo 37, RF-05.1).
     * El backend exige motivo de 20..500 caracteres reales y resuelve el
     * reponedor desde el token; la mutación es idempotente por
     * `client_mutation_id`.
     * @param {number|string} machineId
     * @param {Object} payload
     * @returns {Promise<Object>}
     */
    skipRestockStop: (machineId, payload) => {
      return this.post(`/restocker/route/stops/${encodeURIComponent(machineId)}/skip`, payload);
    },

    /**
     * Archiva en auditoría una omisión offline rechazada de forma irreversible
     * (Módulo 37, C3, Art. III.3).
     * @param {Object} payload
     * @returns {Promise<Object>}
     */
    dumpRestockOverrideConflict: (payload) => {
      return this.post('/restocker/route/override-conflict-dump', payload);
    }
  };

  /**
   * 5. Field Technician Operations (Mobile Route, Intervention, Resolution)
   */
  technician = {
    /**
     * Retrieves the technician's assigned route (RF-07).
     *
     * Con `includeOpportunisticContext` la respuesta pasa del array indexado de
     * paradas al envoltorio del Módulo 16 (`{ stops, enabled_locations,
     * pending_critical_stops_other_locations }`), que es la forma que la vista de
     * ruta necesita para pintar la tarjeta de sede recién visitada sin romper los
     * contratos anteriores (plan §5, decisión 3).
     *
     * @param {{includeOpportunisticContext?: boolean, formOpenedWithinGrace?: boolean}} [options={}]
     * @returns {Promise<Array<Object>|Object>}
     */
    getMyRoute: (options = {}) => {
      const query = new URLSearchParams();
      if (options.includeOpportunisticContext === true) {
        query.set('include_opportunistic_context', '1');
      }
      if (options.formOpenedWithinGrace === true) {
        query.set('form_opened_within_grace', '1');
      }
      const q = query.toString();

      return this.get(`/technician/my-route${q ? `?${q}` : ''}`);
    },

    /**
     * Retrieves the operational machine catalog of a location enabled for the
     * authenticated technician (Módulo 16, RF-01.4). Each machine carries its
     * `opportunistic_action`: CREATE_NEW, ASSUME_DIRECT, ASSUME_WITH_CONFIRMATION,
     * REOPEN_IN_SITU, CURRENT_TECHNICIAN_IN_PROGRESS or BLOCKED_OTHER_TECH_IN_PROGRESS.
     * @param {number|string} locationId
     * @returns {Promise<Object>} LocationOpportunisticCatalogDto
     */
    getOpportunisticMachines: (locationId) => {
      return this.get(`/technician/locations/${encodeURIComponent(locationId)}/opportunistic-machines`);
    },

    /**
     * Registers a brand-new in-situ ticket and starts the intervention in one act
     * (Módulo 16, Flujo A, RF-04). Accepts a plain JSON payload or a `FormData`
     * instance when a photo is attached (Art. V.5).
     * @param {Object|FormData} payload
     * @returns {Promise<Object>} Created opportunistic incident
     */
    createOpportunisticIncident: (payload) => {
      return this.post('/technician/opportunistic/incidents', payload);
    },

    /**
     * Assumes, resumes or reopens in situ an existing ticket under the technician's
     * ownership (Módulo 16, Flujo B, RF-05).
     * @param {number|string} incidentId
     * @param {Object} [payload={}]
     * @returns {Promise<Object>} Updated or successor incident
     */
    assumeOpportunisticIncident: (incidentId, payload = {}) => {
      return this.post(`/technician/opportunistic/incidents/${encodeURIComponent(incidentId)}/assume`, payload);
    },

    /**
     * Importa un volcado EVA-DTS `.dex` de una parada del técnico (Módulo 39,
     * RF-03.2, D1/D2). El prefill económico nunca viaja a este rol.
     * @param {number|string} machineId
     * @param {Object} payload
     * @returns {Promise<Object>}
     */
    importDexAudit: (machineId, payload) => {
      return this.post(`/technician/machines/${encodeURIComponent(machineId)}/dex-audits`, payload);
    },

    /**
     * Historial `.dex` de la máquina en unidades, sin euros ni CA3
     * (Módulo 39, RF-04.3, Art. V.4).
     * @param {number|string} machineId
     * @returns {Promise<Object>}
     */
    getDexAudits: (machineId) => {
      return this.get(`/technician/machines/${encodeURIComponent(machineId)}/dex-audits`);
    },

    /** Archiva un `.dex` offline rechazado sin borrar la evidencia (Módulo 39, C5). */
    dumpDexAuditConflict: (payload) => {
      return this.post('/technician/dex-audits/conflict-dump', payload);
    },

    /**
     * Retrieves the read-only incident history of a machine the technician is
     * currently working on (RF-07 / EARS H.1-H.5, specs/technical/technician_machine_history_contracts.md).
     * @param {number|string} machineId
     * @returns {Promise<Object>}
     */
    getMachineHistory: (machineId) => {
      return this.get(`/technician/machines/${encodeURIComponent(machineId)}/history`);
    },

    /**
     * Retrieves the read-only detail of an incident the technician owns or that
     * belongs to a machine in the technician's route (Módulo 25, EARS 04.1).
     * Includes the frozen resolution and the previous classifications preserved
     * across guarantee reopenings; never exposes costs or refund data (Art. V.4).
     * @param {number|string} incidentId
     * @returns {Promise<Object>}
     */
    getIncidentDetail: (incidentId) => {
      return this.get(`/technician/incidents/${encodeURIComponent(incidentId)}/detail`);
    },

    /**
     * Retrieves privacy-safe refund claims for a route incident (T-REF-16, Art. V.4).
     * @param {number|string} incidentId
     * @returns {Promise<Object>}
     */
    getRefundInspection: (incidentId) => {
      return this.get(`/technician/incidents/${encodeURIComponent(incidentId)}/refund`);
    },

    /**
     * Retrieves the integral conversation thread of an incident assigned to the
     * authenticated technician: public comments plus internal workshop notes, with the
     * real names of the technical team (Módulo 10, RF-01.2, RF-02.3).
     * @param {number|string} incidentId
     * @param {{limit?: number|string, beforeId?: number|string|null}} [params={}]
     * @returns {Promise<Object>} IncidentCommentThreadDto
     */
    getComments: (incidentId, params = {}) => {
      return this.get(`/technician/incidents/${encodeURIComponent(incidentId)}/comments${buildCommentQuery(params)}`);
    },

    /**
     * Publishes a public comment or an internal workshop note on the assigned incident
     * (Módulo 10, RF-03.3, RF-04.1). Accepts a `FormData` instance for atomic multipart
     * upload with an optional photo, or a plain JSON payload `{ comment_text, is_internal? }`.
     * @param {number|string} incidentId
     * @param {FormData|Object} formDataOrJson
     * @returns {Promise<Object>} Updated IncidentCommentThreadDto
     */
    addComment: (incidentId, formDataOrJson) => {
      return this.post(
        `/technician/incidents/${encodeURIComponent(incidentId)}/comments`,
        normalizeCommentBody(formDataOrJson)
      );
    },

    /**
     * Retrieves the optimized route map with consolidated stops and navigation URLs (RF-MAP-05, RF-MAP-07).
     * @param {Object} [origin={}] Optional { origin_lat, origin_lng } device GPS coordinates.
     * @returns {Promise<Object>}
     */
    getRouteMap: (origin = {}) => {
      const pairs = Object.entries(origin).filter(([, value]) => value !== undefined && value !== null && value !== '');
      const q = new URLSearchParams(pairs).toString();
      return this.get(`/technician/route/map${q ? `?${q}` : ''}`);
    },

    /**
     * Starts intervention on an incident (transitions to EN_CURSO) (RF-07 / EARS 7.1).
     * @param {number|string} incidentId
     * @returns {Promise<Object>}
     */
    startIncident: (incidentId) => {
      return this.patch(`/technician/incidents/${incidentId}/start`);
    },

    /**
     * Pauses intervention pending replacement parts (RF-07, RF-REP-03, RF-REP-04).
     * @param {number|string} incidentId
     * @param {string|Object} payloadOrNote
     * @returns {Promise<Object>}
     */
    pauseIncident: (incidentId, payloadOrNote) => {
      if (typeof payloadOrNote === 'object' && payloadOrNote !== null) {
        return this.patch(`/technician/incidents/${incidentId}/pause`, payloadOrNote);
      }
      return this.patch(`/technician/incidents/${incidentId}/pause`, {
        parts_note: payloadOrNote,
        pending_parts_reason: payloadOrNote
      });
    },

    /**
     * Pauses an incident on "Pendiente de Información" with SLA freeze by the assigned technician (Módulo 11, RF-01).
     * @param {number|string} incidentId
     * @param {string} reasonCategory
     * @param {string} reasonText
     * @returns {Promise<Object>} IncidentPauseResponseDto
     */
    pauseIncidentPendingInfo: (incidentId, reasonCategory, reasonText) => {
      return this.post(`/technician/incidents/${encodeURIComponent(incidentId)}/pause-pending-info`, {
        reason_category: reasonCategory,
        reason_text: reasonText
      });
    },

    /**
     * Resumes an incident from "Pendiente de Información" in situ by the technician (Módulo 11, RF-02.2, RF-02.3).
     * Automatically transitions to IN_PROGRESS.
     * @param {number|string} incidentId
     * @param {string|null} [targetStatus=null] Optional target status ('IN_PROGRESS')
     * @param {string|null} [resumeNote=null] Optional note describing intervention resume
     * @returns {Promise<Object>} IncidentPauseResponseDto
     */
    resumeIncidentPendingInfo: (incidentId, targetStatus = null, resumeNote = null) => {
      const body = {};
      if (targetStatus !== null && targetStatus !== undefined && targetStatus !== '') {
        body.target_status = targetStatus;
      }
      if (resumeNote !== null && resumeNote !== undefined && String(resumeNote).trim() !== '') {
        body.resume_note = String(resumeNote).trim();
      }
      return this.post(`/technician/incidents/${encodeURIComponent(incidentId)}/resume-pending-info`, body);
    },

    /**
     * Resolves incident with strict validation and optional spare parts (RF-08, RF-REP-05, RF-REP-06).
     * @param {number|string} incidentId
     * @param {string|Object} payloadOrDiagnosis
     * @param {string|null} [actionTaken=null]
     * @returns {Promise<Object>}
     */
    resolveIncident: (incidentId, payloadOrDiagnosis, actionTaken = null) => {
      if (typeof payloadOrDiagnosis === 'object' && payloadOrDiagnosis !== null) {
        return this.post(`/technician/incidents/${incidentId}/resolve`, payloadOrDiagnosis);
      }
      return this.post(`/technician/incidents/${incidentId}/resolve`, {
        diagnosis: payloadOrDiagnosis,
        action_taken: actionTaken,
        resolution_diagnosis: payloadOrDiagnosis,
        resolution_action: actionTaken
      });
    },

    /**
     * Lee el albarán de servicio de una avería (Módulo 19, RF-04, RF-05, RD-17).
     *
     * El servidor autoriza: el técnico asignado o que firmó alguna hoja de la avería.
     * @param {number|string} incidentId
     * @param {number|string|null} [sheetId=null] Hoja histórica concreta del historial
     * @returns {Promise<Object>}
     */
    getServiceSheet: (incidentId, sheetId = null) => {
      const hasSheetId = sheetId !== null && sheetId !== undefined && sheetId !== '';
      const qs = hasSheetId ? `?sheet_id=${encodeURIComponent(sheetId)}` : '';
      return this.get(`/technician/incidents/${encodeURIComponent(incidentId)}/service-sheet${qs}`);
    },

    // Mantenimiento Preventivo y Checklists Sanitarios (Módulo 05: RF-PREV-02, RF-PREV-03, RF-PREV-04, RF-PREV-08)
    getPreventiveRoute: (locationId = null) => {
      const q = locationId ? `?location_id=${Number(locationId)}` : '';
      return this.get(`/technician/preventive/route${q}`);
    },
    claimPreventiveOrder: (orderId) => {
      return this.post(`/technician/preventive/orders/${orderId}/claim`);
    },
    getPreventiveChecklist: (orderId) => {
      return this.get(`/technician/preventive/orders/${orderId}/checklist`);
    },
    startPreventiveInspection: (orderId) => {
      return this.post(`/technician/preventive/orders/${orderId}/start`);
    },
    completePreventiveInspection: (orderId, payload) => {
      return this.post(`/technician/preventive/orders/${orderId}/complete`, payload);
    },
    reinspectPreventiveOrder: (orderId, payload) => {
      return this.post(`/technician/preventive/orders/${orderId}/reinspect`, payload);
    },

    // Desgaste por uso (Módulo 40: RF-05, RF-06, Q5)
    getUsageWearOrder: (orderId) => {
      return this.get(`/technician/usage-wear/orders/${encodeURIComponent(orderId)}`);
    },
    startUsageWearOrder: (orderId, payload = null) => {
      const path = `/technician/usage-wear/orders/${encodeURIComponent(orderId)}/start`;
      return payload === null ? this.post(path) : this.post(path, payload);
    },
    completeUsageWearOrder: (orderId, payload) => {
      return this.post(`/technician/usage-wear/orders/${encodeURIComponent(orderId)}/complete`, payload);
    },
    recordUsageReading: (machineId, payload) => {
      return this.post(`/technician/machines/${encodeURIComponent(machineId)}/usage-readings`, payload);
    },

    // Acta de Merma y levantamiento de cuarentena sanitaria (Módulo 29).
    // El alta viaja como multipart cuando hay fotografía de evidencia y como
    // JSON cuando la imagen ya fue subida; el servidor decide el rol y calcula
    // el coste, que el cliente nunca envía (D2, Art. V.4).
    liftSanitaryQuarantineWithSpoilage: (machineId, payload, photoFile = null, photoName = null) => {
      const endpoint = `/sanitary-quarantines/machines/${encodeURIComponent(machineId)}/lift`;

      return photoFile
        ? this.upload(endpoint, buildMultipartBody(payload, photoFile, photoName))
        : this.post(endpoint, payload);
    },
    getSanitarySpoilageOfficialAct: (recordId) => {
      return this.get(`/sanitary-spoilage-records/${encodeURIComponent(recordId)}/official-act`);
    },
    getMachineSanitarySpoilageRecords: (machineId) => {
      return this.get(`/sanitary-spoilage-records/by-machine/${encodeURIComponent(machineId)}`);
    },
    getMachineSanitarySpoilageRecordsByCode: (machineCode) => {
      return this.get(`/sanitary-spoilage-records/by-machine-code/${encodeURIComponent(machineCode)}`);
    },
    getActiveSanitaryQuarantines: () => {
      return this.get('/sanitary-quarantines/active');
    },

    // Respaldo SAT de la retirada sanitaria de lotes (Módulo 41, RF-07, QA-1).
    // Exige cuarentena previa ajena a la campaña y actor técnico identificable.
    executeBatchRecallMachine: (machineId, payload) => {
      return this.post(`/technician/batch-recalls/machines/${encodeURIComponent(machineId)}/execute`, payload);
    },

    // Gestión de Repuestos en Movilidad (Módulo 06: RF-REP-03, RF-REP-04)
    getSparePartsCatalog: (machineId, incidentId = null) => {
      const params = { machine_id: machineId };
      if (incidentId) params.incident_id = incidentId;
      const q = new URLSearchParams(params).toString();
      return this.get(`/technician/spare-parts/catalog?${q}`);
    },

    // Stock de la furgoneta del propio técnico (Módulo 18: RF-04.1) y recepción
    // de la orden despachada (Módulo 23: RF-05.1 a RF-05.3). La confirmación no
    // acepta un identificador de técnico: el servidor usa el sujeto del token.
    getVanStock: () => {
      return this.get('/technician/van-stock');
    },
    confirmVanRestockOrder: (orderId, payload = {}) => {
      return this.post(`/technician/van-stock/restock-orders/${encodeURIComponent(orderId)}/confirm`, payload);
    },

    // Copia local de ruta y volcados de la cola sin conexión (Módulo 24).
    // El paquete de bootstrap trae los relojes de vigencia del servidor (D6) y se
    // guarda en `IndexedDB` aislado por técnico (Art. V.4).
    getOfflineBootstrap: () => {
      return this.get('/technician/offline/bootstrap');
    },
    /**
     * Vuelca en un toque el trabajo de una parada en conflicto (`RF-05.3`, `QA 1`, `QA 2`).
     * Acepta JSON, o `multipart/form-data` cuando hay fotografía de evidencia.
     * @param {Object} payload Contrato §6.3 (metadatos, motivo y resumen del trabajo)
     * @param {(Blob|File|null)} [photoFile=null]
     * @param {string|null} [photoName=null]
     * @returns {Promise<Object>}
     */
    dumpOfflineConflict: (payload, photoFile = null, photoName = null) => {
      const endpoint = '/technician/offline/conflicts/dump';

      return photoFile
        ? this.upload(endpoint, buildMultipartBody(payload, photoFile, photoName))
        : this.post(endpoint, payload);
    },
    /**
     * Volcado automático de auditoría cuando la cuenta del técnico fue dada de baja
     * mientras trabajaba sin conexión (`EARS 06.4`, `QA 5`). No altera estados ni
     * titularidad: solo archiva constancia de lo realizado.
     * @param {Array<Object>} items Elementos de la cola con su resumen de trabajo
     * @returns {Promise<{clear_local_storage: boolean}>}
     */
    dumpDeactivatedAccountOfflineQueue: (items) => {
      return this.post('/technician/offline/deactivated-account-dump', { items });
    }
  };

  /**
   * 5 bis. Shift lifecycle and own work hours (Módulos 21 y 22)
   */
  technicianShift = {
    /**
     * Cierre forzado de la jornada de un técnico (Módulo 21, contrato §5.5).
     * `effectiveClosedAt` es la hora real de salida: si se informa, el motivo debe
     * alcanzar los 20 caracteres reales y el Art. II se fecha con el reloj real.
     * @param {number|string} technicianId
     * @param {string} reason
     * @param {string|null} [effectiveClosedAt=null]
     * @returns {Promise<Object>}
     */
    forceClose: (technicianId, reason, effectiveClosedAt = null) => {
      const body = { reason: String(reason ?? '') };
      if (effectiveClosedAt !== null && effectiveClosedAt !== undefined && String(effectiveClosedAt).trim() !== '') {
        body.effective_closed_at = String(effectiveClosedAt).trim();
      }
      return this.post(`/coordinator/technicians/${encodeURIComponent(technicianId)}/shifts/force-close`, body);
    },

    /**
     * Totales y sesiones propias del mes en curso (Módulo 22, RF-07, contrato §5.6).
     * Sin parámetro de técnico: el backend resuelve el `user_id` del token (Art. V.4).
     * @returns {Promise<Object>}
     */
    getMyHours: () => {
      return this.get('/technician/shift/my-hours');
    }
  };

  /**
   * 6. Cron / Automated Tasks
   */
  cron = {
    /**
     * Triggers batch auto-close of resolved incidents older than 48h (RF-10).
     * @param {string} cronSecret
     * @returns {Promise<Object>}
     */
    autoClose: (cronSecret) => {
      return this.post(
        '/cron/auto-close',
        {},
        {
          headers: {
            'X-Cron-Token': cronSecret
          }
        }
      );
    }
  };

  /**
   * 7. Public consumer refund tracking (RF-REF-02, RF-REF-07).
   * The secure tracking token is the only credential; no session is required.
   */
  publicRefunds = {
    /**
     * Retrieves the safe public tracking projection for one refund case.
     * @param {string} trackingToken
     * @returns {Promise<Object>}
     */
    track: (trackingToken) => {
      const token = encodeURIComponent(String(trackingToken ?? '').trim());
      return this.get(`/public/refunds/track?token=${token}`);
    },

    /**
     * Corrects Bizum or bank transfer details while the case awaits contact.
     * @param {string} trackingToken
     * @param {{bizum_phone?: string, iban?: string}} payload
     * @returns {Promise<Object>}
     */
    rectify: (trackingToken, payload) => {
      const token = encodeURIComponent(String(trackingToken ?? '').trim());
      return this.patch(`/public/refunds/track?token=${token}`, payload);
    }
  };

  /**
   * 8. QR Code Workflows (RF-01 to RF-05)
   */
  qr = {
    /**
     * Resolves machine status from QR scan (RF-03, RF-04, RF-05).
     * @param {string} code
     * @param {string|null} [site=null]
     * @returns {Promise<Object>}
     */
    scan: (code, site = null) => {
      const params = site ? `?site=${encodeURIComponent(site)}` : '';
      return this.get(`/qr/scan/${encodeURIComponent(code)}${params}`);
    },

    /**
     * Submits a public incident report via QR scan (RF-03, RF-04).
     * @param {Object|FormData} payload
     * @returns {Promise<Object>}
     */
    report: (payload) => {
      return this.post('/qr/report', payload);
    },

    /**
     * Retrieves QR label preview/data for coordinator (RF-01).
     * @param {number|string} machineId
     * @param {Object} [options={}]
     * @returns {Promise<Object>}
     */
    getMachineLabel: (machineId, options = {}) => {
      const q = new URLSearchParams(options).toString();
      return this.get(`/coordinator/machines/${machineId}/qr-label${q ? `?${q}` : ''}`);
    },

    /**
     * Retrieves batch QR labels for location (RF-02).
     * @param {number|string} locationId
     * @returns {Promise<Object>}
     */
    getLocationBatch: (locationId) => {
      return this.get(`/coordinator/locations/${locationId}/qr-batch`);
    }
  };

  map = {
    /**
     * Retrieves all sites with active incidents/preventives for the coordinator territorial triage map (RF-MAP-09).
     * @param {Object} [params={}] Optional { technician_id, unassigned_only, is_critical_only } filters.
     * @returns {Promise<Object>}
     */
    getActiveIncidents: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/map/active-incidents${q ? `?${q}` : ''}`);
    }
  };

  metrics = {
    /**
     * Retrieves KPI summary and SLA alerts (RF-01, RF-03).
     * @param {Object} [params={}]
     * @returns {Promise<Object>}
     */
    getSummary: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/metrics/summary${q ? `?${q}` : ''}`);
    },

    /**
     * Retrieves multidimensional metrics breakdown (RF-02).
     * @param {Object} [params={}]
     * @returns {Promise<Object>}
     */
    getBreakdown: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/metrics/breakdown${q ? `?${q}` : ''}`);
    },

    /**
     * Retrieves the CSAT block for the current filter (Módulo 20, RF-06.2).
     * @param {Object} [params={}]
     * @returns {Promise<Object>}
     */
    getCsat: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/metrics/csat${q ? `?${q}` : ''}`);
    },

    /**
     * Informe de registro de jornada y horas efectivas (Módulo 22, RF-04 y RF-05,
     * contrato §5.1): resumen, plantilla, turnos abiertos huérfanos y sesiones.
     * @param {Object} [params={}]
     * @returns {Promise<Object>}
     */
    getWorkHoursReport: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/metrics/work-hours${q ? `?${q}` : ''}`);
    },

    /**
     * URL del CSV oficial de jornada (Módulo 22, RF-06, contrato §5.2).
     * El token no viaja en la query: la descarga añade la cabecera Authorization.
     * @param {Object} [params={}]
     * @returns {string}
     */
    getWorkHoursCsvUrl: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return `${this.baseUrl}/coordinator/metrics/work-hours/export${q ? `?${q}` : ''}`;
    },

    /**
     * URL for downloading metrics CSV export (RF-06).
     * @param {Object} [params={}]
     * @returns {string}
     */
    exportCsvUrl: (params = {}) => {
      const allParams = { ...params };
      if (this.token) {
        allParams.token = this.token;
      }
      const q = new URLSearchParams(allParams).toString();
      return `${this.baseUrl}/coordinator/metrics/export${q ? `?${q}` : ''}`;
    },

    /**
     * Downloads metrics CSV export using authenticated fetch and saves file (RF-06).
     * @param {Object} [params={}]
     * @returns {Promise<boolean>}
     */
    downloadCsv: (params = {}) => {
      return this.downloadFile('/coordinator/metrics/export', 'vendguard_metrics.csv', params);
    },

    /**
     * Retrieves personal metrics for authenticated technician (RF-04).
     * @param {Object} [params={}]
     * @returns {Promise<Object>}
     */
    getMyMetrics: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/technician/my-metrics${q ? `?${q}` : ''}`);
    },

    /**
     * Retrieves the technician's own CSAT surface (increment 20.1, RF-20.1.1).
     * Deliberately a separate request: a failure here must not empty the rest of
     * the panel (RF-20.1.5).
     * @param {Object} [params={}]
     * @returns {Promise<Object>}
     */
    getMyCsat: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/technician/my-metrics/csat${q ? `?${q}` : ''}`);
    }
  };

  auditLog = {
    /**
     * Retrieves paginated immutable audit log events (RF-05, EARS 5.5).
     * @param {Object} [params={}]
     * @returns {Promise<Object>}
     */
    getEvents: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/audit-log${q ? `?${q}` : ''}`);
    },

    /**
     * URL for downloading audit log CSV export (RF-06, EARS 6.2).
     * @param {Object} [params={}]
     * @returns {string}
     */
    exportCsvUrl: (params = {}) => {
      const allParams = { ...params };
      if (this.token) {
        allParams.token = this.token;
      }
      const q = new URLSearchParams(allParams).toString();
      return `${this.baseUrl}/coordinator/audit-log/export${q ? `?${q}` : ''}`;
    },

    /**
     * Downloads audit log CSV export using authenticated fetch and saves file (RF-06).
     * @param {Object} [params={}]
     * @returns {Promise<boolean>}
     */
    downloadCsv: (params = {}) => {
      return this.downloadFile('/coordinator/audit-log/export', 'vendguard_audit_log.csv', params);
    }
  };

  /**
   * 9. Administration Operations (Locations, Machines, Users) - Module 04 (RF-01 to RF-05)
   */
  admin = {
    // Locations (RF-01)
    getLocations: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/locations${q ? `?${q}` : ''}`);
    },
    createLocation: (payload) => {
      return this.post('/coordinator/locations', payload);
    },
    getLocation: (id) => {
      return this.get(`/coordinator/locations/${id}`);
    },
    updateLocation: (id, payload) => {
      return this.put(`/coordinator/locations/${id}`, payload);
    },
    deactivateLocation: (id) => {
      return this.patch(`/coordinator/locations/${id}/deactivate`);
    },
    reactivateLocation: (id) => {
      return this.patch(`/coordinator/locations/${id}/reactivate`);
    },
    reissueLocationAccessCode: (id) => {
      return this.post(`/coordinator/locations/${id}/access-code`);
    },

    // Machines (RF-02)
    getMachines: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/machines${q ? `?${q}` : ''}`);
    },
    createMachine: (payload) => {
      return this.post('/coordinator/machines', payload);
    },
    getMachine: (id) => {
      return this.get(`/coordinator/machines/${id}`);
    },
    updateMachine: (id, payload) => {
      return this.patch(`/coordinator/machines/${id}`, payload);
    },
    transferMachine: (id, payload) => {
      return this.patch(`/coordinator/machines/${id}/transfer`, payload);
    },
    deactivateMachine: (id) => {
      return this.patch(`/coordinator/machines/${id}/deactivate`);
    },
    reactivateMachine: (id, payload = {}) => {
      return this.patch(`/coordinator/machines/${id}/reactivate`, payload);
    },

    // Users (RF-03)
    getUsers: (params = {}) => {
      const q = new URLSearchParams(params).toString();
      return this.get(`/coordinator/users${q ? `?${q}` : ''}`);
    },
    createUser: (payload) => {
      return this.post('/coordinator/users', payload);
    },
    getUser: (id) => {
      return this.get(`/coordinator/users/${id}`);
    },
    updateUser: (id, payload) => {
      return this.patch(`/coordinator/users/${id}`, payload);
    },
    resetUserPassword: (id, newPassword) => {
      return this.patch(`/coordinator/users/${id}/reset-password`, { new_password: newPassword });
    },
    deactivateUser: (id) => {
      return this.patch(`/coordinator/users/${id}/deactivate`);
    },
    reactivateUser: (id) => {
      return this.patch(`/coordinator/users/${id}/reactivate`);
    },
    /**
     * Activates or removes the on-call duty flag of a field technician (RF-02.5).
     * The server rejects Coordinators, inactive accounts and non-boolean input.
     * @param {number|string} id
     * @param {boolean} isOnCall
     * @returns {Promise<Object>}
     */
    setUserOnCall: (id, isOnCall) => {
      return this.patch(`/coordinator/users/${encodeURIComponent(id)}/on-call`, {
        is_on_call: Boolean(isOnCall)
      });
    }
  };
}

// Create default singleton instance
export const api = new ApiClient('/api');

/**
 * Convenience role-aware function or direct client delegation for pending-info pause.
 * Pauses an incident on "Pendiente de Información" with SLA freeze (Módulo 11, RF-01, T-PAUSE-15).
 * Dispatches to coordinator or technician endpoint according to role or technician endpoint fallback.
 * @param {number|string} incidentId
 * @param {string} reasonCategory
 * @param {string} reasonText
 * @param {string|null} [role=null]
 * @returns {Promise<Object>} IncidentPauseResponseDto
 */
export function pauseIncidentPendingInfo(incidentId, reasonCategory, reasonText, role = null) {
  const normalizedRole = String(role || '').toUpperCase();
  if (normalizedRole === 'COORDINATOR') {
    return api.coordinator.pauseIncidentPendingInfo(incidentId, reasonCategory, reasonText);
  }
  if (normalizedRole === 'TECHNICIAN') {
    return api.technician.pauseIncidentPendingInfo(incidentId, reasonCategory, reasonText);
  }
  // If role is unspecified, attempt technician route first; on 403 or if coordinator token, coordinator route
  return api.post(`/technician/incidents/${encodeURIComponent(incidentId)}/pause-pending-info`, {
    reason_category: reasonCategory,
    reason_text: reasonText
  }).catch((err) => {
    if (err && err.status === 403) {
      return api.coordinator.pauseIncidentPendingInfo(incidentId, reasonCategory, reasonText);
    }
    throw err;
  });
}

/**
 * Convenience role-aware function or direct client delegation for resuming a pending-info pause (Módulo 11, RF-02, T-PAUSE-15).
 * @param {number|string} incidentId
 * @param {string|null} [targetStatus=null] 'IN_PROGRESS' or 'ASSIGNED'
 * @param {string|null} [resumeNote=null]
 * @param {string|null} [role=null]
 * @returns {Promise<Object>} IncidentPauseResponseDto
 */
export function resumeIncidentPendingInfo(incidentId, targetStatus = null, resumeNote = null, role = null) {
  const normalizedRole = String(role || '').toUpperCase();
  if (normalizedRole === 'COORDINATOR') {
    return api.coordinator.resumeIncidentPendingInfo(incidentId, targetStatus || 'ASSIGNED', resumeNote);
  }
  if (normalizedRole === 'TECHNICIAN') {
    return api.technician.resumeIncidentPendingInfo(incidentId, targetStatus, resumeNote);
  }
  return api.post(`/technician/incidents/${encodeURIComponent(incidentId)}/resume-pending-info`, {
    ...(targetStatus ? { target_status: targetStatus } : {}),
    ...(resumeNote ? { resume_note: resumeNote } : {})
  }).catch((err) => {
    if (err && err.status === 403) {
      return api.coordinator.resumeIncidentPendingInfo(incidentId, targetStatus || 'ASSIGNED', resumeNote);
    }
    throw err;
  });
}

/**
 * Cancels an incident due to prolonged inactivity (72 business hours) (Módulo 11, RF-04.3, T-PAUSE-15).
 * Available to Operations Coordinator.
 * @param {number|string} incidentId
 * @param {string} cancellationReason
 * @returns {Promise<Object>}
 */
export function cancelIncidentInactivity(incidentId, cancellationReason) {
  return api.coordinator.cancelIncidentInactivity(incidentId, cancellationReason);
}

// Attach functions to api singleton as well for both calling styles
api.pauseIncidentPendingInfo = pauseIncidentPendingInfo;
api.resumeIncidentPendingInfo = resumeIncidentPendingInfo;
api.cancelIncidentInactivity = cancelIncidentInactivity;

export default api;
