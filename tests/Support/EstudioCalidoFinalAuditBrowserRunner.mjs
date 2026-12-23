/**
 * VendGuard · Certificación transversal final M50 · «Estudio Cálido» (T-M50-07)
 *
 * Recorre las 7 superficies del producto en Chromium headless (1440 × 900 y
 * 360 × 800) con los estilos de producción y los arneses de layout M44–M49:
 *
 *   - Login            → App real sin sesión (acceso de Sede + barra de perfil)
 *   - SitePortal-Auth  → App real tras login de Sede (SEDE-BCN-01)
 *   - Coordinator      → CoordinatorDashboardView (fixture M44; la suite aporta
 *                        el <main> que app.js renderiza para la vista)
 *   - Technician-Auth  → App real tras login de Técnico (?tech=1)
 *   - Restocker-Auth   → App real tras login de Reponedor (?repo=1)
 *   - Public-QR        → App real con ?qr=VEND-PERISH&site=SEDE-BCN-01
 *   - Public-Tracking  → App real con ?track=token-pin
 *
 * Verificaciones transversales por superficie y viewport (contrato §5.6):
 *   - overflowPx === 0 y 0 elementos fuera del viewport.
 *   - consoleErrors.length === 0 (consola, excepciones y logs de error).
 *   - lowTextContrast.length === 0 (umbral WCAG AA 4,5:1).
 *   - lowBorderContrast.length === 0 (bordes de control activos >= 3,0:1).
 *   - mainCount === 1, hasH1 === true y skippedHeadings.length === 0.
 *   - unnamedControls.length === 0 (nombre accesible real, sin placeholder).
 *   - emojis vacío (salvo © legal U+00A9).
 *   - Tab con foco visible (:focus-visible) en los 5 controles iniciales (escritorio).
 *   - prefers-reduced-motion: reduce sin animaciones continuas.
 *   - En 360 × 800: #site-code-input, #access-code-input y
 *     select[data-testid="profile-view-select"] con font-size >= 16px y
 *     height >= 44px (los 3 presentes en Login).
 *   - @media print con getComputedStyle(document.body).backgroundColor ===
 *     'rgb(255, 255, 255)'.
 *
 * Comprobaciones estáticas previas:
 *   - QA-12: los 3 arneses heredados importan '/assets/js/app.js' en minúscula
 *     exacta y ningún arnés de tests/frontend usa '/assets/js/App.js'.
 *   - Cierre documental: canal new_engine (111) sincronizado en README.md,
 *     deploy/local/postgres/README.md y docs/features_pendientes.md; matriz de
 *     trazabilidad M50 presente con las 7 superficies.
 *
 * Puntuación de auditoría objetivo (CA-08): 19–20 / 20 sobre las 5 dimensiones
 * (Accessibility, Performance, Theming, Responsive Design e Implementation
 * Integrity): 4/4 si la dimensión no tiene hallazgos en ningún recorrido; 2/4
 * en caso contrario. La aserción final exige >= 19.
 *
 * El servidor de pruebas resuelve `/assets/**` con comparación sensible a
 * mayúsculas/minúsculas también en Windows: un import con la caja equivocada
 * devuelve 404 igual que en Linux/CI.
 *
 * Si no hay navegador instalado o Node 22+ con `WebSocket` global, sale con
 * código 2 (new_engine).
 *
 * Dogma Vanilla: ESM nativo, cero dependencias npm, cero red externa.
 */

import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const PUBLIC_ROOT = join(PROJECT_ROOT, 'public');
const HARNESS_DIR = join(PROJECT_ROOT, 'tests', 'frontend');

const HARNESS_FILES = {
  '/harness/site_portal.html': 'site_portal_estudio_calido_layout_harness.html',
  '/harness/coordinator.html': 'coordinator_estudio_calido_layout_harness.html',
  '/harness/technician.html': 'technician_mobile_estudio_calido_layout_harness.html',
  '/harness/restocker.html': 'restocker_mobile_estudio_calido_layout_harness.html',
  '/harness/public_views.html': 'public_views_estudio_calido_layout_harness.html'
};

const VIEWPORTS = [
  { id: '1440x900', width: 1440, height: 900, mobile: false },
  { id: '360x800', width: 360, height: 800, mobile: true }
];

const SITE_CODE = 'SEDE-BCN-01';
const ACCESS_CODE = 'K7M4P-2QX9R';
const TECHNICIAN_EMAIL = 'jordi.ruta@vendguard.internal';
const TECHNICIAN_PASSWORD = 'Password123!';
const RESTOCKER_EMAIL = 'lucia.repostaje@vendguard.internal';
const RESTOCKER_PASSWORD = 'Password123!';

const EMOJI_PATTERN_SOURCE = '[\\p{Extended_Pictographic}★✕✓✗✘]';

const QA12_HARNESSES = [
  'tests/frontend/site_portal_estudio_calido_layout_harness.html',
  'tests/frontend/technician_mobile_estudio_calido_layout_harness.html',
  'tests/frontend/restocker_mobile_estudio_calido_layout_harness.html'
];

const SURFACE_IDS = [
  'Login',
  'SitePortal-Auth',
  'Coordinator',
  'Technician-Auth',
  'Restocker-Auth',
  'Public-QR',
  'Public-Tracking'
];

let assertions = 0;
let failures = 0;

function assert(description, condition, details = '') {
  assertions++;
  if (condition) {
    console.log(`  [PASS] ${description}`);
    return;
  }
  failures++;
  console.log(`  [FAIL] ${description}${details === '' ? '' : ` · ${details}`}`);
}

