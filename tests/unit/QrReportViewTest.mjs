/**
 * VendGuard - QrReportView Test Suite (QrReportViewTest.mjs)
 * 
 * Valida la Tarea T-QR-13 (RF-03, RF-04, RF-05 y Artículos II y V de la Constitución de VendGuard).
 * 
 * Valida la condición "Hecho cuando:":
 * 1. Al montar QrReportView con una máquina limpia se muestra la máquina bloqueada y el banner sanitario en perecederos.
 * 2. Ante avería activa muestra el panel público y formulario de comentario adicional.
 * 3. Tras reportar muestra la confirmación con el ticket (#TICK-XXXX o #INC-XXXX).
 * 4. Gestión de concurrencia y unificación amigable de reportes simultáneos (EARS 4.5).
 * 5. Pantalla de cortesía ante máquina no encontrada o inactiva (EARS 5.2).
 */

// Mock de localStorage y window para entorno Node.js ESM sin DOM
const storageMock = (() => {
  let store = {};
  return {
    getItem: (key) => store[key] || null,
    setItem: (key, val) => { store[key] = String(val); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { store = {}; }
  };
})();
globalThis.localStorage = storageMock;

globalThis.window = {
  location: {
    search: '?qr=VEND-0101',
    href: 'http://localhost/?qr=VEND-0101'
  }
};

import { readFileSync } from 'node:fs';
import { api } from '../../public/assets/js/api.js';
import { QrReportView, INCIDENT_CATEGORIES } from '../../public/assets/js/views/QrReportView.js';
import { App } from '../../public/assets/js/app.js';

const designTokensSource = readFileSync(new URL('../../public/assets/css/design-tokens.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

let assertions = 0;
let failures = 0;

function assert(description, condition, details = '') {
  assertions++;
  if (condition) {
    console.log(`  [PASS] ${description}`);
  } else {
    console.error(`  [FAIL] ${description}`);
    if (details) {
      console.error(`         Reason: ${details}`);
    }
    failures++;
  }
}

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - QrReportView (T-QR-13)');
console.log('======================================================================\n');

// Mock data fixtures
const cleanPerishableMachine = {
  id: 1,
  code: 'VEND-0101',
  model: 'Sanden Vendo G-Drink',
  machine_type: 'PERISHABLE_FOOD',
  floor_wing: 'Planta Baja - Urgencias',
  is_perishable: true,
  notes: 'Máquina de sándwiches y lácteos frescos'
};

const cleanHotDrinksMachine = {
  id: 2,
  code: 'VEND-0102',
  model: 'Bianchi Gaia Espresso',
  machine_type: 'HOT_DRINKS',
  floor_wing: 'Planta 1 - Sala Médica',
  is_perishable: false,
  notes: 'Café en grano y bebidas calientes'
};

const mockLocation = {
  id: 1,
  site_code: 'SEDE-BCN-01',
  name: 'Hospital del Mar - Edificio Central',
  contact_phone: '600111222'
};

const activeIncidentData = {
  ticket_code: 'INC-2026-0042',
  category: 'TEMPERATURE_COLD',
  public_status: 'IN_PROGRESS',
  status_label: 'Técnico interviniendo en la máquina',
  reported_at: '2026-09-23 08:15:00'
};

async function runTests() {
  // =====================================================================
  // CASO 1: Montaje con Máquina Limpia de Alimentos Perecederos
  // =====================================================================
  console.log('--- Caso 1: Máquina Limpia Perecedera (Banner Sanitario y Bloqueo) ---');

  api.qr.scan = async (code) => {
    return {
      success: true,
      data: {
        status_mode: 'CAN_REPORT',
        machine: cleanPerishableMachine,
        location: mockLocation,
        active_incident: null
      }
    };
  };

  const instance1 = {
    ...QrReportView.data(),
    code: 'VEND-0101',
    site: 'SEDE-BCN-01',
    $emit: () => {}
  };
  Object.assign(instance1, QrReportView.methods);

  // Vincular computeds
  for (const [key, getter] of Object.entries(QrReportView.computed)) {
    Object.defineProperty(instance1, key, { get: getter });
  }

  await instance1.resolveMachine();

  assert('1.1 Estado resuelto como CAN_REPORT', instance1.statusMode === 'CAN_REPORT');
  assert('1.2 Máquina resuelta es VEND-0101', instance1.machine?.code === 'VEND-0101');
  assert('1.3 Máquina es perecedera (isPerishable === true)', instance1.isPerishable === true);
  assert('1.4 Sede resuelta correctamente', instance1.location?.site_code === 'SEDE-BCN-01');
  assert('1.5 Categoría inicializada automáticamente a TEMPERATURE_COLD en perecederos', instance1.category === 'TEMPERATURE_COLD');
  assert('1.6 activeIncident es nulo en máquina limpia', instance1.activeIncident === null);
  assert('1.7 submitted es false inicialmente', instance1.submitted === false);

  // =====================================================================
  // CASO 2: Envío de Reporte y Pantalla de Confirmación con Ticket
  // =====================================================================
  console.log('\n--- Caso 2: Envío de Reporte y Confirmación de Ticket ---');

  instance1.description = 'Los yogures están calientes y la máquina marca 14 grados.';
  instance1.reporterPhone = '655443322';
  instance1.retainedMoney = '2.50';

  assert('2.1 Descripción válida (>= 5 caracteres)', instance1.isDescriptionValid === true);

  // Mock de api.qr.report
  api.qr.report = async (payload) => {
    return {
      success: true,
      data: {
        ticket_code: 'INC-2026-0099',
        status: 'REGISTERED',
        urgency: 'CRITICAL',
        merged: false
      },
      message: 'Incidencia registrada con éxito.'
    };
  };

  await instance1.submitReport();

  assert('2.2 submitted es true tras enviar reporte', instance1.submitted === true);
  assert('2.3 Ticket generado registrado en submittedTicket', instance1.submittedTicket?.ticket_code === 'INC-2026-0099');
  assert('2.4 formattedTicketCode añade prefijo # (#INC-2026-0099)', instance1.formattedTicketCode === '#INC-2026-0099');
  assert('2.5 Estado del ticket es REGISTERED', instance1.submittedTicket?.status === 'REGISTERED');
  assert('2.6 merged es false en ticket nuevo', instance1.submittedTicket?.merged === false);

  // =====================================================================
  // CASO 2B: Correo Opcional del Informador (RF-02.2, RF-05.9)
  // =====================================================================
  console.log('\n--- Caso 2B: Correo Opcional del Informador (RF-02.2) ---');

  let qrEmailPayloads = [];
  api.qr.report = async (payload) => {
    qrEmailPayloads.push(payload);
    return {
      success: true,
      data: { ticket_code: 'INC-2026-0100', status: 'REGISTERED', merged: false }
    };
  };

  const instanceEmail = {
    ...QrReportView.data(),
    code: 'VEND-0101',
    site: 'SEDE-BCN-01',
    $emit: () => {}
  };
  Object.assign(instanceEmail, QrReportView.methods);
  for (const [key, getter] of Object.entries(QrReportView.computed)) {
    Object.defineProperty(instanceEmail, key, { get: getter });
  }

  instanceEmail.machine = cleanPerishableMachine;
  instanceEmail.location = mockLocation;
  instanceEmail.description = 'El display no responde y no acepta monedas.';
  instanceEmail.reporterEmail = '  Ciudadano.QR@Correo.ES ';
  await instanceEmail.submitReport();
  assert('2B.1 El correo del ciudadano viaja normalizado con el aviso',
    qrEmailPayloads.length === 1 && qrEmailPayloads[0].reporter_email === 'ciudadano.qr@correo.es');

  instanceEmail.submitted = false;
  instanceEmail.reporterEmail = 'ciudadano.qr';
  const payloadsBeforeInvalid = qrEmailPayloads.length;
  await instanceEmail.submitReport();
  assert('2B.2 Un correo mal escrito bloquea el envío y se explica en pantalla',
    qrEmailPayloads.length === payloadsBeforeInvalid && instanceEmail.submitError.includes('dirección de correo válida'));

  instanceEmail.submitted = false;
  instanceEmail.submitError = '';
  instanceEmail.reporterEmail = '';
  await instanceEmail.submitReport();
  assert('2B.3 Sin correo el aviso se registra igual y la clave no viaja (RF-02.4)',
    qrEmailPayloads.length === payloadsBeforeInvalid + 1 &&
    !Object.prototype.hasOwnProperty.call(qrEmailPayloads[payloadsBeforeInvalid], 'reporter_email'));

  instanceEmail.showCommentForm = true;
  instanceEmail.commentText = 'También se queda sin luz la pantalla.';
  instanceEmail.commentReporterEmail = 'Observador@Correo.ES';
  await instanceEmail.submitAdditionalComment();
  assert('2B.4 El segundo informador puede dejar su correo para el acuse (RF-05.9)',
    qrEmailPayloads[payloadsBeforeInvalid + 1].reporter_email === 'observador@correo.es');

  assert('2B.5 Los formularios rotulan el campo opcional y prometen no publicarlo',
    QrReportView.template.includes('Correo electrónico para notificaciones') &&
    QrReportView.template.includes('data-testid="reporter-email-input"') &&
    QrReportView.template.includes('Tu correo no se publica.'));

  // =====================================================================
  // CASO 3: Máquina con Avería Activa Preexistente (EARS 4.1, 4.2 / Art. V.4)
  // =====================================================================
  console.log('\n--- Caso 3: Máquina con Avería Activa y Blindaje de Privacidad ---');

  api.qr.scan = async (code) => {
    return {
      success: true,
      data: {
        status_mode: 'ACTIVE_INCIDENT',
        machine: cleanHotDrinksMachine,
        location: mockLocation,
        active_incident: activeIncidentData
      }
    };
  };

  const instance2 = {
    ...QrReportView.data(),
    code: 'VEND-0102',
    site: 'SEDE-BCN-01',
    $emit: () => {}
  };
  Object.assign(instance2, QrReportView.methods);
  for (const [key, getter] of Object.entries(QrReportView.computed)) {
    Object.defineProperty(instance2, key, { get: getter });
  }

  await instance2.resolveMachine();

  assert('3.1 statusMode es ACTIVE_INCIDENT', instance2.statusMode === 'ACTIVE_INCIDENT');
  assert('3.2 activeIncident está presente con ticket_code', instance2.activeIncident?.ticket_code === 'INC-2026-0042');
  assert('3.3 activeIncident contiene status_label público', instance2.activeIncident?.status_label === 'Técnico interviniendo en la máquina');
  assert('3.4 Art. V.4: NO expone assigned_technician ni datos internos', instance2.activeIncident?.assigned_technician === undefined);
  assert('3.5 isPerishable es false para HOT_DRINKS', instance2.isPerishable === false);

  // Aportar comentario adicional a avería activa (EARS 4.2)
  instance2.showCommentForm = true;
  instance2.commentText = 'Añado que también sale un poco de agua por debajo.';
  instance2.commentReporterName = 'Dra. Carmen';

  api.qr.report = async (payload) => {
    return {
      success: true,
      data: {
        ticket_code: 'INC-2026-0042',
        merged: true
      },
      message: 'Observaciones añadidas al ticket existente.'
    };
  };

  await instance2.submitAdditionalComment();

  assert('3.6 commentSubmitted es true tras enviar observación adicional', instance2.commentSubmitted === true);
  assert('3.7 submittedTicket unificado con el mismo ticket', instance2.submittedTicket?.ticket_code === 'INC-2026-0042');

  // =====================================================================
  // CASO 4: Manejo de Concurrencia y Envíos Casi Simultáneos (EARS 4.5)
  // =====================================================================
  console.log('\n--- Caso 4: Manejo Amigable de Concurrencia (EARS 4.5) ---');

  const instance3 = {
    ...QrReportView.data(),
    code: 'VEND-0101',
    site: 'SEDE-BCN-01',
    description: 'La máquina se ha tragado 2 euros y no da producto.',
    machine: cleanPerishableMachine,
    $emit: () => {}
  };
  Object.assign(instance3, QrReportView.methods);
  for (const [key, getter] of Object.entries(QrReportView.computed)) {
    Object.defineProperty(instance3, key, { get: getter });
  }

  // Simulamos que al enviar el formulario, otro usuario ya creó el ticket 1 segundo antes
  api.qr.report = async () => {
    return {
      success: true,
      data: {
        ticket_code: 'INC-2026-0088',
        status: 'REGISTERED',
        merged: true
      },
      message: 'Otro usuario acaba de reportar una avería en esta máquina hace un momento (Ticket INC-2026-0088). Hemos registrado tus observaciones en dicho ticket.'
    };
  };

  await instance3.submitReport();

  assert('4.1 submitted es true tras fusión concurrente', instance3.submitted === true);
  assert('4.2 submittedTicket.merged es true', instance3.submittedTicket?.merged === true);
  assert('4.3 Mensaje amigable de fusión en submittedTicket', instance3.submittedTicket?.message.includes('Otro usuario'));
  assert('4.4 formattedTicketCode contiene el ticket unificado', instance3.formattedTicketCode === '#INC-2026-0088');

  // =====================================================================
  // CASO 5: Máquina No Encontrada o Inactiva (EARS 5.2)
  // =====================================================================
  console.log('\n--- Caso 5: Máquina No Encontrada o Inactiva (EARS 5.2) ---');

  api.qr.scan = async () => {
    throw new Error('Máquina no identificada o temporalmente fuera de servicio. Si necesitas asistencia, contacta con el servicio técnico.');
  };

  const instance4 = {
    ...QrReportView.data(),
    code: 'VEND-9999',
    $emit: () => {}
  };
  Object.assign(instance4, QrReportView.methods);
  for (const [key, getter] of Object.entries(QrReportView.computed)) {
    Object.defineProperty(instance4, key, { get: getter });
  }

  await instance4.resolveMachine();

  assert('5.1 statusMode es NOT_FOUND', instance4.statusMode === 'NOT_FOUND');
  assert('5.2 loadError contiene mensaje de cortesía', instance4.loadError.includes('Máquina no identificada o temporalmente fuera de servicio'));
  assert('5.3 loading es false', instance4.loading === false);

  // =====================================================================
  // CASO 6: Detección de ?qr=... en app.js y Enrutamiento Directo (T-QR-15)
  // =====================================================================
  console.log('\n--- Caso 6: Detección de ?qr=... en app.js y Enrutamiento Directo (T-QR-15) ---');

  // 6.1 Detección de ?qr=VEND-0101
  globalThis.window.location.search = '?qr=VEND-0101';
  const appInstance1 = {
    ...App.data()
  };
  App.created.call(appInstance1);

  assert('6.1 Cargar /?qr=VEND-0101 activa currentView === "qr"', appInstance1.currentView === 'qr');
  assert('6.2 qrMachineCode se asigna a "VEND-0101"', appInstance1.qrMachineCode === 'VEND-0101');
  assert('6.3 qrSiteCode es cadena vacía si no se especifica', appInstance1.qrSiteCode === '');

  // 6.2 Detección de ?qr=VEND-0102 con site=SEDE-BCN-01
  globalThis.window.location.search = '?qr=VEND-0102&site=SEDE-BCN-01';
  const appInstance2 = {
    ...App.data()
  };
  App.created.call(appInstance2);

  assert('6.4 ?qr=VEND-0102&site=SEDE-BCN-01 extrae máquina y sede', 
    appInstance2.currentView === 'qr' && 
    appInstance2.qrMachineCode === 'VEND-0102' && 
    appInstance2.qrSiteCode === 'SEDE-BCN-01');

  // 6.3 Compatibilidad con parámetro ?code=VEND-0103
  globalThis.window.location.search = '?code=VEND-0103';
  const appInstance3 = {
    ...App.data()
  };
  App.created.call(appInstance3);

  assert('6.5 Soporte de compatibilidad con ?code=VEND-0103', 
    appInstance3.currentView === 'qr' && appInstance3.qrMachineCode === 'VEND-0103');

  // 6.4 Verificación de plantilla de App: Ocultación de barras administrativas
  assert('6.6 App registra QrReportView en components', App.components.QrReportView === QrReportView);
  const hideChromeCondition = "currentView !== 'qr' && currentView !== 'tracking' && !(currentView === 'coordinator' && isCoordinatorAuthenticated)";
  assert('6.7 AppNavbar se oculta en las vistas públicas QR y seguimiento y en la cáscara de Coordinación autenticada',
    App.template.includes(`<AppNavbar v-if="${hideChromeCondition}"`));
  assert('6.8 Profile Selector Bar se oculta en las vistas públicas QR y seguimiento y en la cáscara de Coordinación autenticada',
    App.template.includes(`v-if="${hideChromeCondition}"`) && App.template.includes('Profile Selector Bar'));
  assert('6.9 Footer se oculta en las vistas públicas QR y seguimiento',
    App.template.includes('<footer v-if="currentView !== \'qr\' && currentView !== \'tracking\'"'));
  assert('6.10 QrReportView se renderiza condicionalmente con :code y :site', 
    App.template.includes('<QrReportView') && 
    App.template.includes('v-else-if="currentView === \'qr\'"') &&
    App.template.includes(':code="qrMachineCode"') &&
    App.template.includes(':site="qrSiteCode"'));

  // 6.5 Deep link al Portal de Sede desde el correo de seguimiento
  //     (?site=SEDE-BCN-01&ticket=INC-2026-...) — antes se ignoraba y el
  //     responsable aterrizaba en un formulario de acceso sin su sede.
  globalThis.window.location.search = '?site=SEDE-BCN-01&ticket=INC-2026-000123';
  const appInstanceSite = {
    ...App.data()
  };
  App.created.call(appInstanceSite);

  assert('6.11 ?site=…&ticket=… enruta al Portal de Sede con sede y expediente',
    appInstanceSite.currentView === 'portal' &&
    appInstanceSite.siteCode === 'SEDE-BCN-01' &&
    appInstanceSite.deepLinkTicket === 'INC-2026-000123');
  assert('6.12 El deep link no se confunde con la vista QR', appInstanceSite.qrMachineCode === '');
  assert('6.13 App entrega al portal el código de sede y el ticket del correo',
    App.template.includes(':initial-site-code="siteCode"') &&
    App.template.includes(':initial-ticket-code="deepLinkTicket"'));

  // 6.6 Precedencia del deep link frente a una sesión abierta en el navegador:
  //     el correo de la Sede no puede acabar en el panel de otro perfil ni en
  //     la sesión de otra sede.
  storageMock.setItem('vendguard_session', JSON.stringify({
    authType: 'internal',
    token: 'token-demo-coordinacion',
    user: { id: 1, name: 'Coordinación', email: 'coordinacion@vendguard.internal', role: 'COORDINATOR' }
  }));
  globalThis.window.location.search = '?site=SEDE-BCN-01&ticket=INC-2026-000123';
  const appInstanceInternal = { ...App.data() };
  App.created.call(appInstanceInternal);
  assert('6.14 Con sesión de coordinador, el enlace de la Sede abre el Portal de Sede',
    appInstanceInternal.currentView === 'portal' && appInstanceInternal.siteCode === 'SEDE-BCN-01');

  storageMock.setItem('vendguard_session', JSON.stringify({
    authType: 'site',
    token: 'token-demo-sede-02',
    location: { id: 2, site_code: 'SEDE-BCN-02', name: 'Sede Dos', address: 'Calle Dos 2', contact_name: 'Recepción' }
  }));
  const appInstanceOtherSite = { ...App.data() };
  App.created.call(appInstanceOtherSite);
  assert('6.15 Una sesión de otra sede no secuestra el enlace: queda la sede del correo',
    appInstanceOtherSite.currentView === 'portal' &&
    appInstanceOtherSite.siteCode === 'SEDE-BCN-01' &&
    storageMock.getItem('vendguard_session') === null);

  globalThis.window.location.search = '';
  storageMock.setItem('vendguard_session', JSON.stringify({
    authType: 'internal',
    token: 'token-demo-coordinacion',
    user: { id: 1, name: 'Coordinación', email: 'coordinacion@vendguard.internal', role: 'COORDINATOR' }
  }));
  const appInstanceRestored = { ...App.data() };
  App.created.call(appInstanceRestored);
  assert('6.16 Sin deep link la restauración de sesión sigue eligiendo el panel del rol',
    appInstanceRestored.currentView === 'coordinator');
  storageMock.removeItem('vendguard_session');

  // =====================================================================
  // CASO 7: Rediseño «Estudio Cálido» de QrReportView (M49 · T-M49-04)
  // =====================================================================
  console.log('\n--- Caso 7: Rediseño Estudio Cálido (Q1, Q2, Q4, Q5, QA-14, QA-17) ---');

  function createQrView(overrides = {}) {
    const instance = {
      ...QrReportView.data(),
      code: 'VEND-0101',
      site: 'SEDE-BCN-01',
      machine: { code: 'VEND-0101', model: 'Sanden Vendo G-Drink', machine_type: 'PERISHABLE_FOOD' },
      location: mockLocation,
      $emit: () => {},
      ...overrides
    };
    Object.assign(instance, QrReportView.methods);
    for (const [key, getter] of Object.entries(QrReportView.computed)) {
      Object.defineProperty(instance, key, { get: getter });
    }
    return instance;
  }

  assert('7.1 QrReportView registra VgIcon junto a los componentes públicos existentes',
    QrReportView.components?.VgIcon !== undefined &&
    QrReportView.components?.QrInactiveMachineNotice !== undefined &&
    QrReportView.components?.QrRefundRequestBlock !== undefined &&
    QrReportView.components?.QrSanitaryQuarantineModal !== undefined &&
    QrReportView.components?.QrSeasonalPauseNotice !== undefined);

  assert('7.2 La vista adopta la cáscara .vg-public-shell, skeleton y spinner tokenizados',
    QrReportView.template.includes('vg-public-shell') &&
    QrReportView.template.includes('vg-public-header') &&
    QrReportView.template.includes('vg-public-main') &&
    QrReportView.template.includes('vg-public-footer') &&
    QrReportView.template.includes('data-testid="loading-state"') &&
    QrReportView.template.includes('vg-public-skeleton') &&
    QrReportView.template.includes('vg-public-spinner'));

  const emojisInQrTemplate = (QrReportView.template.match(/\p{Extended_Pictographic}/gu) || [])
    .filter((character) => character !== '\u00A9');
  assert('7.3 El template elimina emojis (salvo © legal) y hex legados',
    emojisInQrTemplate.length === 0 &&
    !/#c8cfda|#f9fafb|#2560ff/i.test(QrReportView.template),
    emojisInQrTemplate.join(' '));

  assert('7.4 El chip de máquina usa MACHINE_TYPE_VG_ICONS, VgIcon lock/map-pin y estado bloqueado accesible',
    QrReportView.template.includes('machine-locked-chip') &&
    QrReportView.template.includes('machineTypeIcon') &&
    QrReportView.template.includes('<VgIcon name="lock"') &&
    QrReportView.template.includes('<VgIcon name="map-pin"') &&
    QrReportView.template.includes('Bloqueada en selección'));

  assert('7.5 El selector de categoría es un radiogroup táctil con VgIcon y aviso sanitario en perecederos (QA-13, A3)',
    QrReportView.template.includes('<fieldset') &&
    QrReportView.template.includes('role="radiogroup"') &&
    QrReportView.template.includes('id="category-select"') &&
    QrReportView.template.includes('data-testid="category-select"') &&
    QrReportView.template.includes('vg-public-radio-option') &&
    QrReportView.template.includes('name="incident-category"') &&
    QrReportView.template.includes('v-model="category"') &&
    QrReportView.template.includes('cat.vgIcon') &&
    QrReportView.template.includes('Prioridad sanitaria') &&
    !QrReportView.template.includes('<select'));

  let alertCalls = 0;
  const previousAlert = globalThis.alert;
  globalThis.alert = () => { alertCalls++; };

  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const revokedUrls = [];
  URL.createObjectURL = (file) => `blob:test/${file.name}`;
  URL.revokeObjectURL = (url) => { revokedUrls.push(url); };

  const photoView = createQrView();
  const oversizedEvent = {
    target: {
      value: 'C:\\fakepath\\grande.jpg',
      files: [{ name: 'grande.jpg', size: 6 * 1024 * 1024, type: 'image/jpeg' }]
    }
  };
  photoView.handlePhotoChange(oversizedEvent);
  assert('7.6 Una foto mayor de 5 MB fija photoError inline, limpia el input y no llama a window.alert (QA-17)',
    photoView.photoError === 'La fotografía no debe superar los 5 MB de tamaño.' &&
    oversizedEvent.target.value === '' &&
    alertCalls === 0);

  const invalidTypeEvent = {
    target: {
      value: 'C:\\fakepath\\doc.pdf',
      files: [{ name: 'doc.pdf', size: 1000, type: 'application/pdf' }]
    }
  };
  photoView.handlePhotoChange(invalidTypeEvent);
  assert('7.7 Un tipo de archivo no permitido fija photoError y limpia el input (QA-17)',
    photoView.photoError === 'Formato no válido. Usa JPG, PNG o WebP.' &&
    invalidTypeEvent.target.value === '' &&
    photoView.photoFile === null);

  assert('7.8 El template renderiza photoError con role=alert y aria-describedby en el input de foto',
    QrReportView.template.includes('photoError') &&
    QrReportView.template.includes('id="photo-error"') &&
    QrReportView.template.includes('aria-describedby="photo-error"') &&
    QrReportView.template.includes('role="alert"'));

  const previewView = createQrView();
  const firstPhoto = { name: 'uno.jpg', size: 1024, type: 'image/jpeg' };
  previewView.handlePhotoChange({ target: { value: 'uno.jpg', files: [firstPhoto] } });
  const firstPreviewUrl = previewView.photoPreviewUrl;
  const secondPhoto = { name: 'dos.png', size: 2048, type: 'image/png' };
  previewView.handlePhotoChange({ target: { value: 'dos.png', files: [secondPhoto] } });
  assert('7.9 Reemplazar la foto revoca la vista previa anterior y limpia photoError',
    Boolean(firstPreviewUrl) &&
    revokedUrls.includes(firstPreviewUrl) &&
    previewView.photoPreviewUrl === 'blob:test/dos.png' &&
    previewView.photoError === '');

  const secondPreviewUrl = previewView.photoPreviewUrl;
  if (typeof previewView.clearPhoto === 'function') previewView.clearPhoto();
  assert('7.10 clearPhoto revoca la vista previa y limpia archivo, URL y error',
    revokedUrls.includes(secondPreviewUrl) &&
    previewView.photoFile === null &&
    previewView.photoPreviewUrl === null &&
    previewView.photoError === '');

  const thirdPhoto = { name: 'tres.webp', size: 512, type: 'image/webp' };
  previewView.handlePhotoChange({ target: { value: 'tres.webp', files: [thirdPhoto] } });
  const thirdPreviewUrl = previewView.photoPreviewUrl;
  const unmountHook = QrReportView.beforeUnmount || previewView.beforeUnmount;
  if (typeof unmountHook === 'function') unmountHook.call(previewView);
  assert('7.11 beforeUnmount revoca la vista previa pendiente',
    revokedUrls.includes(thirdPreviewUrl));

  URL.createObjectURL = originalCreateObjectURL;
  URL.revokeObjectURL = originalRevokeObjectURL;
  if (previousAlert === undefined) {
    delete globalThis.alert;
  } else {
    globalThis.alert = previousAlert;
  }

  const precedencePayloads = [];
  api.qr.report = async (payload) => {
    precedencePayloads.push(payload);
    return {
      success: true,
      data: {
        ticket_code: 'INC-2026-0201',
        status: 'REGISTERED',
        merged: false,
        refund: { claimed_amount: 2.5, pickup_pin: '4821', tracking_url: '/?track=abc' }
      }
    };
  };

  const refundView = createQrView({
    description: 'La máquina retuvo dos euros y no dio producto.',
    reporterName: 'Valor Oculto',
    reporterPhone: '999888777',
    reporterEmail: '',
    refundClaim: {
      refund_requested: true,
      claimed_amount: 2.5,
      contact_name: 'Laura Sanitaria',
      contact_phone: '611222333',
      compensation_method: 'BIZUM',
      bizum_phone: '600111222',
      iban: '',
      product_attempted: ''
    },
    refundClaimValid: true
  });
  await refundView.submitReport();
  assert('7.12 Con devolución, contact_name/contact_phone visibles prevalecen sobre reporterName/reporterPhone ocultos (Q1, QA-14)',
    precedencePayloads.length === 1 &&
    precedencePayloads[0].reporter_name === 'Laura Sanitaria' &&
    precedencePayloads[0].reporter_phone === '611222333' &&
    precedencePayloads[0].contact_name === 'Laura Sanitaria' &&
    precedencePayloads[0].contact_phone === '611222333' &&
    !Object.prototype.hasOwnProperty.call(precedencePayloads[0], 'reporter_email'));

  const emailInContactView = createQrView({
    description: 'La máquina retuvo dos euros y no dio producto.',
    reporterName: 'Valor Oculto',
    reporterPhone: '999888777',
    reporterEmail: '',
    refundClaim: {
      refund_requested: true,
      claimed_amount: 2.5,
      contact_name: 'Laura Sanitaria',
      contact_phone: 'laura@correo.es',
      compensation_method: 'BIZUM',
      bizum_phone: '600111222',
      iban: '',
      product_attempted: ''
    },
    refundClaimValid: true
  });
  await emailInContactView.submitReport();
  assert('7.13 Si contact_phone trae un correo, reporter_phone viaja null y reporter_email no se autorrellena (Q1, QA-14)',
    precedencePayloads.length === 2 &&
    precedencePayloads[1].reporter_phone === null &&
    !Object.prototype.hasOwnProperty.call(precedencePayloads[1], 'reporter_email'));

  const nonRefundView = createQrView({
    description: 'La máquina no enfría y los yogures están templados.',
    reporterName: 'Ciudadano Normal',
    reporterPhone: '655443322'
  });
  await nonRefundView.submitReport();
  assert('7.14 Sin devolución, los campos de contacto normales siguen viajando (Q1)',
    precedencePayloads.length === 3 &&
    precedencePayloads[2].reporter_name === 'Ciudadano Normal' &&
    precedencePayloads[2].reporter_phone === '655443322');

  assert('7.15 Los datos de contacto se pliegan en .vg-public-details y se ocultan si hay devolución',
    QrReportView.template.includes('vg-public-details') &&
    QrReportView.template.includes('v-if="!refundRequested"') &&
    QrReportView.template.includes('reporter-name-input') &&
    QrReportView.template.includes('reporter-phone-input') &&
    QrReportView.template.includes('reporter-email-input') &&
    QrReportView.template.includes('Tu correo no se publica.'));

  const helperView = createQrView();
  assert('7.16 isEmailLike reconoce correos y descarta teléfonos (helper compartido)',
    typeof helperView.isEmailLike === 'function' &&
    helperView.isEmailLike(' laura@correo.es ') === true &&
    helperView.isEmailLike('611222333') === false &&
    helperView.isEmailLike('') === false);

  assert('7.17 machineTypeIcon resuelve el icono VgIcon por tipo de máquina con fallback package',
    (() => {
      const machineIconView = createQrView({
        machine: { code: 'VEND-0101', model: 'Sanden', machine_type: 'PERISHABLE_FOOD' }
      });
      const unknownIconView = createQrView({
        machine: { code: 'VEND-0101', model: 'Sanden', machine_type: 'UNKNOWN_TYPE' }
      });
      return machineIconView.machineTypeIcon === 'snowflake' && unknownIconView.machineTypeIcon === 'package';
    })());

  const transientCases = [
    { label: 'status 0', error: Object.assign(new Error('Sin conexión'), { status: 0 }) },
    { label: 'status 503', error: Object.assign(new Error('Servicio no disponible'), { status: 503 }) },
    { label: 'REQUEST_TIMEOUT', error: Object.assign(new Error('Tiempo agotado'), { code: 'REQUEST_TIMEOUT' }) },
    { label: 'NETWORK_ERROR', error: Object.assign(new Error('Fallo de red'), { code: 'NETWORK_ERROR' }) }
  ];
  const transientResults = [];
  for (const transientCase of transientCases) {
    api.qr.scan = async () => { throw transientCase.error; };
    const transientView = createQrView({ code: 'VEND-0101' });
    await transientView.resolveMachine();
    transientResults.push(transientView.statusMode);
  }
  assert('7.18 Los fallos transitorios se clasifican como LOAD_ERROR (Q2)',
    transientResults.every((mode) => mode === 'LOAD_ERROR'),
    transientResults.join(', '));

  api.qr.scan = async () => { throw Object.assign(new Error('No encontrada'), { status: 404 }); };
  const notFound404View = createQrView({ code: 'VEND-9999' });
  await notFound404View.resolveMachine();
  assert('7.19 Un 404 se clasifica como NOT_FOUND (Q2)', notFound404View.statusMode === 'NOT_FOUND');

  api.qr.scan = async () => { throw Object.assign(new Error('No encontrada'), { status: 404, code: 'MACHINE_NOT_FOUND_OR_INACTIVE', details: { location: { site_code: 'SEDE-BCN-01', contact_phone: '600111222' } } }); };
  const notFoundPhoneView = createQrView({ code: 'VEND-9999' });
  await notFoundPhoneView.resolveMachine();
  assert('7.19b Un 404 con details.location.contact_phone habilita el teléfono en NOT_FOUND (H-49-UI-01)',
    notFoundPhoneView.statusMode === 'NOT_FOUND' &&
    notFoundPhoneView.location?.contact_phone === '600111222');
  api.qr.scan = async () => { throw Object.assign(new Error('No encontrada'), { status: 404 }); };
  const notFoundNoPhoneView = createQrView({ code: 'VEND-9999', location: { contact_phone: '600000000' } });
  await notFoundNoPhoneView.resolveMachine();
  assert('7.19c Un 404 sin details no conserva un teléfono previo', notFoundNoPhoneView.location === null);
  assert('7.19d Los textos derivados no repiten el título y el importe usa formato es-ES (H-49-UI-08/09)',
    createQrView({ loadError: 'No pudimos conectar con el servicio. Revisa tu conexión e inténtalo de nuevo.' }).loadErrorDetail === 'Revisa tu conexión e inténtalo de nuevo.' &&
    createQrView({ loadError: 'No pudimos conectar con el servicio' }).loadErrorDetail === 'Revisa tu conexión e inténtalo de nuevo.' &&
    createQrView({ loadError: '' }).loadErrorDetail === 'Revisa tu conexión e inténtalo de nuevo.' &&
    createQrView({ loadError: 'Máquina no identificada o temporalmente fuera de servicio. Si necesitas asistencia, contacta con el servicio técnico.' }).notFoundDetail === 'Temporalmente fuera de servicio. Si necesitas asistencia, contacta con el servicio técnico.' &&
    createQrView({ loadError: 'Máquina no identificada.' }).notFoundDetail === 'Temporalmente fuera de servicio. Si necesitas asistencia, contacta con el servicio técnico.' &&
    createQrView({ loadError: 'Otro mensaje del API.' }).notFoundDetail === 'Otro mensaje del API.' &&
    createQrView({ loadError: '' }).notFoundDetail === 'Temporalmente fuera de servicio. Si necesitas asistencia, contacta con el servicio técnico.' &&
    createQrView({ submittedTicket: { refund: { claimed_amount: 2.5 } } }).formattedRefundAmount.replace(/\u00a0/g, ' ') === '2,50 €' &&
    createQrView({ submittedTicket: null }).formattedRefundAmount === '—');
  assert('7.19e El chip cambia fuera de CAN_REPORT y el formulario usa selector de foto y placeholders cortos (H-49-UI-05/06/07/13)',
    QrReportView.template.includes("statusMode === 'CAN_REPORT' ? 'Bloqueada en selección' : (statusMode === 'UNDER_WARRANTY' ? 'En garantía' : 'Aviso abierto')") &&
    QrReportView.template.includes('data-testid="photo-picker-btn"') &&
    QrReportView.template.includes('@click="$refs.photoInput.click()"') &&
    QrReportView.template.includes('data-testid="photo-input"') &&
    QrReportView.template.includes('placeholder="Describe el fallo (ej.: no cae el producto, no da cambio)."') &&
    QrReportView.template.includes('placeholder="Ej.: Ana García"') &&
    !QrReportView.template.includes('Para informarte de la resolución') &&
    QrReportView.template.includes('{{ formattedRefundAmount }}') &&
    !QrReportView.template.includes('toFixed(2)') &&
    QrReportView.template.includes('Máquina no identificada</h1>') &&
    QrReportView.template.includes('{{ notFoundDetail }}') &&
    QrReportView.template.includes('{{ loadErrorDetail }}'));

  assert('7.20 El template muestra LOAD_ERROR con Reintentar y salida a portada, y NOT_FOUND con tel: primario',
    QrReportView.template.includes('No pudimos conectar con el servicio') &&
    QrReportView.template.includes('Reintentar') &&
    QrReportView.template.includes('@click="resolveMachine"') &&
    QrReportView.template.includes("'tel:' + location.contact_phone") &&
    QrReportView.template.includes('Ir a la portada de VendGuard'));

  assert('7.21 ACTIVE_INCIDENT conserva testids, usa la copy «Aportar observación adicional» y no filtra datos internos (Q4)',
    QrReportView.template.includes('data-testid="active-incident-panel"') &&
    QrReportView.template.includes('data-testid="btn-add-comment"') &&
    QrReportView.template.includes('Aportar observación adicional') &&
    QrReportView.template.includes('data-testid="additional-comment-form"') &&
    QrReportView.template.includes('data-testid="comment-reporter-email-input"') &&
    QrReportView.template.includes('data-testid="comment-reporter-email-error"') &&
    QrReportView.template.includes('data-testid="warranty-panel"') &&
    QrReportView.template.includes('vg-btn-warning') &&
    !QrReportView.template.includes('assigned_technician') &&
    !QrReportView.template.includes('technician_phone'));

  const commentView = createQrView({ showCommentForm: true, submitError: 'Error previo de envío' });
  if (typeof commentView.cancelCommentForm === 'function') commentView.cancelCommentForm();
  assert('7.22 Cancelar el formulario de comentario lo cierra y limpia submitError (QA-17)',
    commentView.showCommentForm === false &&
    commentView.submitError === '');
  assert('7.23 El botón Cancelar del formulario de comentario invoca cancelCommentForm',
    QrReportView.template.includes('@click="cancelCommentForm"'));

  const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalDocument = globalThis.document;

  function installClipboard(writeTextImpl) {
    Object.defineProperty(globalThis, 'navigator', {
      value: { clipboard: writeTextImpl ? { writeText: writeTextImpl } : undefined },
      configurable: true,
      writable: true
    });
  }

  let copiedText = '';
  installClipboard(async (text) => { copiedText = text; });
  const copySuccessView = createQrView({
    submittedTicket: { ticket_code: 'INC-2026-0201', refund: { pickup_pin: '4821' } }
  });
  if (typeof copySuccessView.copyPickupPin === 'function') await copySuccessView.copyPickupPin();
  assert('7.24 copyPickupPin copia el PIN por Clipboard API y anuncia «Copiado» (Q5)',
    copiedText === '4821' &&
    copySuccessView.pinCopied === true &&
    copySuccessView.pinCopyFeedback === 'Copiado' &&
    copySuccessView.pinCopyError === false);
  if (copySuccessView.pinCopyTimer) clearTimeout(copySuccessView.pinCopyTimer);

  let execCommandResult = true;
  const executedCommands = [];
  globalThis.document = {
    createElement: () => ({
      value: '',
      style: {},
      setAttribute() {},
      focus() {},
      select() {},
      setSelectionRange() {}
    }),
    body: {
      appendChild() {},
      removeChild() {}
    },
    execCommand: (command) => {
      executedCommands.push(command);
      return execCommandResult;
    }
  };
  installClipboard(async () => { throw new Error('Clipboard bloqueado'); });

  const copyFallbackView = createQrView({
    submittedTicket: { ticket_code: 'INC-2026-0201', refund: { pickup_pin: '4821' } }
  });
  if (typeof copyFallbackView.copyPickupPin === 'function') await copyFallbackView.copyPickupPin();
  assert('7.25 copyPickupPin usa el fallback textarea + execCommand si Clipboard falla (Q5)',
    executedCommands.includes('copy') &&
    copyFallbackView.pinCopied === true &&
    copyFallbackView.pinCopyFeedback === 'Copiado' &&
    copyFallbackView.pinCopyError === false);
  if (copyFallbackView.pinCopyTimer) clearTimeout(copyFallbackView.pinCopyTimer);

  execCommandResult = false;
  const copyFailView = createQrView({
    submittedTicket: { ticket_code: 'INC-2026-0201', refund: { pickup_pin: '4821' } }
  });
  if (typeof copyFailView.copyPickupPin === 'function') await copyFailView.copyPickupPin();
  assert('7.26 Si ambos métodos fallan, copyPickupPin muestra el aviso inline anunciado (Q5)',
    copyFailView.pinCopyError === true &&
    copyFailView.pinCopied === false &&
    copyFailView.pinCopyFeedback === 'No se pudo copiar; anota el PIN mostrado arriba');

  if (originalNavigatorDescriptor) {
    Object.defineProperty(globalThis, 'navigator', originalNavigatorDescriptor);
  } else {
    delete globalThis.navigator;
  }
  if (originalDocument === undefined) {
    delete globalThis.document;
  } else {
    globalThis.document = originalDocument;
  }

  assert('7.27 La confirmación muestra Copiar PIN solo con pickup_pin, enlace primario y salida secundaria (Q5, QA-17)',
    QrReportView.template.includes('data-testid="refund-receipt-card"') &&
    QrReportView.template.includes('data-testid="refund-pickup-pin"') &&
    QrReportView.template.includes('v-if="submittedTicket.refund.pickup_pin"') &&
    QrReportView.template.includes('@click="copyPickupPin"') &&
    QrReportView.template.includes('Copiar PIN') &&
    QrReportView.template.includes('aria-live="polite"') &&
    QrReportView.template.includes('data-testid="refund-tracking-link"') &&
    QrReportView.template.includes('Seguir mi devolución') &&
    QrReportView.template.includes('vg-btn-primary'));

  assert('7.28 Las cuatro ramas exclusivas usan <h1> semántico (M50, RF-02.4)',
    QrReportView.template.includes('<h1 class="qr-title-display">') &&
    QrReportView.template.includes('<h1 class="qr-card-title">No pudimos conectar con el servicio</h1>') &&
    QrReportView.template.includes('<h1 class="qr-card-title">Máquina no identificada</h1>') &&
    QrReportView.template.includes('<h1 class="qr-card-title">Notificar Avería o Incidencia</h1>') &&
    !QrReportView.template.includes('Máquina no identificada</h2>') &&
    QrReportView.template.includes('<main class="vg-public-main">'));

  assert('7.29 H-50-QA-04: avería activa, garantía, formulario y resguardo usan jerarquía h1 → h2 sin saltos',
    QrReportView.template.includes('<h1 class="qr-active-title">Esta máquina ya tiene un aviso abierto</h1>') &&
    QrReportView.template.includes('<h1 class="qr-warranty-title">Máquina reparada recientemente</h1>') &&
    QrReportView.template.includes('<h2 id="refund-receipt-title" class="qr-card-title">Resguardo de tu solicitud de devolución</h2>') &&
    QrReportView.template.includes('<h2 class="qr-form-subtitle">Añadir detalles sobre la avería:</h2>') &&
    !QrReportView.template.includes('<h3 class="qr-active-title">') &&
    !QrReportView.template.includes('<h3 class="qr-warranty-title">') &&
    !QrReportView.template.includes('<h3 id="refund-receipt-title"') &&
    !QrReportView.template.includes('<h4 class="qr-form-subtitle">') &&
    designTokensSource.includes('.qr-warranty-title {\n  font-size: var(--font-size-heading-lg);') &&
    designTokensSource.includes('.qr-form-subtitle {\n  font-size: var(--font-size-heading-md);'));

  // =====================================================================
  // Resumen Final
  // =====================================================================
  console.log('\n======================================================================');
  if (failures === 0) {
    console.log(` RESULTADO: ¡TODAS LAS PRUEBAS PASARON (${assertions} aserciones, 0 fallos)!`);
  } else {
    console.error(` RESULTADO: ${failures} PRUEBA(S) FALLIDA(S) de ${assertions} evaluadas.`);
  }
  console.log('======================================================================\n');

  if (failures > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Error fatal en ejecución de tests:', err);
  process.exit(1);
});
