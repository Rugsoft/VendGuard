/**
 * VendGuard - PublicRefundTrackingView Test Suite (T-REF-15)
 *
 * Acceptance checks for public tracking by token, status timeline, reception PIN,
 * contact rectification, and app routing through ?track=.
 * Native Node.js ESM only; no DOM or third-party test dependencies.
 */

import { ApiClient, api } from '../../public/assets/js/api.js';
import { App } from '../../public/assets/js/app.js';
import { PublicRefundTrackingView, isValidTrackingIban } from '../../public/assets/js/views/PublicRefundTrackingView.js';

let assertions = 0;
let failures = 0;

function assert(description, condition) {
  assertions++;
  if (condition) {
    console.log(`  [PASS] ${description}`);
  } else {
    console.error(`  [FAIL] ${description}`);
    failures++;
  }
}

function createView(token = 'a'.repeat(64)) {
  const instance = {
    ...PublicRefundTrackingView.data.call({ token }),
    trackingToken: token
  };
  Object.assign(instance, PublicRefundTrackingView.methods);
  for (const [key, getter] of Object.entries(PublicRefundTrackingView.computed)) {
    Object.defineProperty(instance, key, { get: getter });
  }
  return instance;
}

const trackingToken = 'b'.repeat(64);
const pendingContact = {
  claimed_amount: 2.5,
  product_attempted: 'Café con leche',
  compensation_method: 'BIZUM',
  status: 'PENDING_CONTACT',
  status_label: 'Pendiente de contacto para completar datos',
  status_description: 'Necesitamos corregir sus datos de pago.',
  pickup_pin: null,
  can_rectify_data: true,
  machine_code: 'VEND-0101',
  location_name: 'Hospital del Mar',
  created_at: '2026-10-01T10:15:00+02:00',
  updated_at: '2026-10-01T11:45:00+02:00'
};