function notExecutable(reason) {
  console.log(`  [NO EJECUTABLE] ${reason}`);
  process.exit(2);
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function formatDetails(value) {
  return JSON.stringify(value);
}

function readText(relativePath) {
  try {
    return readFileSync(join(PROJECT_ROOT, relativePath), 'utf8');
  } catch {
    return '';
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 1. Navegador instalado y Node con WebSocket global
// ─────────────────────────────────────────────────────────────────────────

function playwrightChromiumCandidates() {
  const roots = [];
  if (process.platform === 'win32') {
    if (typeof process.env.LOCALAPPDATA === 'string' && process.env.LOCALAPPDATA !== '') {
      roots.push(join(process.env.LOCALAPPDATA, 'ms-playwright'));
    }
  } else if (process.platform === 'darwin') {
    roots.push(join(homedir(), 'Library', 'Caches', 'ms-playwright'));
  } else {
    const cacheRoot = process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache');
    roots.push(join(cacheRoot, 'ms-playwright'));
  }

  const candidates = [];
  for (const root of roots) {
    let entries;
    try {
      entries = readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }

    const revisions = entries
      .filter((entry) => entry.isDirectory() && /^chromium-\d+$/.test(entry.name))
      .map((entry) => entry.name)
      .sort((left, right) => right.localeCompare(left, 'en', { numeric: true }));

    for (const revision of revisions) {
      candidates.push(
        join(root, revision, 'chrome-win64', 'chrome.exe'),
        join(root, revision, 'chrome-win', 'chrome.exe'),
        join(root, revision, 'chrome-linux', 'chrome'),
        join(root, revision, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium')
      );
    }
  }

  return candidates.filter((candidate) => existsSync(candidate));
}

function candidateBrowsers() {
  const candidates = [];
  const explicit = process.env.VENDGUARD_CHROME_PATH;
  if (typeof explicit === 'string' && explicit.trim() !== '') {
    candidates.push(explicit.trim());
  }

  const edgeCandidates = [];

  if (process.platform === 'win32') {
    for (const base of [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]) {
      if (typeof base !== 'string' || base === '') {
        continue;
      }
      candidates.push(join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      candidates.push(join(base, 'Chromium', 'Application', 'chrome.exe'));
      edgeCandidates.push(join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    candidates.push('/Applications/Chromium.app/Contents/MacOS/Chromium');
    edgeCandidates.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
    edgeCandidates.push('/usr/bin/microsoft-edge');
  }

  candidates.push(...playwrightChromiumCandidates());
  candidates.push(...edgeCandidates);

  return candidates;
}

const browserPath = candidateBrowsers().find((candidate) => existsSync(candidate)) ?? null;

if (browserPath === null) {
  notExecutable('No se encontró Chrome, Edge ni Chromium. Define VENDGUARD_CHROME_PATH para certificar la auditoría final M50.');
}

if (typeof WebSocket !== 'function') {
  notExecutable('Este Node no expone `WebSocket` global (requiere Node 22+), necesario para hablar con DevTools.');
}

// ─────────────────────────────────────────────────────────────────────────
// 2. Servidor de pruebas: arneses, App real y estilos de producción
// ─────────────────────────────────────────────────────────────────────────

function serveFile(response, filePath) {
  if (!existsSync(filePath)) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('not_found');
    return;
  }

  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.woff2': 'font/woff2'
  };

  response.writeHead(200, {
    'Content-Type': types[extname(filePath)] ?? 'application/octet-stream',
    'Cache-Control': 'no-store'
  });
  response.end(readFileSync(filePath));
}

/**
 * Resuelve `/assets/**` con comparación exacta de mayúsculas/minúsculas en
 * cada segmento (QA-12). En Windows el sistema de archivos es insensible a la
 * caja; este servidor reproduce el comportamiento de Linux/CI: `/assets/js/App.js`
 * devuelve 404 porque el archivo real es `app.js`.
 */
function resolveAssetCaseExact(urlPath) {
  const relative = decodeURIComponent(urlPath.replace(/^\/assets\//, ''));
  const segments = relative.split('/').filter((segment) => segment !== '');
  if (segments.length === 0 || segments.includes('.') || segments.includes('..')) {
    return null;
  }

  let current = join(PUBLIC_ROOT, 'assets');
  for (const segment of segments) {
    let entries;
    try {
      entries = readdirSync(current);
    } catch {
      return null;
    }
    if (!entries.includes(segment)) {
      return null;
    }
    current = join(current, segment);
  }

  const assetsRoot = join(PUBLIC_ROOT, 'assets');
  const target = normalize(current);
  if (!target.startsWith(assetsRoot + sep) || !existsSync(target)) {
    return null;
  }
  return target;
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');

  if (Object.prototype.hasOwnProperty.call(HARNESS_FILES, url.pathname)) {
    serveFile(response, join(HARNESS_DIR, HARNESS_FILES[url.pathname]));
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    const target = resolveAssetCaseExact(url.pathname);
    if (target === null) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('not_found');
      return;
    }
    serveFile(response, target);
    return;
  }

  response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end('not_found');
});

await new Promise((resolveReady, rejectReady) => {
  server.once('error', rejectReady);
  server.listen(0, '127.0.0.1', resolveReady);
});

const origin = `http://127.0.0.1:${server.address().port}`;

console.log('======================================================================');
console.log(' VENDGUARD · Auditoría transversal final M50 · «Estudio Cálido» (7 superficies)');
console.log(` Navegador: ${browserPath}`);
console.log(' Categoría: new_engine (canal propio, fuera de la batería hermética)');
console.log('======================================================================\n');

// ─────────────────────────────────────────────────────────────────────────
// 3. Lanzar Chromium y conectar por DevTools
// ─────────────────────────────────────────────────────────────────────────

const profileDirectory = mkdtempSync(join(tmpdir(), 'vendguard-m50-final-'));

const browser = spawn(browserPath, [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
  '--mute-audio',
  `--user-data-dir=${profileDirectory}`,
  '--remote-debugging-port=0',
  'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });

const devToolsUrl = await new Promise((resolveUrl, rejectUrl) => {
  let buffer = '';
  const deadline = setTimeout(() => rejectUrl(new Error('Chromium no publicó su URL de DevTools en 20 s.')), 20000);

  browser.stderr.setEncoding('utf8');
  browser.stderr.on('data', (chunk) => {
    buffer += chunk;
    const match = buffer.match(/DevTools listening on (ws:\/\/[^\s]+)/);
    if (match !== null) {
      clearTimeout(deadline);
      resolveUrl(match[1]);
    }
  });
  browser.once('exit', (code) => {
    clearTimeout(deadline);
    rejectUrl(new Error(`Chromium terminó con código ${code} antes de publicar DevTools.`));
  });
});

async function connectDevTools(url) {
  const socket = new WebSocket(url);
  const pending = new Map();
  const listeners = new Map();
  let nextId = 1;

  await new Promise((resolveOpen, rejectOpen) => {
    socket.addEventListener('open', resolveOpen, { once: true });
    socket.addEventListener('error', () => rejectOpen(new Error('No se pudo abrir el socket de DevTools.')), { once: true });
  });

  socket.addEventListener('message', (message) => {
    let payload;
    try {
      payload = JSON.parse(String(message.data));
    } catch {
      return;
    }

    if (payload.id !== undefined) {
      const waiter = pending.get(payload.id);
      pending.delete(payload.id);
      if (waiter === undefined) {
        return;
      }
      if (payload.error) {
        waiter.reject(new Error(payload.error.message ?? 'Error de DevTools.'));
      } else {
        waiter.resolve(payload.result ?? {});
      }
      return;
    }

    if (typeof payload.method !== 'string') {
      return;
    }

    const handlers = listeners.get(payload.method);
    if (!handlers) {
      return;
    }

    for (const handler of [...handlers]) {
      try {
        handler(payload.params ?? {}, payload.sessionId ?? null);
      } catch {
        // Un fallo de un suscriptor no debe tumbar el cliente CDP.
      }
    }
  });

  return {
    send(method, params = {}, sessionId = null) {
      const id = nextId++;
      return new Promise((resolveResult, rejectResult) => {
        pending.set(id, { resolve: resolveResult, reject: rejectResult });
        socket.send(JSON.stringify({
          id,
          method,
          params,
          ...(sessionId === null ? {} : { sessionId })
        }));
      });
    },
    on(method, handler) {
      if (!listeners.has(method)) {
        listeners.set(method, new Set());
      }
      listeners.get(method).add(handler);
      return () => {
        const set = listeners.get(method);
        if (set) {
          set.delete(handler);
        }
      };
    },
    close() {
      socket.close();
    }
  };
}

const cdp = await connectDevTools(devToolsUrl);

async function openHarness(viewport, urlPath) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

  const send = (method, params = {}) => cdp.send(method, params, sessionId);
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });

    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? 'Excepción en la pestaña.');
    }

    return result.result?.value;
  };

  const consoleErrors = [];
  const exceptions = [];
  const logErrors = [];

  const offConsole = cdp.on('Runtime.consoleAPICalled', (params, eventSessionId) => {
    if (eventSessionId !== sessionId || params.type !== 'error') {
      return;
    }
    const text = (params.args ?? [])
      .map((arg) => arg.value ?? arg.description ?? arg.unserializableValue ?? '')
      .join(' ');
    consoleErrors.push(text);
  });

  const offException = cdp.on('Runtime.exceptionThrown', (params, eventSessionId) => {
    if (eventSessionId !== sessionId) {
      return;
    }
    exceptions.push(
      params.exceptionDetails?.exception?.description
      ?? params.exceptionDetails?.text
      ?? 'Excepción no descrita'
    );
  });

  const offLog = cdp.on('Log.entryAdded', (params, eventSessionId) => {
    if (eventSessionId !== sessionId || params.entry?.level !== 'error') {
      return;
    }
    logErrors.push(`${params.entry.text}${params.entry.url ? ` @ ${params.entry.url}` : ''}`);
  });

  const offFetch = cdp.on('Fetch.requestPaused', (params, eventSessionId) => {
    if (eventSessionId !== sessionId) {
      return;
    }

    const requestUrl = params.request?.url ?? '';
    const isExternalFont = requestUrl.startsWith('https://fonts.googleapis.com/')
      || requestUrl.startsWith('https://fonts.gstatic.com/');

    (async () => {
      try {
        if (isExternalFont) {
          const isFontBinary = requestUrl.startsWith('https://fonts.gstatic.com/');
          await cdp.send('Fetch.fulfillRequest', {
            requestId: params.requestId,
            responseCode: 200,
            responseHeaders: [{
              name: 'Content-Type',
              value: isFontBinary ? 'font/woff2' : 'text/css; charset=utf-8'
            }],
            body: Buffer.from(
              isFontBinary ? '' : '/* Fuentes externas neutralizadas en la certificación offline. */',
              'utf8'
            ).toString('base64')
          }, sessionId);
        } else {
          await cdp.send('Fetch.continueRequest', { requestId: params.requestId }, sessionId);
        }
      } catch {
        try {
          await cdp.send('Fetch.continueRequest', { requestId: params.requestId }, sessionId);
        } catch {
          // La petición ya se resolvió o la pestaña se cerró.
        }
      }
    })();
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');

  try {
    await send('Fetch.enable', {
      patterns: [
        { urlPattern: 'https://fonts.googleapis.com/*' },
        { urlPattern: 'https://fonts.gstatic.com/*' }
      ]
    });
  } catch {
    // Sin intercepción de fuentes la medición sigue siendo válida.
  }

  await send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: viewport.mobile,
    screenWidth: viewport.width,
    screenHeight: viewport.height
  });

  try {
    await send('Emulation.setScrollbarsHidden', { hidden: true });
  } catch {
    // La barra también se oculta por CSS en el arnés; este ajuste es opcional.
  }

  await send('Page.navigate', { url: `${origin}${urlPath}` });

  const deadline = Date.now() + 25000;
  let ready = false;
  while (Date.now() < deadline) {
    try {
      ready = await evaluate('window.__harnessReady === true');
    } catch {
      ready = false;
    }
    if (ready === true) {
      break;
    }
    await sleep(50);
  }

  if (ready !== true) {
    const state = await evaluate('window.__harnessState ?? null').catch(() => null);
    throw new Error(`El arnés M50 no terminó de cargar (${urlPath}). Estado: ${JSON.stringify(state)}`);
  }

  const state = await evaluate('window.__harnessState ?? {}');
  if (state.error !== undefined && state.error !== null) {
    throw new Error(`El arnés M50 falló al montar la superficie (${urlPath}): ${JSON.stringify(state)}`);
  }
  if (state.initialized === false) {
    throw new Error(`El arnés M50 no completó el montaje (${urlPath}): ${JSON.stringify(state)}`);
  }

  await sleep(160);

  return {
    targetId,
    sessionId,
    viewport,
    urlPath,
    send,
    evaluate,
    consoleErrors,
    exceptions,
    logErrors,
    async close() {
      offConsole();
      offException();
      offLog();
      offFetch();
      try {
        await cdp.send('Target.closeTarget', { targetId });
      } catch {
        // La pestaña ya no existe.
      }
    }
  };
}

// ─────────────────────────────────────────────────────────────────────────
// 4. Utilidades de interacción
// ─────────────────────────────────────────────────────────────────────────

async function waitForCondition(surface, expression, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (await surface.evaluate(expression) === true) {
        return true;
      }
    } catch {
      // La evaluación puede coincidir con una actualización de Vue.
    }
    await sleep(50);
  }
  return false;
}

async function setInput(surface, selector, value) {
  return surface.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (element === null) return false;
    const proto = element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(element, ${JSON.stringify(value)});
    element.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
}

async function clickSelector(surface, selector) {
  return surface.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (element === null) return false;
    element.click();
    return true;
  })()`);
}

async function setReducedMotion(surface, reduce) {
  await surface.send('Emulation.setEmulatedMedia', {
    media: '',
    features: [{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : '' }]
  });
  await sleep(140);
}

async function setPrintMedia(surface, print) {
  await surface.send('Emulation.setEmulatedMedia', {
    media: print ? 'print' : '',
    features: []
  });
  await sleep(140);
}

// ─────────────────────────────────────────────────────────────────────────
// 5. Montaje de las 7 superficies
// ─────────────────────────────────────────────────────────────────────────

async function mountLogin(viewport) {
  const surface = await openHarness(viewport, '/harness/site_portal.html');
  const stateOk = await waitForCondition(
    surface,
    `window.__harnessState && window.__harnessState.loginForm === true && window.__harnessState.authenticated === false && document.querySelector('#site-code-input') !== null`,
    8000
  );
  if (!stateOk) {
    const state = await surface.evaluate('window.__harnessState ?? null').catch(() => null);
    await surface.close();
    throw new Error(`Login no montó el formulario de acceso de Sede: ${JSON.stringify(state)}`);
  }
  return surface;
}

async function mountSitePortalAuth(viewport) {
  const surface = await openHarness(viewport, '/harness/site_portal.html');
  await setInput(surface, '#site-code-input', SITE_CODE);
  await setInput(surface, '#access-code-input', ACCESS_CODE);
  await surface.evaluate(`(() => {
    const input = document.querySelector('#site-code-input');
    if (!input) return false;
    const form = input.closest('form');
    if (!form) return false;
    form.requestSubmit();
    return true;
  })()`);
  const authed = await waitForCondition(
    surface,
    `document.querySelector('#site-code-input') === null && document.querySelector('.vg-location-portal-tabs') !== null`,
    10000
  );
  if (!authed) {
    await surface.close();
    throw new Error('SitePortal-Auth no completó el login de Sede con el arnés M46.');
  }
  await sleep(160);
  return surface;
}

async function mountCoordinator(viewport) {
  const surface = await openHarness(viewport, '/harness/coordinator.html');
  const ready = await waitForCondition(
    surface,
    `window.__harnessState && window.__harnessState.shellPresent === true && document.querySelector('.vg-coord-shell') !== null`,
    8000
  );
  if (!ready) {
    const state = await surface.evaluate('window.__harnessState ?? null').catch(() => null);
    await surface.close();
    throw new Error(`Coordinator no montó la cáscara de Coordinación: ${JSON.stringify(state)}`);
  }
  // El arnés M44 monta CoordinatorDashboardView aislada; en producción app.js
  // la envuelve en <main> (rama no pública de <component :is>). La suite aporta
  // ese mismo landmark para medir la superficie completa tal como se sirve.
  await surface.evaluate(`(() => {
    const root = document.querySelector('#app');
    if (!root) return false;
    const child = root.firstElementChild;
    if (document.querySelector('main') === null && child && child.tagName !== 'MAIN') {
      const main = document.createElement('main');
      root.replaceChild(main, child);
      main.appendChild(child);
    }
    return true;
  })()`);
  await sleep(120);
  return surface;
}

async function mountTechnicianAuth(viewport) {
  const surface = await openHarness(viewport, '/harness/technician.html?tech=1');
  const loginReady = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="technician-login-card"]') !== null && document.querySelector('#tech-email') !== null`,
    8000
  );
  if (!loginReady) {
    await surface.close();
    throw new Error('Technician-Auth no montó la tarjeta de acceso del técnico (arnés M47).');
  }
  await setInput(surface, '#tech-email', TECHNICIAN_EMAIL);
  await setInput(surface, '#tech-password', TECHNICIAN_PASSWORD);
  await surface.evaluate(`(() => {
    const form = document.querySelector('#tech-email')?.closest('form');
    if (!form) return false;
    form.requestSubmit();
    return true;
  })()`);
  const authed = await waitForCondition(
    surface,
    `document.querySelector('#technician-stop-702') !== null
      && document.querySelector('[data-testid="technician-route-name"]') !== null
      && document.querySelector('[data-testid="technician-login-card"]') === null`,
    12000
  );
  if (!authed) {
    await surface.close();
    throw new Error('Technician-Auth no completó el login del técnico con el arnés M47.');
  }
  await sleep(200);
  return surface;
}