async function runTests() {
  console.log('======================================================================');
  console.log(' VendGuard: Frontend Test Suite - PublicRefundTrackingView (T-REF-15)');
  console.log('======================================================================\n');

  console.log('--- Public API client contract ---');
  const client = new ApiClient('/api');
  let fetchCall = null;
  globalThis.fetch = async (url, options) => {
    fetchCall = { url, options };
    return {
      ok: true,
      status: 200,
      headers: new Map([['content-type', 'application/json']]),
      json: async () => ({ success: true, data: { status: 'PENDING_INSPECTION' } })
    };
  };
  await client.publicRefunds.track(trackingToken);
  assert('Tracking GET calls the public endpoint with an encoded token',
    fetchCall?.url === `/api/public/refunds/track?token=${trackingToken}` && fetchCall?.options.method === 'GET');
  await client.publicRefunds.rectify(trackingToken, { bizum_phone: '600111222' });
  assert('Rectification PATCH sends only the public endpoint and supplied correction',
    fetchCall?.url === `/api/public/refunds/track?token=${trackingToken}`
      && fetchCall?.options.method === 'PATCH'
      && fetchCall?.options.body === JSON.stringify({ bizum_phone: '600111222' }));

  console.log('\n--- App deep-link routing and view registration ---');
  globalThis.window = { location: { search: `?track=${trackingToken}` } };
  const appInstance = { ...App.data() };
  App.created.call(appInstance);
  assert('The ?track= deep link selects the public tracking view before session restore',
    appInstance.currentView === 'tracking' && appInstance.trackingToken === trackingToken);
  assert('App registers and renders PublicRefundTrackingView without the private shell',
    App.components.PublicRefundTrackingView === PublicRefundTrackingView
      && App.template.includes('<PublicRefundTrackingView')
      && App.template.includes("currentView !== 'tracking'"));

  console.log('\n--- Tracking state, timeline, and public receipt ---');
  let trackedToken = '';
  api.publicRefunds.track = async (token) => {
    trackedToken = token;
    return { ...pendingContact };
  };
  const instance = createView(trackingToken);
  await instance.loadTracking();
  assert('The view loads the DTO using its URL token', trackedToken === trackingToken && instance.refund?.status === 'PENDING_CONTACT');
  assert('The status timeline marks the payment step as current',
    instance.timelineSteps[2].state === 'current' && instance.timelineSteps[1].state === 'complete');
  assert('The public summary includes amount and machine/site context',
    instance.formattedAmount.replace(/\s/g, '') === '2,50€' && instance.refund.machine_code === 'VEND-0101' && instance.refund.location_name === 'Hospital del Mar');
  assert('The native IBAN validation accepts a valid international checksum', isValidTrackingIban('GB82 WEST 1234 5698 7654 32'));
  assert('The native IBAN validation rejects a false checksum', !isValidTrackingIban('GB82 WEST 1234 5698 7654 3211'));
  assert('The tracking template contains the timeline and public status description',
    PublicRefundTrackingView.template.includes('tracking-timeline')
      && PublicRefundTrackingView.template.includes('status_description'));
  assert('The template never renders stored payment details from the public DTO',
    !PublicRefundTrackingView.template.includes('refund.iban')
      && !PublicRefundTrackingView.template.includes('refund.bizum_phone'));

  console.log('\n--- Pickup PIN and contact correction ---');
  api.publicRefunds.track = async () => ({
    ...pendingContact,
    status: 'DEPOSITED_AT_RECEPTION',
    status_label: 'Efectivo depositado en conserjería',
    pickup_pin: '4821',
    can_rectify_data: false
  });
  const deposited = createView(trackingToken);
  await deposited.loadTracking();
  assert('The reception card shows the PIN only for DEPOSITED_AT_RECEPTION',
    deposited.showPickupPin && deposited.refund.pickup_pin === '4821'
      && PublicRefundTrackingView.template.includes('pickup_pin'));

  let correction = null;
  let reloads = 0;
  api.publicRefunds.rectify = async (token, payload) => {
    correction = { token, payload };
    return { status: 'VERIFIED_PENDING_PAYMENT' };
  };
  api.publicRefunds.track = async () => {
    reloads++;
    return { ...pendingContact, status: 'VERIFIED_PENDING_PAYMENT', can_rectify_data: false };
  };
  const rectifying = createView(trackingToken);
  rectifying.refund = { ...pendingContact };
  rectifying.bizumPhone = '600111222';
  assert('PENDING_CONTACT exposes a valid Bizum correction', rectifying.canRectify && rectifying.isRectificationValid);
  await rectifying.submitRectification();
  assert('Submitting correction sends the token and Bizum field, then reloads status',
    correction?.token === trackingToken
      && correction?.payload?.bizum_phone === '600111222'
      && rectifying.refund.status === 'VERIFIED_PENDING_PAYMENT'
      && reloads === 1);
  assert('The form is shown only for PENDING_CONTACT with can_rectify_data',
    PublicRefundTrackingView.template.includes('v-if="canRectify"')
      && PublicRefundTrackingView.computed.canRectify.call({ refund: { status: 'PENDING_CONTACT', can_rectify_data: true } })
      && !PublicRefundTrackingView.computed.canRectify.call({ refund: { status: 'PENDING_CONTACT', can_rectify_data: false } }));

  const ibanRectification = createView(trackingToken);
  ibanRectification.refund = { ...pendingContact, compensation_method: 'TRANSFERENCIA_BANCARIA' };
  ibanRectification.iban = 'GB82 WEST 1234 5698 7654 32';
  assert('PENDING_CONTACT accepts a valid international IBAN for transfer', ibanRectification.isRectificationValid);
  await ibanRectification.submitRectification();
  assert('IBAN rectification submits the normalized value through the public PATCH',
    correction?.payload?.iban === 'GB82WEST12345698765432'
      && correction?.payload?.bizum_phone === undefined);

  const missing = createView('');
  let missingTokenRequested = false;
  api.publicRefunds.track = async () => { missingTokenRequested = true; return {}; };
  await missing.loadTracking();
  assert('An absent token displays an error without making an API request',
    Boolean(missing.errorMessage) && !missingTokenRequested);

  console.log('\n--- M49: Estudio Cálido, «Acción Primero», A1, Q3, Q5 y QA-17 ---');
  const template = PublicRefundTrackingView.template;
  const strippedTemplate = template.replace(/©/g, '');

  assert('M49.1 La vista registra VgIcon y envuelve en la cáscara pública .vg-public-shell con cabecera y pie © (D1)',
    PublicRefundTrackingView.components?.VgIcon !== undefined &&
    template.includes('vg-public-shell') &&
    template.includes('vg-public-header') &&
    template.includes('VendGuard') &&
    template.includes('Seguimiento') &&
    template.includes('vg-public-main') &&
    template.includes('vg-public-footer') &&
    template.includes('©'));

  assert('M49.2 El skeleton solo aparece en la carga inicial (loading && !refund) (D4)',
    template.includes('v-if="loading && !refund"') &&
    template.includes('vg-public-skeleton') &&
    !template.includes('v-if="loading"'));

  assert('M49.3 Cero ✓ literal, cero emojis y cero hex en la plantilla (A1, QA-9, QA-16)',
    !template.includes('\u2713') &&
    !/\p{Extended_Pictographic}/u.test(strippedTemplate) &&
    !/#[0-9a-fA-F]{3,8}\b/.test(template));

  assert('M49.4 Estado REJECTED: 4 pasos con Tramitación no aplicable (skipped) y Solicitud desestimada (rejected) (A1, C4)',
    (() => {
      const rejected = createView(trackingToken);
      rejected.refund = {
        ...pendingContact,
        status: 'REJECTED',
        status_label: 'Solicitud desestimada',
        can_rectify_data: false
      };
      const steps = rejected.timelineSteps;
      return steps.length === 4 &&
        steps[0].state === 'complete' &&
        steps[1].state === 'complete' &&
        steps[2].id === 'processing' &&
        steps[2].state === 'skipped' &&
        steps[2].label === 'Tramitación no aplicable' &&
        steps[3].id === 'finished' &&
        steps[3].state === 'rejected' &&
        steps[3].label === 'Solicitud desestimada';
    })());

  assert('M49.5 La plantilla usa VgIcon check/x-circle en la línea temporal y ningún ✓ literal (A1)',
    template.includes('tracking-timeline') &&
    template.includes('vg-public-timeline') &&
    template.includes('name="check"') &&
    template.includes('name="x-circle"') &&
    template.includes("step.state === 'rejected'") &&
    !template.includes('\u2713'));

  const pickupIndex = template.indexOf('data-testid="pickup-pin-card"');
  const rectificationIndex = template.indexOf('id="rectification-title"');
  const summaryIndex = template.indexOf('data-testid="tracking-summary-card"');
  const timelineIndex = template.indexOf('tracking-timeline');
  assert('M49.6 «Acción Primero»: PIN y rectificación se renderizan antes del resumen y del timeline (EARS-04.2)',
    pickupIndex > -1 && rectificationIndex > -1 && summaryIndex > -1 && timelineIndex > -1 &&
    pickupIndex < summaryIndex && pickupIndex < timelineIndex &&
    rectificationIndex < summaryIndex && rectificationIndex < timelineIndex);

  const rectCardChunk = rectificationIndex > -1 && summaryIndex > rectificationIndex
    ? template.slice(rectificationIndex, summaryIndex)
    : '';
  assert('M49.7 Rectificación: inputs .vg-input con borde accesible, aria-describedby y aria-invalid (QA-16)',
    rectCardChunk.includes('vg-input') &&
    rectCardChunk.includes('aria-describedby') &&
    rectCardChunk.includes('aria-invalid') &&
    template.includes('var(--color-warning-text)') &&
    !rectCardChunk.includes('<select'));

  assert('M49.8 Tarjeta de resumen con badge pastel semántico para los 8 RefundStatus e importe tabular-nums (EARS-04.3)',
    (() => {
      const expected = {
        PENDING_INSPECTION: 'info',
        DEPOSITED_AT_RECEPTION: 'success',
        VERIFIED_PENDING_PAYMENT: 'info',
        REQUIRES_COORDINATOR_APPROVAL: 'lavender',
        PENDING_CONTACT: 'warning',
        PAID_DIGITAL: 'success',
        REFUNDED_IN_HAND: 'success',
        REJECTED: 'error'
      };
      if (typeof PublicRefundTrackingView.computed.statusBadgeVariant !== 'function') return false;
      return Object.entries(expected).every(([status, variant]) => {
        const view = createView(trackingToken);
        view.refund = { ...pendingContact, status };
        return view.statusBadgeVariant === variant;
      }) &&
        template.includes('statusBadgeStyle') &&
        template.includes('tracking-summary-card') &&
        template.includes('tabular-nums');
    })());

  assert('M49.9 Metadatos del resumen usan VgIcon package/map-pin y la privacidad usa VgIcon lock (D4)',
    template.includes('name="package"') &&
    template.includes('name="map-pin"') &&
    template.includes('name="lock"') &&
    template.includes('Tu enlace es personal'));

  const q3View = createView(trackingToken);
  q3View.refund = { ...pendingContact };
  q3View.bizumPhone = '600111222';
  let q3ReloadAttempt = 0;
  api.publicRefunds.rectify = async () => ({ status: 'VERIFIED_PENDING_PAYMENT' });
  api.publicRefunds.track = async () => {
    q3ReloadAttempt++;
    throw new Error('Red temporalmente no disponible');
  };
  await q3View.submitRectification();
  assert('M49.10 Tras PATCH exitoso se oculta el formulario y se conserva el estado al fallar la recarga (Q3)',
    q3View.rectificationSubmitted === true &&
    q3View.canRectify === false &&
    q3View.refund?.status === 'PENDING_CONTACT' &&
    q3View.successMessage.includes('Hemos actualizado tus datos') &&
    q3View.reloadErrorMessage === 'Red temporalmente no disponible' &&
    q3View.errorMessage === '' &&
    q3View.loading === false &&
    q3ReloadAttempt === 1);

  assert('M49.11 La tarjeta de rectificación usa v-if="canRectify" y ofrece Reintentar actualización (Q3, QA-17)',
    template.includes('v-if="canRectify"') &&
    template.includes('Reintentar actualización') &&
    template.includes('reloadErrorMessage') &&
    template.includes('@click="loadTracking"'));

  assert('M49.12 canRectify incluye !rectificationSubmitted y conserva el literal v-if="canRectify" (Q3)',
    (() => {
      const locked = createView(trackingToken);
      locked.refund = { status: 'PENDING_CONTACT', can_rectify_data: true };
      locked.rectificationSubmitted = true;
      return locked.canRectify === false &&
        template.includes('v-if="canRectify"') &&
        PublicRefundTrackingView.computed.canRectify.call({ refund: { status: 'PENDING_CONTACT', can_rectify_data: true } }) === true;
    })());

  let watchReloads = 0;
  api.publicRefunds.track = async () => {
    watchReloads++;
    return { ...pendingContact, status: 'PENDING_INSPECTION', can_rectify_data: false, pickup_pin: null };
  };
  const watched = createView('a'.repeat(64));
  watched.rectificationSubmitted = true;
  watched.reloadErrorMessage = 'Error de recarga';
  watched.successMessage = 'Mensaje previo';
  watched.errorMessage = 'Error previo';
  watched.bizumPhone = '600111222';
  watched.iban = 'ES000000000000000000000000';
  const tokenWatcher = PublicRefundTrackingView.watch?.token;
  if (typeof tokenWatcher === 'function') {
    await tokenWatcher.call(watched, 'c'.repeat(64));
  }
  assert('M49.13 Cambiar la prop token reinicia el estado transitorio y recarga (QA-17)',
    typeof tokenWatcher === 'function' &&
    watched.trackingToken === 'c'.repeat(64) &&
    watched.rectificationSubmitted === false &&
    watched.reloadErrorMessage === '' &&
    watched.successMessage === '' &&
    watched.errorMessage === '' &&
    watched.bizumPhone === '' &&
    watched.iban === '' &&
    watchReloads === 1);

  const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalDocument = globalThis.document;

  function installClipboard(writeTextImpl) {
    Object.defineProperty(globalThis, 'navigator', {
      value: { clipboard: writeTextImpl ? { writeText: writeTextImpl } : undefined },
      configurable: true,
      writable: true
    });
  }

  let copiedPin = '';
  installClipboard(async (text) => { copiedPin = text; });
  const pinSuccessView = createView(trackingToken);
  pinSuccessView.refund = { ...pendingContact, status: 'DEPOSITED_AT_RECEPTION', pickup_pin: '4821' };
  if (typeof pinSuccessView.copyPickupPin === 'function') await pinSuccessView.copyPickupPin();
  assert('M49.14 copyPickupPin copia el PIN por Clipboard API y anuncia «Copiado» (Q5)',
    copiedPin === '4821' &&
    pinSuccessView.pinCopied === true &&
    pinSuccessView.pinCopyFeedback === 'Copiado' &&
    pinSuccessView.pinCopyError === false);
  if (pinSuccessView.pinCopyTimer) clearTimeout(pinSuccessView.pinCopyTimer);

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

  const pinFallbackView = createView(trackingToken);
  pinFallbackView.refund = { ...pendingContact, status: 'DEPOSITED_AT_RECEPTION', pickup_pin: '4821' };
  if (typeof pinFallbackView.copyPickupPin === 'function') await pinFallbackView.copyPickupPin();
  assert('M49.15 copyPickupPin usa el fallback textarea + execCommand si Clipboard falla (Q5)',
    executedCommands.includes('copy') &&
    pinFallbackView.pinCopied === true &&
    pinFallbackView.pinCopyFeedback === 'Copiado' &&
    pinFallbackView.pinCopyError === false);
  if (pinFallbackView.pinCopyTimer) clearTimeout(pinFallbackView.pinCopyTimer);

  execCommandResult = false;
  const pinFailView = createView(trackingToken);
  pinFailView.refund = { ...pendingContact, status: 'DEPOSITED_AT_RECEPTION', pickup_pin: '4821' };
  if (typeof pinFailView.copyPickupPin === 'function') await pinFailView.copyPickupPin();
  assert('M49.16 Si ambos métodos fallan, copyPickupPin muestra el aviso inline anunciado (Q5)',
    pinFailView.pinCopyError === true &&
    pinFailView.pinCopied === false &&
    pinFailView.pinCopyFeedback === 'No se pudo copiar; anota el PIN mostrado arriba');

  const originalClearTimeout = globalThis.clearTimeout;
  let clearedTimerId = null;
  const unmountView = createView(trackingToken);
  const fakeTimer = setTimeout(() => {}, 1000);
  unmountView.pinCopyTimer = fakeTimer;
  globalThis.clearTimeout = (id) => {
    clearedTimerId = id;
    return originalClearTimeout(id);
  };
  if (typeof PublicRefundTrackingView.beforeUnmount === 'function') {
    PublicRefundTrackingView.beforeUnmount.call(unmountView);
  }
  globalThis.clearTimeout = originalClearTimeout;
  if (unmountView.pinCopyTimer) clearTimeout(unmountView.pinCopyTimer);
  assert('M49.17 beforeUnmount limpia el timer de copia de PIN (QA-17)',
    typeof PublicRefundTrackingView.beforeUnmount === 'function' &&
    clearedTimerId === fakeTimer &&
    unmountView.pinCopyTimer === null);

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

  assert('M49.18 El botón Copiar PIN está en la tarjeta de acción y el aviso es aria-live="polite" (Q5)',
    template.includes('Copiar PIN') &&
    template.includes('@click="copyPickupPin"') &&
    template.includes('aria-live="polite"') &&
    template.includes('pickup_pin') &&
    template.includes('vg-public-pin-display'));

  assert('M49.19 La plantilla muestra el estado en badge pastel y el importe formateado (EARS-04.3)',
    template.includes('vg-badge') &&
    template.includes('formattedAmount') &&
    template.includes('status_description') &&
    template.includes('refund.machine_code') &&
    template.includes('refund.location_name') &&
    template.includes('refund.product_attempted'));

  api.publicRefunds.track = async () => { throw Object.assign(new Error('No hemos encontrado ninguna solicitud con este enlace.'), { status: 404, code: 'REFUND_NOT_FOUND' }); };
  const finalErrorView = createView(trackingToken);
  await finalErrorView.loadTracking();
  api.publicRefunds.track = async () => { throw Object.assign(new Error('Servicio no disponible'), { status: 503 }); };
  const transientErrorView = createView(trackingToken);
  await transientErrorView.loadTracking();
  const emptyTokenView = createView('');
  await emptyTokenView.loadTracking();
  assert('M49.20b Error definitivo (404 o token vacío) ofrece portada; el transitorio (503) conserva «Volver a intentar» (H-49-UI-10)',
    finalErrorView.errorIsFinal === true &&
    transientErrorView.errorIsFinal === false &&
    emptyTokenView.errorIsFinal === true &&
    template.includes('data-testid="tracking-error-home"') &&
    template.includes('data-testid="tracking-error-retry"') &&
    template.includes('Ir a la portada de VendGuard') &&
    template.includes('Volver a intentar') &&
    template.includes('v-if="errorIsFinal"'));

  assert('M49.20c El resumen apila chip, título e importe y «Producto:» usa VgIcon shopping-bag (H-49-UI-12)',
    template.includes('flex-direction: column; align-items: flex-start; gap: 6px;') &&
    !template.includes('justify-content: space-between; gap: 12px; align-items: flex-start;') &&
    template.includes('refund.product_attempted') &&
    /name="shopping-bag"[\s\S]{0,120}Producto:/.test(template));

  assert('M49.20 Blindaje Art. V.4: sin refund.iban ni refund.bizum_phone en la plantilla (EARS-04.5)',
    !template.includes('refund.iban') &&
    !template.includes('refund.bizum_phone'));

  assert('M49.21 Un único <h1> visible en la rama activa: acción principal o estado (M50, RF-02.4)',
    template.includes('<h1 style="margin: 0 0 6px; font-family: var(--font-display); font-size: 20px; color: var(--color-ink);">Tu dinero está en conserjería</h1>') &&
    template.includes('<h1 id="rectification-title" style="margin: 0 0 6px; font-family: var(--font-display); font-size: 20px; color: var(--color-ink);">Corrige tus datos de pago</h1>') &&
    template.includes('<h1 v-if="!showPickupPin && !canRectify" style="margin: 0; font-family: var(--font-display); font-size: 22px; color: var(--color-ink);">{{ refund.status_label }}</h1>') &&
    template.includes('<h2 v-else style="margin: 0; font-family: var(--font-display); font-size: 22px; color: var(--color-ink);">{{ refund.status_label }}</h2>') &&
    template.includes('<h1 style="margin: 0 0 6px; font-family: var(--font-display); font-size: 22px; color: var(--color-ink);">No se ha podido cargar el seguimiento</h1>') &&
    template.includes('<h2 id="refund-timeline-title"') &&
    template.includes('<main class="vg-public-main">'));

  console.log('\n======================================================================');
  if (failures === 0) {
    console.log(` RESULTADO: TODAS LAS PRUEBAS PASARON (${assertions} aserciones, 0 fallos).`);
    console.log(' CONDICIÓN T-REF-15 CUMPLIDA.');
  } else {
    console.error(` RESULTADO: ${failures} PRUEBA(S) FALLIDA(S) de ${assertions}.`);
    process.exitCode = 1;
  }
  console.log('======================================================================');
}

runTests().catch((error) => {
  console.error('Fatal test error:', error);
  process.exitCode = 1;
});