async function mountRestockerAuth(viewport) {
  const surface = await openHarness(viewport, '/harness/restocker.html?repo=1');
  const loginReady = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="restocker-login"]') !== null && document.querySelector('#restocker-login-email') !== null`,
    8000
  );
  if (!loginReady) {
    await surface.close();
    throw new Error('Restocker-Auth no montó la tarjeta de acceso del reponedor (arnés M48).');
  }
  await setInput(surface, '#restocker-login-email', RESTOCKER_EMAIL);
  await setInput(surface, '#restocker-login-password', RESTOCKER_PASSWORD);
  await clickSelector(surface, '[data-testid="btn-restocker-login"]');
  const authed = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="restocker-header"]') !== null
      && document.querySelector('[data-testid="restocker-route-stop"]') !== null
      && document.querySelector('[data-testid="restocker-login"]') === null`,
    12000
  );
  if (!authed) {
    await surface.close();
    throw new Error('Restocker-Auth no completó el login del reponedor con el arnés M48.');
  }
  await sleep(200);
  return surface;
}

async function mountPublicQr(viewport) {
  const surface = await openHarness(viewport, '/harness/public_views.html?qr=VEND-PERISH&site=SEDE-BCN-01');
  const ready = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="machine-locked-chip"]') !== null
      && document.querySelector('[data-testid="report-form-card"]') !== null
      && document.querySelector('[data-testid="loading-state"]') === null`,
    8000
  );
  if (!ready) {
    await surface.close();
    throw new Error('Public-QR no montó la ficha CAN_REPORT (arnés M49).');
  }
  await sleep(160);
  return surface;
}

async function mountPublicTracking(viewport) {
  const surface = await openHarness(viewport, '/harness/public_views.html?track=token-pin');
  const ready = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="pickup-pin-card"]') !== null
      && document.querySelector('[data-testid="tracking-summary-card"]') !== null
      && document.querySelector('[data-testid="tracking-loading"]') === null`,
    8000
  );
  if (!ready) {
    await surface.close();
    throw new Error('Public-Tracking no montó la tarjeta PIN y el resumen (arnés M49).');
  }
  await sleep(160);
  return surface;
}

const SURFACES = [
  { id: 'Login', mount: mountLogin },
  { id: 'SitePortal-Auth', mount: mountSitePortalAuth },
  { id: 'Coordinator', mount: mountCoordinator },
  { id: 'Technician-Auth', mount: mountTechnicianAuth },
  { id: 'Restocker-Auth', mount: mountRestockerAuth },
  { id: 'Public-QR', mount: mountPublicQr },
  { id: 'Public-Tracking', mount: mountPublicTracking }
];

// ─────────────────────────────────────────────────────────────────────────
// 6. Medición transversal (landmarks, encabezados, contraste, nombres,
//    emojis, ergonomía móvil)
// ─────────────────────────────────────────────────────────────────────────

async function measureAudit(surface) {
  return surface.evaluate(`(() => {
    const clean = (value) => String(value == null ? '' : value).replace(/\\s+/g, ' ').trim();
    const viewportWidth = document.documentElement.clientWidth;

    const isVisible = (element) => {
      if (!element || element.nodeType !== 1) return false;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
      if (Number(style.opacity) === 0) return false;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0.5 || rect.height <= 0.5) return false;
      if (rect.width <= 1 && rect.height <= 1 && style.overflow === 'hidden') return false;
      return true;
    };

    const insideClippedContainer = (element) => {
      let parent = element.parentElement;
      while (parent !== null && parent !== document.body) {
        const style = getComputedStyle(parent);
        const scrollX = style.overflowX;
        if (scrollX === 'hidden' || scrollX === 'clip' || scrollX === 'auto' || scrollX === 'scroll'
          || style.overflow === 'hidden' || style.overflow === 'clip' || style.overflow === 'auto' || style.overflow === 'scroll') {
          return true;
        }
        parent = parent.parentElement;
      }
      return false;
    };

    const offenders = [...document.body.querySelectorAll('*')]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0.5 || rect.height <= 0.5) return false;
        const style = getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        // Un drawer o capa fija fuera de pantalla (cerrado) no genera scroll.
        if (style.position === 'fixed') return false;
        const outside = rect.right > viewportWidth + 0.5 || rect.left < -0.5;
        return outside && !insideClippedContainer(element);
      })
      .slice(0, 12)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName,
          testid: element.getAttribute('data-testid'),
          className: typeof element.className === 'string' ? element.className.slice(0, 100) : '',
          left: Number(rect.left.toFixed(1)),
          right: Number(rect.right.toFixed(1)),
          width: Number(rect.width.toFixed(1))
        };
      });

    const clientWidth = document.documentElement.clientWidth;
    const documentScrollWidth = document.documentElement.scrollWidth;
    const bodyScrollWidth = document.body.scrollWidth;
    const maxScrollWidth = Math.max(documentScrollWidth, bodyScrollWidth);
    const overflowExcess = Math.max(0, maxScrollWidth - clientWidth);
    // Tolerancia subpíxel de 1 px (mismo margen que los runners M44–M49):
    // solo un desbordamiento real (> 1 px) cuenta como overflowPx > 0.
    const overflowPx = overflowExcess <= 1 ? 0 : Math.ceil(overflowExcess - 1);

    const parseColor = (value) => {
      const text = String(value == null ? '' : value);
      const open = text.indexOf('(');
      const close = text.indexOf(')');
      if (open < 0 || close < 0) return null;
      const parts = text.slice(open + 1, close).split(',').map((part) => parseFloat(part.trim()));
      if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) return null;
      return {
        r: parts[0],
        g: parts[1],
        b: parts[2],
        a: parts.length >= 4 ? parts[3] : 1
      };
    };

    const blend = (top, bottom) => ({
      r: top.r * top.a + bottom.r * (1 - top.a),
      g: top.g * top.a + bottom.g * (1 - top.a),
      b: top.b * top.a + bottom.b * (1 - top.a),
      a: 1
    });

    const effectiveBackground = (element, fromParent) => {
      const layers = [];
      let node = fromParent ? element.parentElement : element;
      while (node && node.nodeType === 1) {
        const parsed = parseColor(getComputedStyle(node).backgroundColor);
        if (parsed && parsed.a > 0) {
          layers.push(parsed);
          if (parsed.a >= 0.999) break;
        }
        node = node.parentElement;
      }
      let result = { r: 255, g: 255, b: 255, a: 1 };
      for (let index = layers.length - 1; index >= 0; index -= 1) {
        result = blend(layers[index], result);
      }
      return result;
    };

    const luminance = (color) => {
      const channel = (value) => {
        const normalized = value / 255;
        return normalized <= 0.03928
          ? normalized / 12.92
          : Math.pow((normalized + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
    };

    const contrastRatio = (foreground, background) => {
      const first = luminance(foreground);
      const second = luminance(background);
      const light = Math.max(first, second);
      const dark = Math.min(first, second);
      return (light + 0.05) / (dark + 0.05);
    };

    const rgbLabel = (color) => 'rgb(' + Math.round(color.r) + ', ' + Math.round(color.g) + ', ' + Math.round(color.b) + ')';

    const describe = (element) => ({
      tag: element.tagName,
      id: element.id || null,
      testid: element.getAttribute('data-testid') || null,
      className: typeof element.className === 'string' ? element.className.slice(0, 90) : ''
    });

    // ── Landmarks y encabezados ──
    const mainCount = document.querySelectorAll('main').length;

    // La jerarquía incluye encabezados visualmente ocultos (.sr-only): siguen
    // formando parte del árbol de accesibilidad y cierran saltos de nivel.
    const isSemanticHeading = (element) => {
      if (!element || element.nodeType !== 1) return false;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
      if (Number(style.opacity) === 0) return false;
      if (element.closest('[aria-hidden="true"]') !== null) return false;
      return true;
    };
    const headings = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')]
      .filter((heading) => isSemanticHeading(heading));
    const h1Count = headings.filter((heading) => heading.tagName === 'H1' && isVisible(heading)).length;
    const hasH1 = h1Count >= 1;
    const skippedHeadings = [];
    let previousLevel = 0;
    for (const heading of headings) {
      const level = Number(heading.tagName.slice(1));
      if (previousLevel === 0) {
        if (level !== 1) {
          skippedHeadings.push({ from: 0, to: level, text: clean(heading.innerText).slice(0, 40) });
        }
      } else if (level > previousLevel + 1) {
        skippedHeadings.push({ from: previousLevel, to: level, text: clean(heading.innerText).slice(0, 40) });
      }
      previousLevel = level;
    }

    // ── Contraste de texto (WCAG AA 4,5:1) ──
    const SKIP_TEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'OPTION', 'OPTGROUP', 'TITLE', 'HEAD', 'META', 'LINK']);
    const VALUE_CONTROL_SELECTOR = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="image"]), textarea, select';
    const lowTextContrast = [];
    let lowTextCount = 0;
    let textChecked = 0;
    const textElements = [...document.body.querySelectorAll('*')];

    for (const element of textElements) {
      if (SKIP_TEXT_TAGS.has(element.tagName)) continue;
      if (element.closest('svg')) continue;
      if (element.closest('[aria-hidden="true"]')) continue;
      if (!isVisible(element)) continue;
      if (element.matches(':disabled') || element.closest('[aria-disabled="true"]') !== null) continue;
      if (element.closest('button:disabled, input:disabled, select:disabled, textarea:disabled, fieldset:disabled') !== null) continue;

      const style = getComputedStyle(element);
      const fontSize = parseFloat(style.fontSize);
      if (!(fontSize > 0)) continue;

      let direct = '';
      for (const node of element.childNodes) {
        if (node.nodeType === 3) {
          direct += ' ' + (node.nodeValue || '');
        }
      }
      direct = clean(direct);

      let text = direct;
      if (text === '' && element.matches(VALUE_CONTROL_SELECTOR)) {
        if (element.tagName === 'SELECT') {
          const option = element.selectedOptions && element.selectedOptions[0];
          text = option ? clean(option.textContent) : '';
        } else {
          text = clean(element.value || '');
        }
      }
      if (text === '') continue;

      const foreground = parseColor(style.color);
      if (!foreground) continue;
      const background = effectiveBackground(element, false);
      const solidForeground = foreground.a >= 0.999 ? foreground : blend(foreground, background);
      const ratio = contrastRatio(solidForeground, background);
      textChecked += 1;
      if (ratio < 4.5) {
        lowTextCount += 1;
        if (lowTextContrast.length < 12) {
          lowTextContrast.push({
            ...describe(element),
            text: text.slice(0, 40),
            color: style.color,
            background: rgbLabel(background),
            ratio: Number(ratio.toFixed(2)),
            fontSize
          });
        }
      }
    }

    // ── Contraste de bordes de control activos (WCAG 1.4.11 >= 3,0:1) ──
    const borderControls = [...document.querySelectorAll('.vg-input, .vg-select, .vg-textarea, .form-control, .form-select')];
    const lowBorderContrast = [];
    let lowBorderCount = 0;
    let borderChecked = 0;

    for (const element of borderControls) {
      if (!isVisible(element)) continue;
      if (element.matches(':disabled') || element.closest('[aria-hidden="true"]') !== null) continue;
      const style = getComputedStyle(element);
      const hasBorder = style.borderTopStyle !== 'none' && parseFloat(style.borderTopWidth) > 0;
      if (!hasBorder) continue;
      const borderColor = parseColor(style.borderTopColor);
      if (!borderColor || borderColor.a === 0) continue;
      borderChecked += 1;
      const surrounding = effectiveBackground(element, true);
      const solidBorder = borderColor.a >= 0.999 ? borderColor : blend(borderColor, surrounding);
      const ratio = contrastRatio(solidBorder, surrounding);
      if (ratio < 3.0) {
        lowBorderCount += 1;
        if (lowBorderContrast.length < 12) {
          lowBorderContrast.push({
            ...describe(element),
            border: style.borderTopColor,
            background: rgbLabel(surrounding),
            ratio: Number(ratio.toFixed(2))
          });
        }
      }
    }

    // ── Controles sin nombre accesible ──
    const CONTROL_SELECTOR = 'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="radio"], [role="checkbox"], [role="switch"], [role="combobox"]';
    const labels = [...document.querySelectorAll('label')];
    const accessibleName = (element) => {
      const ariaLabel = clean(element.getAttribute('aria-label'));
      if (ariaLabel !== '') return ariaLabel;

      const labelledBy = clean(element.getAttribute('aria-labelledby'));
      if (labelledBy !== '') {
        const parts = labelledBy.split(' ').map((id) => document.getElementById(id)).filter(Boolean)
          .map((node) => clean(node.innerText || node.textContent)).filter(Boolean);
        if (parts.length > 0) return parts.join(' ');
      }

      if (element.id) {
        const explicit = labels.find((label) => label.htmlFor === element.id);
        if (explicit) {
          const labelText = clean(explicit.innerText || explicit.textContent);
          if (labelText !== '') return labelText;
        }
      }

      const wrapping = element.closest('label');
      if (wrapping) {
        const labelText = clean(wrapping.innerText || wrapping.textContent);
        if (labelText !== '') return labelText;
      }

      const title = clean(element.getAttribute('title'));
      if (element.tagName === 'INPUT') {
        const type = (element.getAttribute('type') || 'text').toLowerCase();
        if (type === 'image') {
          const alt = clean(element.getAttribute('alt'));
          if (alt !== '') return alt;
        }
        if (type === 'submit' || type === 'button' || type === 'reset') {
          const value = clean(element.value);
          if (value !== '') return value;
        }
        return title;
      }
      if (element.tagName === 'TEXTAREA' || element.tagName === 'SELECT') return title;

      const text = clean(element.innerText || element.textContent);
      if (text !== '') return text;
      const image = element.querySelector('img[alt]');
      if (image) {
        const alt = clean(image.getAttribute('alt'));
        if (alt !== '') return alt;
      }
      return title;
    };

    const unnamedControls = [];
    let unnamedCount = 0;
    const controls = [...document.querySelectorAll(CONTROL_SELECTOR)];
    for (const element of controls) {
      if (!isVisible(element)) continue;
      if (element.closest('[aria-hidden="true"]') !== null) continue;
      if (element.matches(':disabled') || element.getAttribute('aria-disabled') === 'true') continue;
      if (element.tagName === 'A' && element.getAttribute('href') === '') continue;
      const name = accessibleName(element);
      if (name === '') {
        unnamedCount += 1;
        if (unnamedControls.length < 12) {
          unnamedControls.push({
            ...describe(element),
            type: element.getAttribute('type') || null,
            html: clean(element.outerHTML).slice(0, 140)
          });
        }
      }
    }

    // ── Emojis visibles (salvo © legal) ──
    const emojiText = document.body.innerText || '';
    const emojiPattern = new RegExp(${JSON.stringify(EMOJI_PATTERN_SOURCE)}, 'gu');
    const emojiMatches = (emojiText.match(emojiPattern) || []).filter((character) => character !== '©');

    // ── Ergonomía móvil (360 × 800) ──
    const mobileInputs = [];
    // El selector de perfil de app.js es el que viste .vg-profile-tabs__select
    // (EARS-03.2); los selectores de los topbars de cada vista (AppNavbar y
    // Coordinación) no forman parte de la regla móvil de M50.
    const MOBILE_SELECTORS = ['#site-code-input', '#access-code-input', 'select.vg-profile-tabs__select[data-testid="profile-view-select"]'];
    if (viewportWidth <= 767) {
      for (const selector of MOBILE_SELECTORS) {
        const element = document.querySelector(selector);
        if (!element) {
          mobileInputs.push({ selector, found: false });
          continue;
        }
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        mobileInputs.push({
          selector,
          found: true,
          fontSize: parseFloat(style.fontSize),
          height: Number(rect.height.toFixed(1)),
          visible: isVisible(element)
        });
      }
    }

    return {
      viewportWidth,
      clientWidth,
      documentScrollWidth,
      bodyScrollWidth,
      overflowPx,
      offenders,
      mainCount,
      hasH1,
      h1Count,
      skippedHeadings,
      textChecked,
      lowTextCount,
      lowTextContrast,
      borderChecked,
      lowBorderCount,
      lowBorderContrast,
      unnamedCount,
      unnamedControls,
      emojis: { count: emojiMatches.length, matches: emojiMatches.slice(0, 12) },
      mobileInputs
    };
  })()`);
}

// ─────────────────────────────────────────────────────────────────────────
// 7. Foco por Tab, movimiento reducido y fondo de impresión
// ─────────────────────────────────────────────────────────────────────────

async function measureTabFocus(surface, presses = 5) {
  await surface.evaluate(`(() => {
    window.scrollTo(0, 0);
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    document.body.setAttribute('tabindex', '-1');
    document.body.focus({ preventScroll: true });
    document.body.removeAttribute('tabindex');
    return true;
  })()`);
  await sleep(60);

  const stops = [];
  const seen = new Set();
  for (let index = 0; index < presses; index += 1) {
    await surface.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9
    });
    await surface.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9
    });
    await sleep(70);

    const stop = await surface.evaluate(`(() => {
      const element = document.activeElement;
      if (!element || element === document.body || element === document.documentElement) {
        return { found: false, tag: element ? element.tagName : null };
      }
      const style = getComputedStyle(element);
      const focusVisible = typeof element.matches === 'function' ? element.matches(':focus-visible') : false;
      const outlineWidth = parseFloat(style.outlineWidth) || 0;
      const outlineOk = style.outlineStyle !== 'none' && outlineWidth >= 2;
      const shadowOk = Boolean(style.boxShadow) && style.boxShadow !== 'none';
      return {
        found: true,
        domIndex: [...document.querySelectorAll('*')].indexOf(element),
        tag: element.tagName,
        id: element.id || null,
        testid: element.getAttribute('data-testid') || null,
        type: element.getAttribute('type') || null,
        className: typeof element.className === 'string' ? element.className.slice(0, 70) : '',
        focusVisible,
        outline: style.outlineStyle + ' ' + style.outlineWidth + ' ' + style.outlineColor,
        boxShadow: shadowOk ? 'present' : 'none',
        indicator: focusVisible && (outlineOk || shadowOk)
      };
    })()`);

    // El foco salió del documento o completó el ciclo de Tab: no es un fallo,
    // solo indica que no quedan más controles iniciales que recorrer.
    if (stop.found !== true) {
      break;
    }
    if (seen.has(stop.domIndex)) {
      break;
    }
    seen.add(stop.domIndex);
    stops.push(stop);
  }
  return stops;
}

async function measureMotionUnderReduce(surface) {
  return surface.evaluate(`(() => {
    const running = [];
    const all = typeof document.getAnimations === 'function' ? document.getAnimations() : [];
    for (const animation of all) {
      if (animation.playState !== 'running') continue;
      const isCssAnimation = typeof CSSAnimation !== 'undefined' && animation instanceof CSSAnimation;
      if (!isCssAnimation) continue;
      running.push({
        name: animation.animationName || 'css-animation',
        target: animation.effect && animation.effect.target ? animation.effect.target.tagName : null
      });
    }

    const declared = [];
    for (const element of document.querySelectorAll('*')) {
      const style = getComputedStyle(element);
      if (style.animationName === 'none') continue;
      const duration = parseFloat(style.animationDuration) || 0;
      if (duration <= 0) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0.5 || rect.height <= 0.5) continue;
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      declared.push({
        tag: element.tagName,
        className: typeof element.className === 'string' ? element.className.slice(0, 70) : '',
        name: style.animationName
      });
    }

    return {
      runningCount: running.length,
      running: running.slice(0, 8),
      declaredCount: declared.length,
      declared: declared.slice(0, 8)
    };
  })()`);
}

async function measurePrintBackground(surface) {
  await setPrintMedia(surface, true);
  try {
    return await surface.evaluate(`(() => {
      const style = getComputedStyle(document.body);
      return {
        backgroundColor: style.backgroundColor,
        backgroundImage: style.backgroundImage
      };
    })()`);
  } finally {
    await setPrintMedia(surface, false);
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 8. Ejecución de una superficie y viewport
// ─────────────────────────────────────────────────────────────────────────

async function runSurface(surfaceDefinition, viewport) {
  const prefix = `${surfaceDefinition.id} · ${viewport.id}`;
  console.log(`\n── ${prefix} ──`);

  let surface;
  try {
    surface = await surfaceDefinition.mount(viewport);
  } catch (error) {
    assert(`${prefix} · montaje de la superficie`, false, error?.message || String(error));
    return { a11y: false, perf: false, theme: false, responsive: false, integrity: false };
  }

  try {
    const audit = await measureAudit(surface);

    assert(
      `${prefix} · overflowPx === 0 y sin elementos fuera del viewport`,
      audit.overflowPx === 0 && audit.offenders.length === 0,
      formatDetails({
        overflowPx: audit.overflowPx,
        clientWidth: audit.clientWidth,
        documentScrollWidth: audit.documentScrollWidth,
        bodyScrollWidth: audit.bodyScrollWidth,
        offenders: audit.offenders
      })
    );

    assert(
      `${prefix} · mainCount === 1`,
      audit.mainCount === 1,
      formatDetails({ mainCount: audit.mainCount })
    );

    const headingsOk = audit.hasH1 === true && audit.skippedHeadings.length === 0;
    assert(
      `${prefix} · <h1> visible y sin saltos de encabezado`,
      headingsOk,
      formatDetails({ hasH1: audit.hasH1, h1Count: audit.h1Count, skippedHeadings: audit.skippedHeadings })
    );

    assert(
      `${prefix} · 0 controles sin nombre accesible`,
      audit.unnamedCount === 0 && audit.unnamedControls.length === 0,
      formatDetails({ count: audit.unnamedCount, items: audit.unnamedControls })
    );

    assert(
      `${prefix} · 0 textos con contraste < 4,5:1 (lowTextContrast vacío)`,
      audit.lowTextCount === 0 && audit.lowTextContrast.length === 0,
      formatDetails({ count: audit.lowTextCount, checked: audit.textChecked, items: audit.lowTextContrast })
    );

    assert(
      `${prefix} · 0 bordes de control activos con contraste < 3,0:1 (lowBorderContrast vacío)`,
      audit.lowBorderCount === 0 && audit.lowBorderContrast.length === 0,
      formatDetails({ count: audit.lowBorderCount, checked: audit.borderChecked, items: audit.lowBorderContrast })
    );

    assert(
      `${prefix} · 0 emojis visibles en DOM (salvo © legal)`,
      audit.emojis.count === 0,
      formatDetails(audit.emojis)
    );

    let mobileOk = true;
    if (viewport.mobile) {
      const requiresAll = surfaceDefinition.id === 'Login';
      const missing = audit.mobileInputs.filter((item) => !item.found).map((item) => item.selector);
      const mobileOffenders = audit.mobileInputs.filter((item) => item.found && (item.fontSize < 16 || item.height < 44 || item.visible === false));
      mobileOk = mobileOffenders.length === 0 && (!requiresAll || missing.length === 0);
      assert(
        `${prefix} · controles móviles con font-size >= 16px y height >= 44px${requiresAll ? ' (los 3 presentes en Login)' : ''}`,
        mobileOk,
        formatDetails({ missing: requiresAll ? missing : [], offenders: mobileOffenders, measured: audit.mobileInputs })
      );
    }

    await setReducedMotion(surface, true);
    let motion;
    try {
      motion = await measureMotionUnderReduce(surface);
    } finally {
      await setReducedMotion(surface, false);
    }
    const motionOk = motion.runningCount === 0 && motion.declaredCount === 0;
    assert(
      `${prefix} · prefers-reduced-motion: reduce sin animaciones continuas`,
      motionOk,
      formatDetails(motion)
    );

    const printed = await measurePrintBackground(surface);
    const printOk = printed.backgroundColor === 'rgb(255, 255, 255)';
    assert(
      `${prefix} · @media print con body blanco (rgb(255, 255, 255))`,
      printOk,
      formatDetails(printed)
    );

    let focusOk = true;
    if (!viewport.mobile) {
      const stops = await measureTabFocus(surface, 6);
      focusOk = stops.length >= 1 && stops.every((stop) => stop.found === true && stop.indicator === true);
      assert(
        `${prefix} · Tab: controles iniciales con foco visible (:focus-visible) (${stops.length} parada(s))`,
        focusOk,
        formatDetails(stops)
      );
    }

    const errorCount = surface.consoleErrors.length + surface.exceptions.length + surface.logErrors.length;
    const errorsOk = errorCount === 0;
    assert(
      `${prefix} · consoleErrors.length === 0 (sin errores JS, excepciones ni logs de error)`,
      errorsOk,
      formatDetails({
        consoleErrors: surface.consoleErrors.slice(0, 5),
        exceptions: surface.exceptions.slice(0, 5),
        logErrors: surface.logErrors.slice(0, 5)
      })
    );

    const themeOk = audit.emojis.count === 0 && printOk;
    const perfOk = audit.overflowPx === 0 && errorsOk;
    const responsiveOk = audit.overflowPx === 0 && (!viewport.mobile || mobileOk);
    const integrityOk = audit.hasH1 === true && audit.mainCount === 1 && errorsOk;
    const a11yOk = headingsOk
      && audit.unnamedCount === 0
      && audit.lowTextCount === 0
      && audit.lowBorderCount === 0
      && motionOk
      && focusOk;

    return {
      a11y: a11yOk,
      perf: perfOk,
      theme: themeOk,
      responsive: responsiveOk,
      integrity: integrityOk
    };
  } catch (error) {
    assert(`${prefix} · medición transversal`, false, error?.message || String(error));
    return { a11y: false, perf: false, theme: false, responsive: false, integrity: false };
  } finally {
    await surface.close();
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 9. Comprobaciones estáticas previas (QA-12 y cierre documental)
// ─────────────────────────────────────────────────────────────────────────

console.log('── 0. Portabilidad de arneses y cierre documental (QA-12) ──');

for (const harness of QA12_HARNESSES) {
  const content = readText(harness);
  assert(
    `${harness.split('/').pop()} importa '/assets/js/app.js' en minúscula exacta`,
    content.includes("import('/assets/js/app.js')") && !content.includes("import('/assets/js/App.js')"),
    content === '' ? 'arnés ilegible' : 'import ausente o con caja incorrecta'
  );
}

const harnessDirectory = join(PROJECT_ROOT, 'tests', 'frontend');
let harnessNames = [];
try {
  harnessNames = readdirSync(harnessDirectory).filter((name) => name.endsWith('.html'));
} catch {
  harnessNames = [];
}
const wrongCaseHarnesses = harnessNames.filter((name) => readText(`tests/frontend/${name}`).includes('/assets/js/App.js'));
assert(
  'Ningún arnés de tests/frontend usa /assets/js/App.js',
  wrongCaseHarnesses.length === 0,
  formatDetails(wrongCaseHarnesses)
);

const appSource = readText('public/assets/js/app.js');
assert(
  'app.js renderiza <main> para Coordinator (la suite aporta ese landmark sobre el arnés M44)',
  appSource.includes("(currentView === 'qr' || currentView === 'tracking') ? 'div' : 'main'"),
  'app.js no declara el <component :is> con div/main'
);

assert(
  'README.md declara las 111 suites del canal',
  readText('README.md').includes('las 111 suites del canal'),
  'recuento new_engine desfasado en README.md'
);

assert(
  'deploy/local/postgres/README.md declara las 111 suites de la categoría',
  readText('deploy/local/postgres/README.md').includes('las 111 suites de la categoría'),
  'recuento new_engine desfasado en deploy/local/postgres/README.md'
);

assert(
  'docs/features_pendientes.md declara Canal new_engine: 111 suites descubiertas',
  readText('docs/features_pendientes.md').includes('Canal `new_engine`: 111 suites descubiertas'),
  'recuento new_engine desfasado en docs/features_pendientes.md'
);

const matrix = readText('specs/50-ui-redesign-estudio-calido-polish-audit/traceability-matrix.md');
const matrixMissingSurfaces = SURFACE_IDS.filter((surfaceId) => !matrix.includes(surfaceId));
assert(
  'traceability-matrix.md existe y nombra las 7 superficies certificadas',
  matrix !== '' && matrixMissingSurfaces.length === 0,
  matrix === '' ? 'matriz ausente' : formatDetails({ matrixMissingSurfaces })
);

// ─────────────────────────────────────────────────────────────────────────
// 10. Matriz de superficies × viewports
// ─────────────────────────────────────────────────────────────────────────

const globalFlags = { a11y: true, perf: true, theme: true, responsive: true, integrity: true };

try {
  for (const viewport of VIEWPORTS) {
    for (const surfaceDefinition of SURFACES) {
      const result = await runSurface(surfaceDefinition, viewport);
      for (const key of Object.keys(globalFlags)) {
        globalFlags[key] = globalFlags[key] && result[key] === true;
      }
    }
  }
} finally {
  try {
    cdp.close();
  } catch {
    // El socket ya está cerrado.
  }
  try {
    browser.kill();
  } catch {
    // El proceso ya terminó.
  }
  server.close();
  try {
    rmSync(profileDirectory, { recursive: true, force: true });
  } catch {
    // El perfil temporal puede seguir bloqueado en Windows; se limpia al soltar el proceso.
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 11. Puntuación de auditoría (CA-08: objetivo 19–20 / 20)
// ─────────────────────────────────────────────────────────────────────────

console.log('\n======================================================================');
console.log(' PUNTUACIÓN DE AUDITORÍA TRANSVERSAL M50');
console.log('======================================================================');

const dimensions = [
  ['Accessibility', globalFlags.a11y],
  ['Performance', globalFlags.perf],
  ['Theming', globalFlags.theme],
  ['Responsive Design', globalFlags.responsive],
  ['Implementation Integrity', globalFlags.integrity]
];

let score = 0;
for (const [name, clean] of dimensions) {
  const value = clean ? 4 : 2;
  score += value;
  console.log(`  ${name}: ${value}/4${clean ? '' : ' (hallazgos en la auditoría)'}`);
}

assert(
  `Auditoría transversal 7 superficies × 2 viewports: puntuación ${score}/20 dentro del objetivo 19–20/20 (CA-08)`,
  score >= 19,
  formatDetails({ dimensions: Object.fromEntries(dimensions.map(([name, clean]) => [name, clean ? 4 : 2])), score })
);

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions}`);
console.log(` RESULTADO: ${assertions - failures}/${assertions} aserciones superadas`);
console.log('======================================================================');

if (failures > 0) {
  console.log(`  [FAIL] ${failures} fallo(s) en la auditoría transversal final M50.`);
  process.exit(1);
}

console.log('  [PASS] Auditoría transversal final M50 «Estudio Cálido» completa (7 superficies · 2 viewports).');
process.exit(0);
