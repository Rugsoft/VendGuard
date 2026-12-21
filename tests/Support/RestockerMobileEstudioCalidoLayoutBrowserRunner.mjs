/**
 * VendGuard - Certificación visual y responsiva M48 · Reponedor «Estudio Cálido»
 * (T-M48-07)
 *
 * Monta la aplicación real (`App` -> `RestockerRouteView`) con los estilos de
 * producción y una API simulada en `window.fetch` dentro de Chromium headless,
 * y certifica la superficie móvil del Reponedor en los cuatro viewports objetivo:
 *
 *   - 360 x 800
 *   - 768 x 1024
 *   - 1280 x 720
 *   - 1440 x 900
 *
 * Cobertura funcional y visual:
 *   - State A (login del reponedor) y State B con `.vg-profile-bar` oculta,
 *     navbar `.vg-navbar--restocker-session` y rol «Reponedor».
 *   - Cabecera compacta (~62 px), barra inferior fija `< 768 px` vs barra
 *     superior estática `>= 768 px`, primera parada visible sin scroll inicial
 *     en 360 x 800.
 *   - Banners Art. II transversales (`restocker-batch-recall-banner` y
 *     `restocker-route-expired-van-alert`) por encima de las 4 pestañas (`K3`).
 *   - Pestañas `Ruta`, `Furgoneta`, `L1 / Máquinas` (L1 arriba) y `Más`.
 *   - Hojas `••• Más`, `Turno` y `Offline` (`z-index` 80, `92dvh`, `Escape`),
 *     con exclusividad de `activeSheet`.
 *   - Hoja `Visita` Opción A (`visitSlotFilter` `Q3`, banner térmico humano y
 *     cierre explícito en 1 toque con borrador sucio).
 *   - Modal anidado `Escalar SAT` sobre Visita con pila `Escape` LIFO
 *     (`z-index` 97 sobre 90).
 *   - `Mapa` (`0` emojis UI salvo `©` legal OSM, `92dvh`).
 *   - Cero errores JS, cero desbordamiento horizontal, cero emojis UI en
 *     `innerText` y objetivos táctiles `>= 44 px` en todas las superficies.
 *
 * La suite no usa dobles de layout: los rectángulos son reales. Si no hay
 * navegador instalado o Node 22+ con `WebSocket` global, sale con código 2.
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
const HARNESS_PATH = join(PROJECT_ROOT, 'tests', 'frontend', 'restocker_mobile_estudio_calido_layout_harness.html');

const VIEWPORTS = [
  { id: '360x800', width: 360, height: 800, mobile: true },
  { id: '768x1024', width: 768, height: 1024, mobile: false },
  { id: '1280x720', width: 1280, height: 720, mobile: false },
  { id: '1440x900', width: 1440, height: 900, mobile: false }
];

const RESTOCKER_EMAIL = 'lucia.repostaje@vendguard.internal';
const RESTOCKER_PASSWORD = 'Password123!';
const TRANSPARENT_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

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
  notExecutable('No se encontró Chrome, Edge ni Chromium. Define VENDGUARD_CHROME_PATH para certificar el layout M48.');
}

if (typeof WebSocket !== 'function') {
  notExecutable('Este Node no expone `WebSocket` global (requiere Node 22+), necesario para hablar con DevTools.');
}

// ─────────────────────────────────────────────────────────────────────────
// 2. Servidor de pruebas: App real y estilos de producción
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

function serveAsset(response, urlPath) {
  const relative = decodeURIComponent(urlPath.replace(/^\/assets\//, ''));
  const assetsRoot = join(PUBLIC_ROOT, 'assets');
  const target = normalize(join(assetsRoot, relative));

  if (!target.startsWith(assetsRoot + sep) || !existsSync(target)) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('not_found');
    return;
  }

  serveFile(response, target);
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');

  if (url.pathname === '/harness.html') {
    serveFile(response, HARNESS_PATH);
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    serveAsset(response, url.pathname);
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
console.log(' VENDGUARD · Certificación visual M48 · Reponedor «Estudio Cálido»');
console.log(` Navegador: ${browserPath}`);
console.log(' Categoría: new_engine (canal propio, fuera de la batería hermética)');
console.log('======================================================================\n');

// ─────────────────────────────────────────────────────────────────────────
// 3. Lanzar Chromium y conectar por DevTools
// ─────────────────────────────────────────────────────────────────────────

const profileDirectory = mkdtempSync(join(tmpdir(), 'vendguard-m48-layout-'));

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

    const handlers = listeners.get(payload.method);
    if (handlers) {
      for (const handler of [...handlers]) {
        try {
          handler(payload.params ?? {}, payload.sessionId ?? null);
        } catch {
          // Un manejador de eventos no debe tumbar la conexión.
        }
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

async function openSurface(viewport, urlPath = '/harness.html?repo=1') {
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
    const isOsmTile = requestUrl.startsWith('https://tile.openstreetmap.org/')
      || /^https:\/\/[a-z]\.tile\.openstreetmap\.org\//.test(requestUrl);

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
        } else if (isOsmTile) {
          await cdp.send('Fetch.fulfillRequest', {
            requestId: params.requestId,
            responseCode: 200,
            responseHeaders: [{ name: 'Content-Type', value: 'image/png' }],
            body: TRANSPARENT_PNG_BASE64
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
        { urlPattern: 'https://fonts.gstatic.com/*' },
        { urlPattern: 'https://tile.openstreetmap.org/*' },
        { urlPattern: 'https://*.tile.openstreetmap.org/*' }
      ]
    });
  } catch {
    // Sin intercepción de fuentes/teselas la medición sigue siendo válida.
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
    throw new Error(`El arnés M48 no terminó de cargar. Estado: ${JSON.stringify(state)}`);
  }

  const state = await evaluate('window.__harnessState ?? {}');
  if (state.initialized !== true || state.error !== null) {
    throw new Error(`El arnés M48 falló al montar la App: ${JSON.stringify(state)}`);
  }

  await sleep(150);

  return {
    targetId,
    sessionId,
    viewport,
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
// 4. Utilidades de interacción y medición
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

async function waitFor(surface, expression, description, timeoutMs = 8000) {
  const ok = await waitForCondition(surface, expression, timeoutMs);
  assert(description, ok);
  return ok;
}

async function clickSelector(surface, selector) {
  return surface.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (element === null) return false;
    element.click();
    return true;
  })()`);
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

async function pressEscape(surface) {
  await surface.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Escape',
    code: 'Escape',
    windowsVirtualKeyCode: 27,
    nativeVirtualKeyCode: 27
  });
  await surface.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Escape',
    code: 'Escape',
    windowsVirtualKeyCode: 27,
    nativeVirtualKeyCode: 27
  });
}

async function measureDocument(surface) {
  return surface.evaluate(`(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const insideHorizontalScroller = (element) => {
      let parent = element.parentElement;
      while (parent !== null && parent !== document.body) {
        const style = getComputedStyle(parent);
        if ((style.overflowX === 'auto' || style.overflowX === 'scroll')
          && parent.scrollWidth > parent.clientWidth + 1) {
          return true;
        }
        parent = parent.parentElement;
      }
      return false;
    };
    const insideClippedContainer = (element) => {
      let parent = element.parentElement;
      while (parent !== null && parent !== document.body) {
        const style = getComputedStyle(parent);
        if (style.overflowX === 'hidden' || style.overflowX === 'clip'
          || style.overflow === 'hidden' || style.overflow === 'clip') {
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
        const outside = rect.right > viewportWidth + 0.5 || rect.left < -0.5;
        return outside && !insideHorizontalScroller(element) && !insideClippedContainer(element);
      })
      .slice(0, 12)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName,
          testid: element.getAttribute('data-testid'),
          className: typeof element.className === 'string' ? element.className.slice(0, 120) : '',
          left: Number(rect.left.toFixed(1)),
          right: Number(rect.right.toFixed(1)),
          width: Number(rect.width.toFixed(1))
        };
      });

    return {
      viewportWidth,
      viewportHeight: window.innerHeight,
      clientWidth: document.documentElement.clientWidth,
      documentScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      offenders
    };
  })()`);
}

async function measureEmoji(surface, rootSelector = null) {
  return surface.evaluate(`(() => {
    const root = ${rootSelector === null ? 'document.body' : `document.querySelector(${JSON.stringify(rootSelector)})`};
    const text = root ? (root.innerText || '') : '';
    const pattern = /[\\p{Extended_Pictographic}★✕✓✗✘]/gu;
    // El símbolo legal © de OpenStreetMap está permitido por el contrato M48.
    const matches = (text.match(pattern) || []).filter((character) => character !== '©');
    return { matches: matches.slice(0, 12), count: matches.length };
  })()`);
}

async function assertSurfaceClean(surface, viewport, label) {
  const metrics = await measureDocument(surface);
  const noOverflow = metrics.documentScrollWidth <= metrics.clientWidth + 1
    && metrics.bodyScrollWidth <= metrics.clientWidth + 1
    && metrics.offenders.length === 0;
  assert(
    `${viewport.id} · ${label}: sin desbordamiento horizontal`,
    noOverflow,
    noOverflow ? '' : formatDetails({
      clientWidth: metrics.clientWidth,
      documentScrollWidth: metrics.documentScrollWidth,
      bodyScrollWidth: metrics.bodyScrollWidth,
      offenders: metrics.offenders
    })
  );

  const emoji = await measureEmoji(surface);
  assert(
    `${viewport.id} · ${label}: cero emojis UI en innerText (salvo © legal OSM)`,
    emoji.count === 0,
    emoji.count === 0 ? '' : formatDetails(emoji)
  );
}

async function measureRect(surface, selector) {
  return surface.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (element === null) return { found: false };
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      found: true,
      left: Number(rect.left.toFixed(1)),
      top: Number(rect.top.toFixed(1)),
      right: Number(rect.right.toFixed(1)),
      bottom: Number(rect.bottom.toFixed(1)),
      width: Number(rect.width.toFixed(1)),
      height: Number(rect.height.toFixed(1)),
      display: style.display,
      visibility: style.visibility,
      zIndex: style.zIndex,
      text: (element.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 240)
    };
  })()`);
}

async function measureRestockSheet(surface, modalSelector) {
  return surface.evaluate(`(() => {
    const backdrop = document.querySelector(${JSON.stringify(modalSelector)});
    if (backdrop === null) return { found: false };
    const sheet = backdrop.querySelector('.vg-restock-modal-sheet');
    if (sheet === null) return { found: false, backdropFound: true };
    const rect = sheet.getBoundingClientRect();
    const backdropStyle = getComputedStyle(backdrop);
    return {
      found: true,
      left: Number(rect.left.toFixed(1)),
      top: Number(rect.top.toFixed(1)),
      right: Number(rect.right.toFixed(1)),
      bottom: Number(rect.bottom.toFixed(1)),
      width: Number(rect.width.toFixed(1)),
      height: Number(rect.height.toFixed(1)),
      hasHeader: sheet.querySelector('.vg-restock-modal-sheet__header') !== null,
      hasBody: sheet.querySelector('.vg-restock-modal-sheet__body') !== null,
      backdropZ: backdropStyle.zIndex,
      backdropAlignItems: backdropStyle.alignItems,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight
    };
  })()`);
}

async function assertSheetGeometry(surface, viewport, selector, label, expectedZ = null) {
  const sheet = await measureRestockSheet(surface, selector);
  const ok = sheet.found
    && sheet.height <= viewport.height * 0.92 + 2.5
    && sheet.top >= -1
    && sheet.bottom <= viewport.height + 2.5
    && sheet.bottom >= viewport.height - 3
    && sheet.width <= 720 + 1
    && (viewport.width >= 768 || (sheet.width >= viewport.width - 2 && sheet.width <= viewport.width + 2))
    && (expectedZ === null || Number(sheet.backdropZ) === expectedZ);
  assert(
    `${viewport.id} · ${label}: hoja .vg-restock-modal-sheet <= 92dvh, anclada abajo${expectedZ === null ? '' : ` y z-index ${expectedZ}`}`,
    ok,
    formatDetails(sheet)
  );
  return sheet;
}

async function measureTargets(surface, selectors) {
  return surface.evaluate(`(() => {
    const selectors = ${JSON.stringify(selectors)};
    const seen = new Set();
    const items = [];
    for (const selector of selectors) {
      for (const element of document.querySelectorAll(selector)) {
        if (seen.has(element)) continue;
        seen.add(element);
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        if (style.display === 'none' || style.visibility === 'hidden' || rect.width <= 0 || rect.height <= 0) {
          continue;
        }
        items.push({
          selector,
          testid: element.getAttribute('data-testid'),
          text: (element.innerText || element.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 40),
          width: Number(rect.width.toFixed(1)),
          height: Number(rect.height.toFixed(1))
        });
      }
    }
    return items;
  })()`);
}

function assertTargets(description, targets, minimumHeight = 44, minimumWidth = 44) {
  const offenders = targets.filter((item) => item.width < minimumWidth - 0.5 || item.height < minimumHeight - 0.5);
  assert(
    description,
    targets.length > 0 && offenders.length === 0,
    formatDetails({ count: targets.length, offenders })
  );
}

async function assertTabularElements(surface, viewport, label, selectors) {
  const state = await surface.evaluate(`(() => {
    const selectors = ${JSON.stringify(selectors)};
    const rows = [];
    const missing = [];
    for (const selector of selectors) {
      const elements = [...document.querySelectorAll(selector)];
      if (elements.length === 0) {
        missing.push(selector);
        continue;
      }
      for (const element of elements) {
        rows.push({
          selector,
          testid: element.getAttribute('data-testid') || '',
          value: getComputedStyle(element).fontVariantNumeric
        });
      }
    }
    return { rows, missing };
  })()`);
  const offenders = state.rows.filter((row) => row.value !== 'tabular-nums');
  assert(
    `${viewport.id} · RNF-01 (${label}): tabular-nums en códigos, reloj, distancias, recuentos y cantidades`,
    state.missing.length === 0 && state.rows.length > 0 && offenders.length === 0,
    formatDetails({ missing: state.missing, total: state.rows.length, offenders: offenders.slice(0, 12) })
  );
}

async function measureControlGaps(surface, selectors) {
  return surface.evaluate(`(() => {
    const selectors = ${JSON.stringify(selectors)};
    const items = selectors.map((selector) => {
      const element = document.querySelector(selector);
      if (element === null) return { selector, found: false };
      const rect = element.getBoundingClientRect();
      return {
        selector,
        found: true,
        left: Number(rect.left.toFixed(2)),
        right: Number(rect.right.toFixed(2)),
        width: Number(rect.width.toFixed(1)),
        height: Number(rect.height.toFixed(1))
      };
    });
    const gaps = [];
    for (let i = 0; i < items.length - 1; i++) {
      const from = items[i];
      const to = items[i + 1];
      gaps.push({
        from: from.selector,
        to: to.selector,
        gap: from.found && to.found ? Number((to.left - from.right).toFixed(2)) : null
      });
    }
    return { items, gaps };
  })()`);
}

function assertMinGap(description, measurement, minimumGap = 8) {
  const missing = measurement.items.filter((item) => !item.found).map((item) => item.selector);
  const offenders = measurement.gaps.filter((item) => item.gap === null || item.gap < minimumGap - 0.5);
  assert(
    description,
    missing.length === 0 && measurement.gaps.length > 0 && offenders.length === 0,
    formatDetails({ missing, gaps: measurement.gaps })
  );
}

async function assertRnf05Motion(surface, viewport, sheetSelector = '.vg-restock-modal-sheet') {
  const measure = async () => surface.evaluate(`(() => {
    const parseDurations = (value) => String(value).split(',').map((part) => {
      const text = part.trim();
      return text.endsWith('ms') ? parseFloat(text) : parseFloat(text) * 1000;
    });
    const sheet = document.querySelector(${JSON.stringify(sheetSelector)});
    const nav = document.querySelector('.vg-restock-bottom-nav');
    const panels = document.querySelector('[data-testid="restocker-tab-panels"]');
    if (sheet === null || nav === null || panels === null) return { found: false };
    const sheetStyle = getComputedStyle(sheet);
    const navStyle = getComputedStyle(nav);
    const panelStyle = getComputedStyle(panels);
    return {
      found: true,
      matchReduce: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      sheetDurations: parseDurations(sheetStyle.transitionDuration),
      sheetTiming: sheetStyle.transitionTimingFunction.split(',').map((part) => part.trim()),
      sheetAnimation: sheetStyle.animationName,
      navDurations: parseDurations(navStyle.transitionDuration),
      navAnimation: navStyle.animationName,
      panelDurations: parseDurations(panelStyle.transitionDuration),
      panelAnimation: panelStyle.animationName
    };
  })()`);
  const normal = await measure();
  const sheetMs = normal.found ? normal.sheetDurations : [];
  const timingOk = normal.found && normal.sheetTiming.length > 0
    && normal.sheetTiming.every((value) => value === 'ease-out');
  const tabsStill = normal.found
    && [...normal.navDurations, ...normal.panelDurations].every((ms) => ms === 0)
    && normal.navAnimation === 'none'
    && normal.panelAnimation === 'none';
  assert(
    `${viewport.id} · RNF-05: apertura de hojas <= 150 ms con ease-out y sin deslizamiento entre pestañas`,
    normal.found && sheetMs.length > 0 && Math.min(...sheetMs) > 0 && Math.max(...sheetMs) <= 150 && timingOk && tabsStill,
    formatDetails(normal)
  );
  let reduced = { found: false };
  try {
    await surface.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
    });
    await sleep(40);
    reduced = await measure();
  } finally {
    await surface.send('Emulation.setEmulatedMedia', { features: [] });
  }
  const reducedOk = reduced.found
    && reduced.matchReduce === true
    && reduced.sheetDurations.every((ms) => ms === 0)
    && reduced.navDurations.every((ms) => ms === 0)
    && reduced.sheetAnimation === 'none'
    && reduced.navAnimation === 'none';
  assert(
    `${viewport.id} · RNF-05: prefers-reduced-motion reduce anula transiciones y animaciones de hojas y barra`,
    reducedOk,
    formatDetails(reduced)
  );
}

async function countSelector(surface, selector) {
  return surface.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
}

async function fillRestockerLogin(surface) {
  await setInput(surface, '#restocker-login-email', RESTOCKER_EMAIL);
  await setInput(surface, '#restocker-login-password', RESTOCKER_PASSWORD);
  return clickSelector(surface, '[data-testid="btn-restocker-login"]');
}

async function assertNoJsErrors(surface, viewport, label) {
  assert(
    `${viewport.id} · ${label}: cero errores JS, excepciones y logs de error`,
    surface.consoleErrors.length === 0
      && surface.exceptions.length === 0
      && surface.logErrors.length === 0,
    formatDetails({
      consoleErrors: surface.consoleErrors.slice(0, 5),
      exceptions: surface.exceptions.slice(0, 5),
      logErrors: surface.logErrors.slice(0, 5)
    })
  );
}

async function waitGone(surface, selector, timeoutMs = 4000) {
  return waitForCondition(surface, `document.querySelector(${JSON.stringify(selector)}) === null`, timeoutMs);
}

// ─────────────────────────────────────────────────────────────────────────
// 5. Superficie principal por viewport
// ─────────────────────────────────────────────────────────────────────────

async function runMainSurface(surface, viewport) {
  console.log(`\n--- Main · ${viewport.id} ---`);

  const loginReady = await waitFor(
    surface,
    `document.querySelector('[data-testid="restocker-login"]') !== null`,
    `${viewport.id} · State A: tarjeta de acceso del reponedor visible`
  );

  if (loginReady) {
    const stateA = await surface.evaluate(`(() => {
      const bar = document.querySelector('.vg-profile-bar');
      const card = document.querySelector('[data-testid="restocker-login"]');
      const email = document.querySelector('#restocker-login-email');
      const password = document.querySelector('#restocker-login-password');
      const submit = document.querySelector('[data-testid="btn-restocker-login"]');
      const rectOf = (el) => el ? el.getBoundingClientRect() : null;
      const styleOf = (el) => el ? getComputedStyle(el) : null;
      const cardRect = rectOf(card);
      const submitRect = rectOf(submit);
      return {
        profileBarVisible: Boolean(bar) && styleOf(bar).display !== 'none' && rectOf(bar).height > 0,
        cardWidth: cardRect ? Number(cardRect.width.toFixed(1)) : 0,
        cardLeft: cardRect ? Number(cardRect.left.toFixed(1)) : -1,
        cardRight: cardRect ? Number(cardRect.right.toFixed(1)) : -1,
        emailFontSize: email ? parseFloat(styleOf(email).fontSize) : 0,
        passwordFontSize: password ? parseFloat(styleOf(password).fontSize) : 0,
        submitHeight: submitRect ? Number(submitRect.height.toFixed(1)) : 0
      };
    })()`);

    assert(
      `${viewport.id} · State A conserva .vg-profile-bar visible y la tarjeta cabe en el viewport`,
      stateA.profileBarVisible
        && stateA.cardWidth > 0
        && stateA.cardLeft >= 0
        && stateA.cardRight <= viewport.width + 1,
      formatDetails(stateA)
    );
    assert(
      `${viewport.id} · State A: CTA de acceso >= 48 px y campos legibles (>= 16 px en móvil)`,
      stateA.submitHeight >= 48
        && (viewport.width >= 768 || (stateA.emailFontSize >= 16 && stateA.passwordFontSize >= 16)),
      formatDetails(stateA)
    );
    if (viewport.width <= 640) {
      const stateATargets = await surface.evaluate(`(() => {
        const select = document.querySelector('[data-testid="profile-view-select"]');
        const toggle = document.querySelector('[data-testid="profile-credentials-toggle"]');
        const info = (el) => {
          const rect = el ? el.getBoundingClientRect() : null;
          return rect ? {
            width: Number(rect.width.toFixed(1)),
            height: Number(rect.height.toFixed(1)),
            top: Number(rect.top.toFixed(1)),
            left: Number(rect.left.toFixed(1)),
            right: Number(rect.right.toFixed(1))
          } : null;
        };
        return {
          select: info(select),
          toggle: info(toggle),
          viewportWidth: window.innerWidth
        };
      })()`);
      assert(
        `${viewport.id} · H-48-UI-05: selector de perfil y credenciales demo >= 44 px de alto sin romper la fila`,
        stateATargets.select !== null
          && stateATargets.toggle !== null
          && stateATargets.select.height >= 44
          && stateATargets.toggle.height >= 44
          && stateATargets.select.width >= 100
          && stateATargets.toggle.width >= 44
          && Math.abs(stateATargets.select.top - stateATargets.toggle.top) <= 1
          && stateATargets.select.right <= stateATargets.viewportWidth + 1
          && stateATargets.toggle.right <= stateATargets.viewportWidth + 1,
        formatDetails(stateATargets)
      );
    }
    await assertSurfaceClean(surface, viewport, 'State A');
  }

  await fillRestockerLogin(surface);

  const stateBReady = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="restocker-header"]') !== null
      && document.querySelector('[data-testid="restocker-route-stop"]') !== null
      && document.querySelector('[data-testid="restocker-batch-recall-banner"]') !== null
      && document.querySelector('[data-testid="restocker-route-expired-van-alert"]') !== null
      && document.querySelector('[data-testid="restocker-route-dispatched-order-alert"]') !== null`,
    12000
  );
  assert(`${viewport.id} · State B: cabecera, ruta, banners Art. II y aviso Q2 montados tras el acceso`, stateBReady);

  if (!stateBReady) {
    await assertNoJsErrors(surface, viewport, 'State B incompleto');
    return;
  }

  await sleep(200);

  // ── Cáscara global y cabecera ──────────────────────────────────────────
  const shell = await surface.evaluate(`(() => {
    const profileBar = document.querySelector('.vg-profile-bar');
    const navbar = document.querySelector('.vg-navbar');
    const header = document.querySelector('[data-testid="restocker-header"]');
    const identity = header ? header.querySelector('.vg-restock-header__identity') : null;
    const name = header ? header.querySelector('.vg-restock-header__name') : null;
    const codeLine = header ? header.querySelector('.vg-restock-header__code-line') : null;
    const codeLabel = header ? header.querySelector('.vg-restock-header__code-label') : null;
    const actions = header ? header.querySelector('.vg-restock-header__actions') : null;
    const operator = document.querySelector('[data-testid="restocker-operator-code"]');
    const refresh = document.querySelector('[data-testid="btn-refresh-restocker-route"]');
    const headerRect = header ? header.getBoundingClientRect() : null;
    const rectOf = (el) => el ? el.getBoundingClientRect() : null;
    const identityRect = rectOf(identity);
    const nameRect = rectOf(name);
    const codeLineRect = rectOf(codeLine);
    const codeLabelRect = rectOf(codeLabel);
    const operatorRect = rectOf(operator);
    const actionsRect = rectOf(actions);
    const nameStyle = name ? getComputedStyle(name) : null;
    return {
      profileBarVisible: Boolean(profileBar) && getComputedStyle(profileBar).display !== 'none' && profileBar.getBoundingClientRect().height > 0,
      navbarRestocker: navbar ? navbar.classList.contains('vg-navbar--restocker-session') : false,
      navbarSessionText: navbar ? (navbar.innerText || '').replace(/\\s+/g, ' ').trim() : '',
      headerHeight: headerRect ? Number(headerRect.height.toFixed(1)) : 0,
      headerFlexWrap: header ? getComputedStyle(header).flexWrap : '',
      operatorCode: operator ? (operator.innerText || '').trim() : '',
      identityWidth: identityRect ? Number(identityRect.width.toFixed(1)) : 0,
      codeFits: Boolean(headerRect && identityRect && nameRect && codeLineRect && codeLabelRect && operatorRect)
        && operatorRect.left >= identityRect.left - 0.5
        && operatorRect.right <= identityRect.right + 0.5
        && codeLineRect.right <= identityRect.right + 0.5
        && codeLine.scrollWidth <= codeLine.clientWidth + 1
        && codeLabel.scrollWidth <= codeLabel.clientWidth + 1,
      nameEllipsis: Boolean(nameStyle && identityRect && nameRect)
        && nameStyle.textOverflow === 'ellipsis'
        && nameStyle.overflow === 'hidden'
        && nameStyle.whiteSpace === 'nowrap'
        && nameRect.right <= identityRect.right + 0.5,
      actionsInsideHeader: Boolean(headerRect && actionsRect) && actionsRect.right <= headerRect.right + 0.5,
      refreshAria: refresh ? refresh.getAttribute('aria-label') : null
    };
  })()`);

  assert(
    `${viewport.id} · State B oculta .vg-profile-bar, activa navbar de reponedor y muestra rol Reponedor`,
    shell.profileBarVisible === false
      && shell.navbarRestocker === true
      && shell.navbarSessionText.includes('Reponedor')
      && shell.operatorCode === 'REP-01',
    formatDetails(shell)
  );
  assert(
    `${viewport.id} · Cabecera compacta (~62 px, nowrap) con código de operario y Actualizar accesible`,
    shell.headerHeight >= 56
      && shell.headerHeight <= 68
      && shell.headerFlexWrap === 'nowrap'
      && shell.refreshAria === 'Actualizar ruta',
    formatDetails(shell)
  );
  assert(
    `${viewport.id} · H-48-UI-01: código REP-01 completo, nombre con elipsis limpia y acciones dentro de la cabecera`,
    shell.operatorCode === 'REP-01'
      && shell.codeFits
      && shell.nameEllipsis
      && shell.actionsInsideHeader,
    formatDetails(shell)
  );

  const headerTargets = await measureTargets(surface, [
    '[data-testid="btn-restock-shift-pill"]',
    '[data-testid="btn-restock-offline-pill"]',
    '[data-testid="btn-refresh-restocker-route"]'
  ]);
  assertTargets(`${viewport.id} · Cabecera: controles táctiles >= 44×44 px`, headerTargets, 44, 44);
  await assertTabularElements(surface, viewport, 'Cabecera y Ruta', [
    '.vg-restock-shell',
    '[data-testid="restocker-operator-code"]',
    '[data-testid="btn-restock-shift-pill"] span',
    '[data-testid="btn-restock-offline-pill"]',
    '[data-testid="route-summary-stops"]',
    '[data-testid="restocker-route-stop"] .vg-badge.vg-num',
    '[data-testid="restocker-tab-route"] .vg-badge'
  ]);
  const headerGaps = await measureControlGaps(surface, [
    '[data-testid="btn-restock-shift-pill"]',
    '[data-testid="btn-restock-offline-pill"]',
    '[data-testid="btn-refresh-restocker-route"]'
  ]);
  assertMinGap(`${viewport.id} · RNF-03 cabecera: separación >= 8 px entre controles adyacentes`, headerGaps);

  // ── Barra de 4 destinos ────────────────────────────────────────────────
  const nav = await surface.evaluate(`(() => {
    const navEl = document.querySelector('[data-testid="restocker-bottom-nav"]');
    const panels = document.querySelector('[data-testid="restocker-tab-panels"]');
    if (!navEl) return { found: false };
    const rect = navEl.getBoundingClientRect();
    const style = getComputedStyle(navEl);
    const items = [...navEl.querySelectorAll('button')];
    return {
      found: true,
      position: style.position,
      top: Number(rect.top.toFixed(1)),
      bottom: Number(rect.bottom.toFixed(1)),
      left: Number(rect.left.toFixed(1)),
      right: Number(rect.right.toFixed(1)),
      width: Number(rect.width.toFixed(1)),
      height: Number(rect.height.toFixed(1)),
      itemsCount: items.length,
      testids: items.map((item) => item.getAttribute('data-testid')),
      panelsTop: panels ? Number(panels.getBoundingClientRect().top.toFixed(1)) : null,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight
    };
  })()`);

  if (viewport.width < 768) {
    assert(
      `${viewport.id} · Barra inferior fija en < 768 px con 4 destinos`,
      nav.found
        && nav.position === 'fixed'
        && nav.itemsCount === 4
        && nav.testids.join('|') === 'restocker-tab-route|restocker-tab-van|restocker-tab-l1|restocker-tab-more'
        && nav.bottom >= viewport.height - 2
        && nav.bottom <= viewport.height + 2
        && nav.height >= 56
        && nav.left >= -1
        && nav.right <= viewport.width + 1,
      formatDetails(nav)
    );
  } else {
    assert(
      `${viewport.id} · Barra superior estática en >= 768 px con 4 destinos`,
      nav.found
        && nav.position === 'static'
        && nav.itemsCount === 4
        && nav.width <= 720 + 1
        && nav.height >= 44
        && nav.panelsTop !== null
        && nav.top < nav.panelsTop,
      formatDetails(nav)
    );
  }

  const navTargets = await measureTargets(surface, ['.vg-restock-bottom-nav__item']);
  assertTargets(`${viewport.id} · Barra de destinos: objetivos >= 44×44 px`, navTargets, 44, 44);
  const navGaps = await measureControlGaps(surface, [
    '[data-testid="restocker-tab-route"]',
    '[data-testid="restocker-tab-van"]',
    '[data-testid="restocker-tab-l1"]',
    '[data-testid="restocker-tab-more"]'
  ]);
  assertMinGap(`${viewport.id} · RNF-03 barra de destinos: separación >= 8 px entre controles adyacentes`, navGaps);

  if (viewport.width <= 640) {
    const compactNavbarGaps = await measureControlGaps(surface, [
      '.vg-navbar__brand',
      '[data-testid="profile-view-select"]',
      '[data-testid="profile-credentials-toggle"]',
      '[data-testid="navbar-btn-role-guide"]',
      '[data-testid="navbar-logout"]'
    ]);
    assertMinGap(`${viewport.id} · RNF-03 navbar compacta: separación >= 8 px entre controles adyacentes`, compactNavbarGaps);
    const compactNavbarTargets = await measureTargets(surface, [
      '[data-testid="profile-view-select"]',
      '[data-testid="profile-credentials-toggle"]',
      '[data-testid="navbar-btn-role-guide"]',
      '[data-testid="navbar-logout"]'
    ]);
    assertTargets(`${viewport.id} · RNF-03 navbar compacta: controles táctiles >= 44×44 px`, compactNavbarTargets, 44, 44);
  }

  // ── Banners Art. II transversales sobre las pestañas (K3) ──────────────
  const banners = await surface.evaluate(`(() => {
    const recall = document.querySelector('[data-testid="restocker-batch-recall-banner"]');
    const expired = document.querySelector('[data-testid="restocker-route-expired-van-alert"]');
    const panels = document.querySelector('[data-testid="restocker-tab-panels"]');
    const rectOf = (el) => el ? el.getBoundingClientRect() : null;
    const r = rectOf(recall);
    const e = rectOf(expired);
    const p = rectOf(panels);
    return {
      recallFound: Boolean(recall),
      recallText: recall ? (recall.innerText || '').replace(/\\s+/g, ' ').trim() : '',
      recallBottom: r ? Number(r.bottom.toFixed(1)) : null,
      expiredFound: Boolean(expired),
      expiredText: expired ? (expired.innerText || '').replace(/\\s+/g, ' ').trim() : '',
      expiredBottom: e ? Number(e.bottom.toFixed(1)) : null,
      panelsTop: p ? Number(p.top.toFixed(1)) : null
    };
  })()`);

  assert(
    `${viewport.id} · K3: banners Art. II (retirada de lote y caducados) visibles por encima de las pestañas`,
    banners.recallFound
      && banners.recallText.includes('Retiradas sanitarias pendientes')
      && banners.expiredFound
      && banners.expiredText.includes('Lotes caducados en la furgoneta.')
      && banners.panelsTop !== null
      && banners.recallBottom <= banners.panelsTop + 1
      && banners.expiredBottom <= banners.panelsTop + 1,
    formatDetails(banners)
  );

  // ── Pestaña Ruta ───────────────────────────────────────────────────────
  const route = await surface.evaluate(`(() => {
    const panel = document.querySelector('[data-testid="restocker-tab-panel-route"]');
    const stops = [...document.querySelectorAll('[data-testid="restocker-route-stop"]')];
    const blocks = [...document.querySelectorAll('[data-testid="restocker-route-block"]')];
    const first = document.querySelector('[data-testid="restocker-route-stop"][data-stop-order="1"]');
    const firstRect = first ? first.getBoundingClientRect() : null;
    const dispatched = document.querySelector('[data-testid="restocker-route-dispatched-order-alert"]');
    const recallButton = document.querySelector('[data-testid="btn-route-execute-batch-recall"]');
    const visitButtons = [...document.querySelectorAll('[data-testid="btn-route-start-visit"]')];
    const moreButtons = [...document.querySelectorAll('[data-testid="btn-route-stop-more"]')];
    const gpsButtons = [...document.querySelectorAll('[data-testid="btn-route-stop-gps"]')];
    const boxOf = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const box = el.getBoundingClientRect();
      return { top: Number(box.top.toFixed(1)), bottom: Number(box.bottom.toFixed(1)), height: Number(box.height.toFixed(1)) };
    };
    const strip = document.querySelector('.vg-restock-filter-strip');
    const stripRect = strip ? strip.getBoundingClientRect() : null;
    const filterButtons = strip ? [...strip.querySelectorAll('button')] : [];
    const distanceBadges = [...document.querySelectorAll('[data-testid="restocker-tab-panel-route"] .vg-badge')]
      .map((badge) => (badge.innerText || '').trim())
      .filter((text) => text.endsWith(' km'));
    const machineBadges = [...document.querySelectorAll('[data-testid="restocker-route-machine"]')].map((row) => ({
      id: row.getAttribute('data-machine-id'),
      badges: [...row.querySelectorAll('.vg-badge')].map((badge) => (badge.innerText || '').trim())
    }));
    return {
      panelVisible: Boolean(panel) && getComputedStyle(panel).display !== 'none',
      stopsCount: stops.length,
      blocks: blocks.map((block) => block.getAttribute('data-block')),
      firstStopTop: firstRect ? Number(firstRect.top.toFixed(1)) : null,
      firstStopBottom: firstRect ? Number(firstRect.bottom.toFixed(1)) : null,
      firstStopText: first ? (first.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 260) : '',
      dispatchedText: dispatched ? (dispatched.innerText || '').replace(/\\s+/g, ' ').trim() : '',
      reviewLoading: document.querySelector('[data-testid="btn-review-loading-order"]') !== null,
      recallButton: recallButton ? (recallButton.innerText || '').trim() : null,
      visitCount: visitButtons.length,
      moreCount: moreButtons.length,
      gpsCount: gpsButtons.length,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      scrollY: window.scrollY,
      distanceBadge: distanceBadges[0] || null,
      machineBadges,
      filterStrip: strip && stripRect ? {
        overflowX: getComputedStyle(strip).overflowX,
        scrollWidth: strip.scrollWidth,
        clientWidth: strip.clientWidth,
        left: Number(stripRect.left.toFixed(1)),
        right: Number(stripRect.right.toFixed(1)),
        top: Number(stripRect.top.toFixed(1)),
        bottom: Number(stripRect.bottom.toFixed(1)),
        groupRole: strip.getAttribute('role'),
        groupLabel: strip.getAttribute('aria-label'),
        buttons: filterButtons.map((button) => {
          const rect = button.getBoundingClientRect();
          return {
            testid: button.getAttribute('data-testid'),
            text: (button.innerText || '').trim(),
            left: Number(rect.left.toFixed(1)),
            right: Number(rect.right.toFixed(1)),
            top: Number(rect.top.toFixed(1)),
            bottom: Number(rect.bottom.toFixed(1)),
            width: Number(rect.width.toFixed(1)),
            height: Number(rect.height.toFixed(1)),
            ariaPressed: button.getAttribute('aria-pressed')
          };
        })
      } : null,
      breakdown: {
        navbar: boxOf('.vg-navbar'),
        header: boxOf('[data-testid="restocker-header"]'),
        recall: boxOf('[data-testid="restocker-batch-recall-banner"]'),
        expired: boxOf('[data-testid="restocker-route-expired-van-alert"]'),
        panels: boxOf('[data-testid="restocker-tab-panels"]'),
        routeBase: boxOf('[data-testid="restocker-route-base"]'),
        dispatched: boxOf('[data-testid="restocker-route-dispatched-order-alert"]'),
        filterStrip: boxOf('.vg-restock-filter-strip'),
        firstBlock: boxOf('[data-testid="restocker-route-block"]'),
        firstStop: boxOf('[data-testid="restocker-route-stop"]')
      }
    };
  })()`);

  assert(
    `${viewport.id} · Ruta muestra 3 bloques, 3 paradas y 4 máquinas con aviso Q2 de carga despachada`,
    route.panelVisible
      && route.stopsCount === 3
      && route.blocks.join('|') === 'FEFO_SANITARY|DEMAND_L1_STOCKOUT|SCHEDULED_CADENCE'
      && route.visitCount === 4
      && route.moreCount === 4
      && route.gpsCount === 3
      && route.dispatchedText.includes('Revisar y confirmar carga')
      && route.reviewLoading === true
      && route.recallButton !== null
      && route.recallButton.includes('Ejecutar Retirada de Lote'),
    formatDetails(route)
  );

  if (viewport.width === 360) {
    assert(
      '360x800 · Primera parada visible sin scroll inicial en el primer viewport',
      route.scrollY === 0
        && route.firstStopTop !== null
        && route.firstStopTop >= 0
        && route.firstStopTop < route.viewportHeight - 60
        && route.firstStopBottom > 0,
      formatDetails({
        firstStopTop: route.firstStopTop,
        firstStopBottom: route.firstStopBottom,
        scrollY: route.scrollY,
        viewportHeight: route.viewportHeight,
        breakdown: route.breakdown
      })
    );
  }

  const routeTargets = await measureTargets(surface, [
    '[data-testid="btn-route-start-visit"]',
    '[data-testid="btn-route-stop-more"]'
  ]);
  const visitTargets = routeTargets.filter((item) => item.testid === 'btn-route-start-visit');
  const moreTargets = routeTargets.filter((item) => item.testid === 'btn-route-stop-more');
  assertTargets(`${viewport.id} · Ruta: CTA Visitar >= 48 px de alto y ••• Más >= 44×44 px`, [...visitTargets, ...moreTargets].map((item) => item), 44, 44);
  assert(
    `${viewport.id} · Ruta: las 4 CTA Visitar alcanzan 48 px de alto`,
    visitTargets.length === 4 && visitTargets.every((item) => item.height >= 48 - 0.5),
    formatDetails(visitTargets)
  );

  const routeDocument = await measureDocument(surface);
  assert(
    `${viewport.id} · Ruta: las 4 máquinas y sus acciones no desbordan el viewport`,
    routeDocument.offenders.length === 0
      && routeDocument.documentScrollWidth <= routeDocument.clientWidth + 1
      && routeDocument.bodyScrollWidth <= routeDocument.clientWidth + 1,
    formatDetails(routeDocument)
  );
  assertSurfaceClean(surface, viewport, 'Ruta');

  const strip = route.filterStrip;
  const filterIds = [
    'btn-route-filter-all', 'btn-route-filter-fefo', 'btn-route-filter-l1', 'btn-route-filter-cadence'
  ];
  const stripButtons = strip ? strip.buttons : [];
  const filterButtonsById = new Map(stripButtons.map((button) => [button.testid, button]));
  assert(
    `${viewport.id} · H-48-UI-02/H-48-UI-09: filtros sin scroll horizontal, Cadencia visible y aria-pressed coherente`,
    Boolean(strip)
      && strip.overflowX === 'visible'
      && strip.scrollWidth <= strip.clientWidth + 1
      && strip.groupRole === 'group'
      && strip.groupLabel === 'Filtrar bloques de ruta'
      && stripButtons.length === 5
      && stripButtons.every((button) => button.width >= 44
        && button.height >= 44
        && button.left >= strip.left - 0.5
        && button.right <= strip.right + 0.5
        && button.top >= strip.top - 0.5
        && button.bottom <= strip.bottom + 0.5
        && button.right <= route.viewportWidth + 1
        && button.bottom <= route.viewportHeight + 1)
      && stripButtons.some((button) => button.text === 'Cadencia')
      && filterIds.every((id) => filterButtonsById.has(id))
      && filterIds.every((id) => ['true', 'false'].includes(filterButtonsById.get(id).ariaPressed))
      && filterButtonsById.get('btn-route-filter-all').ariaPressed === 'true'
      && filterIds.filter((id) => id !== 'btn-route-filter-all')
        .every((id) => filterButtonsById.get(id).ariaPressed === 'false'),
    formatDetails(strip)
  );

  const badgesByMachine = new Map(route.machineBadges.map((row) => [String(row.id), row.badges]));
  const reassignedBadges = badgesByMachine.get('9') || [];
  const fefoMachineBadges = badgesByMachine.get('7') || [];
  assert(
    `${viewport.id} · H-48-UI-04: badges de máquina consolidados sin duplicados semánticos`,
    route.machineBadges.length === 4
      && route.machineBadges.every((row) => new Set(row.badges).size === row.badges.length)
      && reassignedBadges.filter((label) => label === 'Desvío entrante').length === 1
      && !reassignedBadges.includes('Desvío')
      && reassignedBadges.includes('L1')
      && reassignedBadges.includes('qty=0 · 1')
      && reassignedBadges.includes('Cadencia')
      && fefoMachineBadges.filter((label) => label === 'FEFO').length === 1
      && fefoMachineBadges.includes('Lote vencido')
      && fefoMachineBadges.includes('qty=0 · 1')
      && !fefoMachineBadges.includes('qty=0')
      && fefoMachineBadges.includes('Cadencia'),
    formatDetails(route.machineBadges)
  );
  assert(
    `${viewport.id} · H-48-UI-08: la distancia de cabecera de Ruta usa coma decimal`,
    route.distanceBadge === '6,4 km',
    `distanceBadge=${route.distanceBadge}`
  );

  const cadenceClicked = await clickSelector(surface, '[data-testid="btn-route-filter-cadence"]');
  const cadenceReady = cadenceClicked === true
    && await waitForCondition(
      surface,
      `document.querySelectorAll('[data-testid="restocker-route-stop"]').length === 1
        && document.querySelector('[data-testid="btn-route-filter-cadence"]')?.getAttribute('aria-pressed') === 'true'`,
      3000
    );
  const cadenceState = cadenceReady ? await surface.evaluate(`(() => {
    const idOf = (suffix) => '[data-testid="btn-route-filter-' + suffix + '"]';
    const readButton = (suffix) => {
      const button = document.querySelector(idOf(suffix));
      return button ? {
        pressed: button.getAttribute('aria-pressed'),
        primary: button.classList.contains('vg-btn-primary')
      } : null;
    };
    return {
      stops: document.querySelectorAll('[data-testid="restocker-route-stop"]').length,
      all: readButton('all'),
      fefo: readButton('fefo'),
      l1: readButton('l1'),
      cadence: readButton('cadence')
    };
  })()`) : null;
  assert(
    `${viewport.id} · H-48-UI-09: Cadencia activa actualiza aria-pressed y conserva el filtrado`,
    cadenceState !== null
      && cadenceState.stops === 1
      && cadenceState.cadence.pressed === 'true'
      && cadenceState.cadence.primary === true
      && ['all', 'fefo', 'l1'].every((key) => cadenceState[key].pressed === 'false' && cadenceState[key].primary === false),
    formatDetails(cadenceState)
  );
  await clickSelector(surface, '[data-testid="btn-route-filter-all"]');
  const allFilterRestored = await waitForCondition(
    surface,
    `document.querySelectorAll('[data-testid="restocker-route-stop"]').length === 3
      && document.querySelector('[data-testid="btn-route-filter-all"]')?.getAttribute('aria-pressed') === 'true'`,
    3000
  );
  const restoredState = allFilterRestored ? await surface.evaluate(`(() => {
    const read = (suffix) => {
      const button = document.querySelector('[data-testid="btn-route-filter-' + suffix + '"]');
      return button ? button.getAttribute('aria-pressed') : null;
    };
    return { all: read('all'), fefo: read('fefo'), l1: read('l1'), cadence: read('cadence') };
  })()`) : null;
  assert(
    `${viewport.id} · H-48-UI-09: Todas restaura aria-pressed y las 3 paradas`,
    restoredState !== null
      && restoredState.all === 'true'
      && ['fefo', 'l1', 'cadence'].every((key) => restoredState[key] === 'false'),
    formatDetails(restoredState)
  );

  // ── Hoja contextual ••• Más ────────────────────────────────────────────
  const moreOpened = await clickSelector(surface, '[data-testid="btn-route-stop-more"]');
  const moreReady = moreOpened === true
    && await waitFor(
      surface,
      `document.querySelector('[data-testid="restock-stop-more-sheet"]') !== null`,
      `${viewport.id} · Hoja contextual ••• Más se abre desde la tarjeta de máquina`
    );

  if (moreReady) {
    const moreState = await surface.evaluate(`(() => {
      const sheet = document.querySelector('[data-testid="restock-stop-more-sheet"]');
      const actions = [...sheet.querySelectorAll('.vg-restock-sheet-action')];
      return {
        text: (sheet.innerText || '').replace(/\\s+/g, ' ').trim(),
        actionsCount: actions.length,
        hasDex: document.querySelector('[data-testid="btn-route-open-dex"]') !== null,
        hasPlanogram: document.querySelector('[data-testid="btn-open-planogram"]') !== null,
        hasCash: document.querySelector('[data-testid="btn-quick-cash-collection"]') !== null,
        hasUsage: document.querySelector('[data-testid="btn-usage-reading"]') !== null,
        hasSkip: document.querySelector('[data-testid="btn-route-skip-stop"]') !== null,
        hasEscalate: document.querySelector('[data-testid="btn-escalate-machine-to-sat"]') !== null,
        shiftSheet: document.querySelector('[data-testid="restock-shift-sheet"]') !== null,
        offlineSheet: document.querySelector('[data-testid="restock-offline-sheet"]') !== null
      };
    })()`);
    assert(
      `${viewport.id} · QA-13: ••• Más único con las 6 acciones contextuales`,
      moreState.hasDex
        && moreState.hasPlanogram
        && moreState.hasCash
        && moreState.hasUsage
        && moreState.hasSkip
        && moreState.hasEscalate
        && moreState.actionsCount === 6
        && moreState.shiftSheet === false
        && moreState.offlineSheet === false
        && moreState.text.includes('Acciones de la máquina'),
      formatDetails(moreState)
    );
    await assertSheetGeometry(surface, viewport, '[data-testid="restock-stop-more-sheet"]', 'Hoja ••• Más', 80);
    const moreTargetsList = await measureTargets(surface, ['[data-testid="restock-stop-more-sheet"] .vg-restock-sheet-action']);
    assertTargets(`${viewport.id} · Hoja ••• Más: acciones >= 48 px de alto`, moreTargetsList, 48, 44);
    await assertSurfaceClean(surface, viewport, 'Hoja ••• Más');
    await assertRnf05Motion(surface, viewport, '[data-testid="restock-stop-more-sheet"] .vg-restock-modal-sheet');

    await pressEscape(surface);
    const moreClosed = await waitGone(surface, '[data-testid="restock-stop-more-sheet"]');
    assert(`${viewport.id} · Escape cierra la hoja de consulta ••• Más`, moreClosed);
  }

  // ── Hoja Visita in situ (Opción A) ─────────────────────────────────────
  const visitOpened = await clickSelector(surface, '[data-testid="btn-route-start-visit"]');
  const visitReady = visitOpened === true
    && await waitFor(
      surface,
      `document.querySelector('[data-testid="modal-restock-visit"]') !== null
        && document.querySelectorAll('[data-testid="visit-slot"]').length === 3`,
      `${viewport.id} · Hoja Visita Opción A se abre con los 3 carriles del planograma`
    );

  if (visitReady) {
    await assertSheetGeometry(surface, viewport, '[data-testid="modal-restock-visit"]', 'Hoja Visita', 90);
    const visitHeader = await surface.evaluate(`(() => {
      const context = document.querySelector('[data-testid="visit-machine-context"]');
      const text = context ? context.textContent.split(' ').filter(Boolean).join(' ').trim() : '';
      return {
        text,
        startsWithSeparator: text.startsWith('·'),
        hasModel: text.includes('Jofemar Vision'),
        hasLocation: text.includes('Hospital del Mar')
      };
    })()`);
    assert(
      `${viewport.id} · H-48-UI-06: contexto de Visita incluye modelo y no muestra punto huérfano`,
      visitHeader.text.length > 0
        && visitHeader.startsWithSeparator === false
        && visitHeader.hasModel === true
        && visitHeader.hasLocation === true,
      formatDetails(visitHeader)
    );

    const visitA = await surface.evaluate(`(() => {
      const modal = document.querySelector('[data-testid="modal-restock-visit"]');
      const slots = [...modal.querySelectorAll('[data-testid="visit-slot"]')];
      const filterAll = modal.querySelector('[data-testid="btn-visit-filter-all"]');
      const filterAlerts = modal.querySelector('[data-testid="btn-visit-filter-alerts"]');
      const submit = modal.querySelector('[data-testid="btn-submit-visit"]');
      const temp = modal.querySelector('[data-testid="visit-cabin-temperature"]');
      const submitRect = submit ? submit.getBoundingClientRect() : null;
      return {
        slotsCount: slots.length,
        slotCodes: slots.map((slot) => slot.getAttribute('data-slot-code')),
        filterAllActive: filterAll ? filterAll.classList.contains('vg-btn-primary') : false,
        filterAllText: filterAll ? (filterAll.innerText || '').trim() : '',
        filterAlertsText: filterAlerts ? (filterAlerts.innerText || '').trim() : '',
        filterAlertsActive: filterAlerts ? filterAlerts.classList.contains('vg-btn-primary') : false,
        submitText: submit ? (submit.innerText || '').trim() : '',
        submitHeight: submitRect ? Number(submitRect.height.toFixed(1)) : 0,
        tempFontSize: temp ? parseFloat(getComputedStyle(temp).fontSize) : 0,
        dexButton: modal.querySelector('[data-testid="btn-open-dex-from-visit"]') !== null,
        closeButton: modal.querySelector('[data-testid="btn-close-visit"]') !== null
      };
    })()`);
    assert(
      `${viewport.id} · Q3: Visita arranca en Todos con 3 carriles y chip Con alerta / vacíos (2)`,
      visitA.slotsCount === 3
        && visitA.slotCodes.join('|') === '21|22|23'
        && visitA.filterAllActive === true
        && visitA.filterAllText === 'Todos'
        && visitA.filterAlertsText === 'Con alerta / vacíos (2)'
        && visitA.filterAlertsActive === false
        && visitA.submitText === 'Registrar visita'
        && visitA.submitHeight >= 48
        && visitA.dexButton === true
        && visitA.closeButton === true
        && (viewport.width >= 768 || visitA.tempFontSize >= 16),
      formatDetails(visitA)
    );
    await assertTabularElements(surface, viewport, 'Visita In Situ', [
      '[data-testid="modal-restock-visit"] .vg-num'
    ]);

    await clickSelector(surface, '[data-testid="btn-visit-filter-alerts"]');
    const alertsFiltered = await waitForCondition(
      surface,
      `document.querySelectorAll('[data-testid="visit-slot"]').length === 2
        && [...document.querySelectorAll('[data-testid="visit-slot"]')].map((slot) => slot.getAttribute('data-slot-code')).join('|') === '21|23'
        && document.querySelector('[data-testid="btn-visit-filter-alerts"]')?.classList.contains('vg-btn-primary') === true`,
      3000
    );
    assert(`${viewport.id} · Q3: filtro «Con alerta / vacíos» conserva solo los carriles 21 y 23`, alertsFiltered);

    await clickSelector(surface, '[data-testid="btn-visit-filter-all"]');
    const allRestored = await waitForCondition(
      surface,
      `document.querySelectorAll('[data-testid="visit-slot"]').length === 3
        && document.querySelector('[data-testid="btn-visit-filter-all"]')?.classList.contains('vg-btn-primary') === true`,
      3000
    );
    assert(`${viewport.id} · Q3: «Todos» restaura los 3 carriles sin perder datos`, allRestored);

    const visitFooterTargets = await measureTargets(surface, [
      '[data-testid="modal-restock-visit"] .vg-restock-modal-sheet__footer .vg-btn'
    ]);
    assertTargets(`${viewport.id} · Hoja Visita: pie pegado con CTA >= 48 px de alto`, visitFooterTargets, 48, 44);
    await assertSurfaceClean(surface, viewport, 'Hoja Visita');

    // Modal anidado sobre Visita + Escape LIFO (97 sobre 90).
    const escalateOpened = await clickSelector(surface, '[data-testid="btn-escalate-from-visit"]');
    const escalateReady = escalateOpened === true
      && await waitFor(
        surface,
        `document.querySelector('[data-testid="restocker-escalate-modal"]') !== null`,
        `${viewport.id} · Modal anidado «Escalar Avería al SAT» se abre sobre Visita`
      );

    if (escalateReady) {
      await assertSheetGeometry(surface, viewport, '[data-testid="restocker-escalate-modal"]', 'Modal Escalar SAT', 97);
      const nested = await surface.evaluate(`(() => ({
        visitZ: getComputedStyle(document.querySelector('[data-testid="modal-restock-visit"]')).zIndex,
        escalateZ: getComputedStyle(document.querySelector('[data-testid="restocker-escalate-modal"]')).zIndex,
        visitPresent: document.querySelector('[data-testid="modal-restock-visit"]') !== null
      }))()`);
      assert(
        `${viewport.id} · Pila LIFO: Escalar SAT (z-index 97) queda sobre Visita (z-index 90)`,
        nested.visitPresent === true
          && Number(nested.visitZ) === 90
          && Number(nested.escalateZ) === 97,
        formatDetails(nested)
      );

      await pressEscape(surface);
      const escalateClosed = await waitGone(surface, '[data-testid="restocker-escalate-modal"]');
      const visitStillOpen = await countSelector(surface, '[data-testid="modal-restock-visit"]');
      assert(
        `${viewport.id} · Escape LIFO: cierra solo Escalar SAT y mantiene Visita abierta debajo`,
        escalateClosed === true && visitStillOpen === 1,
        `escalateClosed=${escalateClosed} visitCount=${visitStillOpen}`
      );

      await pressEscape(surface);
      const visitClosedClean = await waitGone(surface, '[data-testid="modal-restock-visit"]');
      assert(`${viewport.id} · Escape cierra la Hoja Visita limpia tras vaciar la pila`, visitClosedClean);
    } else {
      await pressEscape(surface);
      await waitGone(surface, '[data-testid="modal-restock-visit"]');
    }
  }

  // Reabrir Visita para certificar el aborto térmico y el cierre explícito en 1 toque.
  const visitReopened = await clickSelector(surface, '[data-testid="btn-route-start-visit"]');
  const visitThermalReady = visitReopened === true
    && await waitFor(
      surface,
      `document.querySelector('[data-testid="modal-restock-visit"]') !== null
        && document.querySelectorAll('[data-testid="visit-slot"]').length === 3`,
      `${viewport.id} · Hoja Visita se reabre para la prueba térmica`
    );

  if (visitThermalReady) {
    await setInput(surface, '[data-testid="visit-cabin-temperature"]', '12');
    const breachReady = await waitFor(
      surface,
      `document.querySelector('[data-testid="visit-thermal-breach"]') !== null`,
      `${viewport.id} · Superar el techo sanitario (12 °C > 4 °C) muestra el banner térmico`
    );

    if (breachReady) {
      const thermal = await surface.evaluate(`(() => {
        const modal = document.querySelector('[data-testid="modal-restock-visit"]');
        const breach = modal.querySelector('[data-testid="visit-thermal-breach"]');
        const submit = modal.querySelector('[data-testid="btn-submit-visit"]');
        return {
          breachText: breach ? (breach.innerText || '').replace(/\\s+/g, ' ').trim() : '',
          submitText: submit ? (submit.innerText || '').trim() : '',
          sealCheckbox: modal.querySelector('[data-testid="visit-precautionary-seal"]') !== null,
          cashBlock: modal.querySelector('[data-testid="visit-cash-block"]') !== null,
          slotsCount: modal.querySelectorAll('[data-testid="visit-slot"]').length
        };
      })()`);
      assert(
        `${viewport.id} · Art. II/QA-10: copy humano «Aborto por rotura térmica (Art. II)», precinto obligatorio y CTA de aborto`,
        thermal.breachText.includes('Aborto por rotura térmica (Art. II)')
          && thermal.submitText === 'Abortar visita y precintar'
          && thermal.sealCheckbox === true
          && thermal.cashBlock === false
          && thermal.slotsCount === 0,
        formatDetails(thermal)
      );
      await assertSurfaceClean(surface, viewport, 'Visita · Aborto térmico');
    }

    await pressEscape(surface);
    await sleep(150);
    const dirtyStillOpen = await countSelector(surface, '[data-testid="modal-restock-visit"]');
    assert(
      `${viewport.id} · Q5: borrador sucio de Visita bloquea el cierre por Escape`,
      dirtyStillOpen === 1,
      `stillOpen=${dirtyStillOpen}`
    );

    await clickSelector(surface, '[data-testid="btn-close-visit"]');
    const closedByButton = await waitGone(surface, '[data-testid="modal-restock-visit"]');
    assert(`${viewport.id} · Q5: botón explícito Cerrar cierra Visita con borrador sucio en 1 toque`, closedByButton);
  }

  // ── Pestaña Furgoneta ──────────────────────────────────────────────────
  await clickSelector(surface, '[data-testid="restocker-tab-van"]');
  const vanReady = await waitFor(
    surface,
    `document.querySelector('[data-testid="restocker-tab-panel-van"]') !== null
      && getComputedStyle(document.querySelector('[data-testid="restocker-tab-panel-van"]')).display !== 'none'
      && document.querySelector('[data-testid="restocker-active-loading-order"]') !== null
      && document.querySelector('[data-testid="restocker-van-stock"]') !== null`,
    `${viewport.id} · Furgoneta muestra orden de carga despachada y stock FEFO`
  );

  if (vanReady) {
    const van = await surface.evaluate(`(() => {
      const panel = document.querySelector('[data-testid="restocker-tab-panel-van"]');
      const loading = panel.querySelector('[data-testid="restocker-active-loading-order"]');
      const stock = panel.querySelector('[data-testid="restocker-van-stock"]');
      const confirm = panel.querySelector('[data-testid="btn-confirm-loading-order"]');
      const confirmRect = confirm ? confirm.getBoundingClientRect() : null;
      const expiredAlert = stock ? stock.querySelector('[data-testid="restocker-van-stock-expired-alert"]') : null;
      const pageExpiredAlert = document.querySelector('[data-testid="restocker-route-expired-van-alert"]');
      const recall = document.querySelector('[data-testid="restocker-batch-recall-banner"]');
      const panels = document.querySelector('[data-testid="restocker-tab-panels"]');
      const r = recall ? recall.getBoundingClientRect() : null;
      const p = panels ? panels.getBoundingClientRect() : null;
      return {
        loadingText: loading ? (loading.innerText || '').replace(/\\s+/g, ' ').trim() : '',
        stockText: stock ? (stock.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 200) : '',
        confirmText: confirm ? (confirm.innerText || '').trim() : '',
        confirmHeight: confirmRect ? Number(confirmRect.height.toFixed(1)) : 0,
        expiredAlertVisible: Boolean(expiredAlert) && expiredAlert.getBoundingClientRect().height > 0,
        pageExpiredAlertVisible: Boolean(pageExpiredAlert) && pageExpiredAlert.getBoundingClientRect().height > 0,
        lotsCount: panel.querySelectorAll('[data-testid="restocker-van-stock-lot"]').length,
        recallVisible: Boolean(recall) && recall.getBoundingClientRect().height > 0 && r.bottom <= p.top + 1
      };
    })()`);
    assert(
      `${viewport.id} · K3/Furgoneta: orden PLO-2026-0501, confirmación 1-toque, lotes FEFO y alerta Art. II transversal oculta en Furgoneta`,
      van.loadingText.includes('PLO-2026-0501')
        && van.confirmText.includes('Confirmar Recepción en Furgoneta')
        && van.confirmHeight >= 48
        && van.stockText.includes('lotes caducados en la furgoneta')
        && van.expiredAlertVisible === true
        && van.pageExpiredAlertVisible === false
        && van.lotsCount === 2
        && van.recallVisible === true,
      formatDetails(van)
    );
    await assertTabularElements(surface, viewport, 'Furgoneta', [
      '[data-testid="restocker-active-loading-order"] .vg-num',
      '[data-testid="restocker-van-stock"] .vg-num',
      '[data-testid="restocker-tab-van"] .vg-badge'
    ]);
    await assertSurfaceClean(surface, viewport, 'Furgoneta');
  }

  // ── Pestaña L1 / Máquinas ──────────────────────────────────────────────
  await clickSelector(surface, '[data-testid="restocker-tab-l1"]');
  const l1Ready = await waitFor(
    surface,
    `document.querySelector('[data-testid="restocker-tab-panel-l1"]') !== null
      && getComputedStyle(document.querySelector('[data-testid="restocker-tab-panel-l1"]')).display !== 'none'
      && document.querySelector('[data-testid="restocker-l1-incident-card"]') !== null
      && document.querySelector('[data-testid="restocker-machines"]') !== null`,
    `${viewport.id} · L1 / Máquinas muestra avisos L1 y máquinas de zona`
  );

  if (l1Ready) {
    const l1 = await surface.evaluate(`(() => {
      const l1Section = document.querySelector('[data-testid="restocker-l1-incidents"]');
      const machinesSection = document.querySelector('[data-testid="restocker-machines"]');
      const card = document.querySelector('[data-testid="restocker-l1-incident-card"]');
      const recall = document.querySelector('[data-testid="restocker-batch-recall-banner"]');
      const expired = document.querySelector('[data-testid="restocker-route-expired-van-alert"]');
      const panels = document.querySelector('[data-testid="restocker-tab-panels"]');
      const rectOf = (el) => el ? el.getBoundingClientRect() : null;
      const r = rectOf(recall);
      const e = rectOf(expired);
      const p = rectOf(panels);
      return {
        l1Top: l1Section ? Number(l1Section.getBoundingClientRect().top.toFixed(1)) : null,
        machinesTop: machinesSection ? Number(machinesSection.getBoundingClientRect().top.toFixed(1)) : null,
        l1CardText: card ? (card.innerText || '').replace(/\\s+/g, ' ').trim() : '',
        machinesCount: document.querySelectorAll('[data-testid="restocker-machine-card"]').length,
        countBadge: (document.querySelector('[data-testid="restocker-machines-count"]')?.innerText || '').trim(),
        coincidence: document.querySelector('[data-testid="restocker-site-coincidence"]') !== null,
        bannersAbove: r && e && p && r.bottom <= p.top + 1 && e.bottom <= p.top + 1
      };
    })()`);
    assert(
      `${viewport.id} · L1 / Máquinas: L1 arriba, 4 máquinas, aviso INC-2026-0501 y banners Art. II encima`,
      l1.l1Top !== null
        && l1.machinesTop !== null
        && l1.l1Top < l1.machinesTop
        && l1.l1CardText.includes('INC-2026-0501')
        && l1.l1CardText.includes('Oficinas Centro')
        && l1.machinesCount === 4
        && l1.countBadge.includes('4 en zona')
        && l1.coincidence === true
        && l1.bannersAbove === true,
      formatDetails(l1)
    );
    await assertTabularElements(surface, viewport, 'L1 / Máquinas', [
      '[data-testid="restocker-machines"] .vg-num',
      '[data-testid="restocker-l1-incident-card"]'
    ]);
    await assertSurfaceClean(surface, viewport, 'L1 / Máquinas');
  }

  // ── Pestaña Más ────────────────────────────────────────────────────────
  await clickSelector(surface, '[data-testid="restocker-tab-more"]');
  const moreTabReady = await waitFor(
    surface,
    `document.querySelector('[data-testid="restocker-tab-panel-more"]') !== null
      && getComputedStyle(document.querySelector('[data-testid="restocker-tab-panel-more"]')).display !== 'none'
      && document.querySelector('[data-testid="restocker-cash-history"]') !== null
      && document.querySelector('[data-testid="restocker-recent-visits"]') !== null`,
    `${viewport.id} · Pestaña Más muestra hub offline, visitas recientes y bolsas precintadas`
  );

  if (moreTabReady) {
    const moreTab = await surface.evaluate(`(() => {
      const panel = document.querySelector('[data-testid="restocker-tab-panel-more"]');
      const recall = document.querySelector('[data-testid="restocker-batch-recall-banner"]');
      const expired = document.querySelector('[data-testid="restocker-route-expired-van-alert"]');
      const panels = document.querySelector('[data-testid="restocker-tab-panels"]');
      const rectOf = (el) => el ? el.getBoundingClientRect() : null;
      const r = rectOf(recall);
      const e = rectOf(expired);
      const p = rectOf(panels);
      return {
        hub: panel.querySelector('[data-testid="restocker-more-hub"]') !== null,
        offlineButton: panel.querySelector('[data-testid="btn-open-offline-sheet"]') !== null,
        hoursButton: panel.querySelector('[data-testid="btn-open-my-hours"]') !== null,
        shiftButton: panel.querySelector('[data-testid="btn-open-shift-sheet-from-more"]') !== null,
        quickGuide: panel.querySelector('[data-testid="link-restocker-quick-guide"]') !== null,
        zonePrimary: panel.querySelector('[data-testid="zone-badge-primary"]') !== null,
        zoneBackup: panel.querySelector('[data-testid="zone-badge-backup"]') !== null,
        recentVisits: panel.querySelectorAll('[data-testid="restocker-recent-visit-item"]').length,
        recentVisitCards: [...panel.querySelectorAll('[data-testid="restocker-recent-visit-item"]')].map((item) => {
          const itemRect = item.getBoundingClientRect();
          const title = item.querySelector('.vg-restock-visit-item__title');
          const meta = item.querySelector('.vg-restock-visit-item__meta');
          const badge = item.querySelector('.vg-restock-visit-item__status');
          const rectOf = (el) => el ? el.getBoundingClientRect() : null;
          const titleRect = rectOf(title);
          const metaRect = rectOf(meta);
          const badgeRect = rectOf(badge);
          const lineCount = (el) => {
            if (!el) return 0;
            const range = document.createRange();
            range.selectNodeContents(el);
            return [...range.getClientRects()].filter((rect) => rect.width > 1).length;
          };
          return {
            titleText: title ? (title.innerText || '').trim() : '',
            badgeText: badge ? (badge.innerText || '').trim() : '',
            titleWidth: titleRect ? Number(titleRect.width.toFixed(1)) : 0,
            metaWidth: metaRect ? Number(metaRect.width.toFixed(1)) : 0,
            titleLines: lineCount(title),
            metaLines: lineCount(meta),
            badgeFits: Boolean(itemRect && badgeRect)
              && badgeRect.left >= itemRect.left - 0.5
              && badgeRect.right <= itemRect.right + 0.5,
            badgeScrollWidth: badge ? badge.scrollWidth : 0,
            badgeClientWidth: badge ? badge.clientWidth : 0
          };
        }),
        cashItems: panel.querySelectorAll('[data-testid="restocker-cash-collection-item"]').length,
        cashText: (panel.querySelector('[data-testid="restocker-cash-history"]')?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 260),
        bannersAbove: r && e && p && r.bottom <= p.top + 1 && e.bottom <= p.top + 1
      };
    })()`);
    assert(
      `${viewport.id} · Más: hub, Mis Horas, guía A4, zonas, 2 visitas, 1 bolsa y banners Art. II encima`,
      moreTab.hub
        && moreTab.offlineButton
        && moreTab.hoursButton
        && moreTab.shiftButton
        && moreTab.quickGuide
        && moreTab.zonePrimary
        && moreTab.zoneBackup
        && moreTab.recentVisits === 2
        && moreTab.cashItems === 1
        && moreTab.cashText.includes('MCC-2026-0901')
        && moreTab.bannersAbove === true,
      formatDetails(moreTab)
    );
    assert(
      `${viewport.id} · H-48-UI-03: visitas recientes conservan ancho legible y el badge largo baja sin comprimir el título`,
      moreTab.recentVisitCards.length === 2
        && moreTab.recentVisitCards.every((card) => card.titleWidth >= 170
          && card.metaWidth >= 170
          && card.badgeFits === true
          && card.badgeScrollWidth <= card.badgeClientWidth + 1)
        && moreTab.recentVisitCards.some((card) => card.badgeText.includes('Abortada por rotura de cadena de frío')
          && card.titleText.includes('VEND-0701')
          && card.titleText.includes('MRV-2026-0002')
          && card.titleLines <= 2
          && card.metaLines <= 3),
      formatDetails(moreTab.recentVisitCards)
    );
    const hubTargets = await measureTargets(surface, [
      '[data-testid="restocker-more-hub"] button',
      '[data-testid="restocker-more-hub"] a'
    ]);
    assertTargets(`${viewport.id} · Más: accesos del hub >= 44 px`, hubTargets, 44, 44);
    await assertTabularElements(surface, viewport, 'Más y recibo opaco', [
      '[data-testid="restocker-cash-history"]',
      '[data-testid="restocker-recent-visits"]'
    ]);
    await assertSurfaceClean(surface, viewport, 'Más');

    // Hoja Offline unificada (desde la píldora de cabecera).
    const offlineOpened = await clickSelector(surface, '[data-testid="btn-restock-offline-pill"]');
    const offlineReady = offlineOpened === true
      && await waitFor(
        surface,
        `document.querySelector('[data-testid="restock-offline-sheet"]') !== null`,
        `${viewport.id} · Hoja Offline se abre desde la píldora de cabecera`
      );

    if (offlineReady) {
      const offlineState = await surface.evaluate(`(() => {
        const sheet = document.querySelector('[data-testid="restock-offline-sheet"]');
        const sync = sheet.querySelector('[data-testid="btn-sync-all-offline"]');
        const syncRect = sync ? sync.getBoundingClientRect() : null;
        return {
          rows: sheet.querySelectorAll('[data-testid^="offline-queue-row-"]').length,
          text: (sheet.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 320),
          syncText: sync ? (sync.innerText || '').trim() : '',
          syncHeight: syncRect ? Number(syncRect.height.toFixed(1)) : 0,
          otherSheets: document.querySelectorAll('[data-testid="restock-stop-more-sheet"], [data-testid="restock-shift-sheet"]').length
        };
      })()`);
      assert(
        `${viewport.id} · Q1: hoja Offline resume las 6 colas con «Sincronizar todo» y sin otro sheet simultáneo`,
        offlineState.rows === 6
          && offlineState.syncText.includes('Sincronizar todo')
          && offlineState.syncHeight >= 48
          && offlineState.otherSheets === 0
          && offlineState.text.includes('Sincronización sin conexión'),
        formatDetails(offlineState)
      );
      await assertSheetGeometry(surface, viewport, '[data-testid="restock-offline-sheet"]', 'Hoja Offline', 80);
      await assertSurfaceClean(surface, viewport, 'Hoja Offline');
      await pressEscape(surface);
      const offlineClosed = await waitGone(surface, '[data-testid="restock-offline-sheet"]');
      assert(`${viewport.id} · Escape cierra la hoja Offline`, offlineClosed);
    }

    // Hoja Turno y zonas (desde la píldora de cabecera).
    const shiftOpened = await clickSelector(surface, '[data-testid="btn-restock-shift-pill"]');
    const shiftReady = shiftOpened === true
      && await waitFor(
        surface,
        `document.querySelector('[data-testid="restock-shift-sheet"]') !== null
          && document.querySelector('[data-testid="restocker-shift-bar"]') !== null`,
        `${viewport.id} · Hoja Turno se abre con restocker-shift-bar`
      );

    if (shiftReady) {
      const shiftState = await surface.evaluate(`(() => {
        const sheet = document.querySelector('[data-testid="restock-shift-sheet"]');
        return {
          todaySummary: sheet.querySelector('[data-testid="restocker-today-summary"]') !== null,
          myHours: sheet.querySelector('[data-testid="btn-open-my-hours"]') !== null,
          pauseMeal: sheet.querySelector('[data-testid="btn-pause-meal"]') !== null,
          closeShift: sheet.querySelector('[data-testid="btn-close-shift"]') !== null,
          zonePrimary: sheet.querySelector('[data-testid="zone-badge-primary"]') !== null,
          zoneBackup: sheet.querySelector('[data-testid="zone-badge-backup"]') !== null,
          text: (sheet.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 320),
          otherSheets: document.querySelectorAll('[data-testid="restock-stop-more-sheet"], [data-testid="restock-offline-sheet"]').length
        };
      })()`);
      assert(
        `${viewport.id} · Hoja Turno aloja jornada, Mis Horas y zonas sin otro sheet simultáneo`,
        shiftState.todaySummary
          && shiftState.myHours
          && shiftState.pauseMeal
          && shiftState.closeShift
          && shiftState.zonePrimary
          && shiftState.zoneBackup
          && shiftState.otherSheets === 0
          && shiftState.text.includes('01h 30m'),
        formatDetails(shiftState)
      );
      await assertSheetGeometry(surface, viewport, '[data-testid="restock-shift-sheet"]', 'Hoja Turno', 80);
      const shiftTargets = await measureTargets(surface, [
        '[data-testid="restock-shift-sheet"] .vg-restock-modal-sheet__body .vg-btn'
      ]);
      if (viewport.width <= 640) {
        assertTargets(`${viewport.id} · Hoja Turno: botones >= 44 px de alto`, shiftTargets, 44, 44);
      }
      await assertSurfaceClean(surface, viewport, 'Hoja Turno');
      await pressEscape(surface);
      const shiftClosed = await waitGone(surface, '[data-testid="restock-shift-sheet"]');
      assert(`${viewport.id} · Escape cierra la hoja Turno`, shiftClosed);
    }
  }

  // ── Mapa de mi ruta (0 emojis UI, © OSM) ───────────────────────────────
  await clickSelector(surface, '[data-testid="restocker-tab-route"]');
  const backToRoute = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="restocker-tab-panel-route"]') !== null
      && getComputedStyle(document.querySelector('[data-testid="restocker-tab-panel-route"]')).display !== 'none'`,
    3000
  );
  if (backToRoute) {
    const mapOpened = await clickSelector(surface, '[data-testid="btn-open-restocker-route-map"]');
    const mapReady = mapOpened === true
      && await waitFor(
        surface,
        `document.querySelector('[data-testid="restocker-route-map-modal"]') !== null
          && document.querySelector('[data-testid="restocker-route-map-canvas"]') !== null`,
        `${viewport.id} · Mapa de mi ruta se abre con lienzo Web Mercator`
      );

    if (mapReady) {
      await sleep(100);
      await assertSheetGeometry(surface, viewport, '[data-testid="restocker-route-map-modal"]', 'Modal Mapa', 90);
      const mapState = await surface.evaluate(`(() => {
        const modal = document.querySelector('[data-testid="restocker-route-map-modal"]');
        const text = (modal.innerText || '').replace(/\\s+/g, ' ').trim();
        const badges = [...modal.querySelectorAll('.vg-badge')].map((badge) => (badge.innerText || '').trim());
        return {
          text: text.slice(0, 320),
          hasCopyright: text.includes('©') && text.includes('OpenStreetMap'),
          svgIcons: modal.querySelectorAll('svg.vg-icon').length,
          closeButton: modal.querySelector('[data-testid="btn-close-route-map"]') !== null,
          distanceBadge: badges.find((value) => value.endsWith(' km')) || null,
          hasDotDecimal: text.includes('6.4 km') || text.includes('1.2 km') || text.includes('2.1 km') || text.includes('3.1 km')
        };
      })()`);
      const mapEmoji = await measureEmoji(surface, '[data-testid="restocker-route-map-modal"]');
      assert(
        `${viewport.id} · QA-4/QA-11: Mapa con © legal OSM, iconos VgIcon y cero emojis UI`,
        mapState.hasCopyright
          && mapState.svgIcons > 0
          && mapState.closeButton === true
          && mapEmoji.count === 0,
        formatDetails({ ...mapState, emoji: mapEmoji })
      );
      assert(
        `${viewport.id} · H-48-UI-08: Mapa usa la misma distancia es-ES que la tarjeta de Ruta`,
        mapState.distanceBadge === route.distanceBadge
          && mapState.distanceBadge === '6,4 km'
          && mapState.text.includes('6,4 km')
          && mapState.hasDotDecimal === false,
        formatDetails(mapState)
      );
      await assertSurfaceClean(surface, viewport, 'Modal Mapa');
      await pressEscape(surface);
      const mapClosed = await waitGone(surface, '[data-testid="restocker-route-map-modal"]');
      assert(`${viewport.id} · Escape cierra el Mapa de mi ruta`, mapClosed);
    }
  }

  await surface.evaluate(`window.scrollTo(0, document.documentElement.scrollHeight + 200)`);
  await sleep(80);
  const footerState = await surface.evaluate(`(() => {
    const footer = document.querySelector('footer');
    const nav = document.querySelector('[data-testid="restocker-bottom-nav"]');
    const rectOf = (el) => el ? el.getBoundingClientRect() : null;
    const navRect = rectOf(nav);
    let textBottom = 0;
    if (footer) {
      const range = document.createRange();
      range.selectNodeContents(footer);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 1);
      textBottom = rects.length > 0 ? Math.max(...rects.map((rect) => rect.bottom)) : 0;
    }
    return {
      found: Boolean(footer),
      hasRestockerClass: footer ? footer.classList.contains('vg-app-footer--restocker') : false,
      paddingBottom: footer ? parseFloat(getComputedStyle(footer).paddingBottom) : 0,
      textBottom: Number(textBottom.toFixed(1)),
      navTop: navRect ? Number(navRect.top.toFixed(1)) : null,
      navPosition: nav ? getComputedStyle(nav).position : null
    };
  })()`);
  await surface.evaluate(`window.scrollTo(0, 0)`);
  assert(
    `${viewport.id} · H-48-UI-07: pie de página reserva la barra inferior fija y su texto no queda tapado`,
    footerState.found
      && footerState.hasRestockerClass === true
      && (viewport.width < 768
        ? footerState.navPosition === 'fixed'
          && footerState.paddingBottom >= 68
          && footerState.navTop !== null
          && footerState.textBottom <= footerState.navTop + 1
        : footerState.paddingBottom <= 16),
    formatDetails(footerState)
  );

  await assertNoJsErrors(surface, viewport, 'Main');
}

// ─────────────────────────────────────────────────────────────────────────
// 6. Ejecutar la matriz de viewports
// ─────────────────────────────────────────────────────────────────────────

try {
  for (const viewport of VIEWPORTS) {
    const mainSurface = await openSurface(viewport, '/harness.html?repo=1');
    try {
      await runMainSurface(mainSurface, viewport);
    } catch (error) {
      failures++;
      assert(`${viewport.id} · La certificación principal se interrumpió`, false, `${error?.message ?? error}`);
    } finally {
      await mainSurface.close();
    }

    if (viewport.width === 360) {
      for (const shiftValue of ['OFF_SHIFT', 'MEAL_BREAK']) {
        const shiftSurface = await openSurface(viewport, `/harness.html?repo=1&shift=${shiftValue}`);
        try {
          const shiftLoginReady = await waitFor(
            shiftSurface,
            `document.querySelector('[data-testid="restocker-login"]') !== null`,
            `${viewport.id} · ${shiftValue}: State A listo para login`,
            8000
          );
          if (shiftLoginReady) {
            await fillRestockerLogin(shiftSurface);
            const shiftReady = await waitForCondition(
              shiftSurface,
              `document.querySelector('[data-testid="restocker-header"]') !== null
                && document.querySelector('[data-testid="restocker-operator-code"]') !== null
                && document.querySelector('[data-testid="btn-restock-shift-pill"]') !== null`,
              12000
            );
            if (shiftReady) {
              await sleep(120);
              const shiftHeader = await shiftSurface.evaluate(`(() => {
                const header = document.querySelector('[data-testid="restocker-header"]');
                const identity = header ? header.querySelector('.vg-restock-header__identity') : null;
                const name = header ? header.querySelector('.vg-restock-header__name') : null;
                const codeLine = header ? header.querySelector('.vg-restock-header__code-line') : null;
                const codeLabel = header ? header.querySelector('.vg-restock-header__code-label') : null;
                const code = header ? header.querySelector('[data-testid="restocker-operator-code"]') : null;
                const actions = header ? header.querySelector('.vg-restock-header__actions') : null;
                const shift = header ? header.querySelector('[data-testid="btn-restock-shift-pill"]') : null;
                const rectOf = (el) => el ? el.getBoundingClientRect() : null;
                const headerRect = rectOf(header);
                const identityRect = rectOf(identity);
                const nameRect = rectOf(name);
                const codeLineRect = rectOf(codeLine);
                const codeLabelRect = rectOf(codeLabel);
                const codeRect = rectOf(code);
                const actionsRect = rectOf(actions);
                const nameStyle = name ? getComputedStyle(name) : null;
                return {
                  shiftText: shift ? (shift.innerText || '').trim() : '',
                  operatorCode: code ? (code.innerText || '').trim() : '',
                  headerHeight: headerRect ? Number(headerRect.height.toFixed(1)) : 0,
                  identityWidth: identityRect ? Number(identityRect.width.toFixed(1)) : 0,
                  codeFits: Boolean(headerRect && identityRect && nameRect && codeLineRect && codeLabelRect && codeRect)
                    && codeRect.left >= identityRect.left - 0.5
                    && codeRect.right <= identityRect.right + 0.5
                    && codeLineRect.right <= identityRect.right + 0.5
                    && codeLine.scrollWidth <= codeLine.clientWidth + 1
                    && codeLabel.scrollWidth <= codeLabel.clientWidth + 1,
                  nameEllipsis: Boolean(nameStyle && identityRect && nameRect)
                    && nameStyle.textOverflow === 'ellipsis'
                    && nameStyle.overflow === 'hidden'
                    && nameStyle.whiteSpace === 'nowrap'
                    && nameRect.right <= identityRect.right + 0.5,
                  actionsInsideHeader: Boolean(headerRect && actionsRect) && actionsRect.right <= headerRect.right + 0.5
                };
              })()`);
              assert(
                `${viewport.id} · H-48-UI-01 (${shiftValue}): REP-01 completo y nombre con elipsis en cabecera`,
                shiftHeader.operatorCode === 'REP-01'
                  && shiftHeader.codeFits
                  && shiftHeader.nameEllipsis
                  && shiftHeader.actionsInsideHeader
                  && shiftHeader.headerHeight >= 56
                  && shiftHeader.headerHeight <= 68
                  && (shiftValue === 'OFF_SHIFT' ? shiftHeader.shiftText.includes('Iniciar turno') : shiftHeader.shiftText.includes('01h')),
                formatDetails(shiftHeader)
              );
              await assertNoJsErrors(shiftSurface, viewport, `Cabecera ${shiftValue}`);
            } else {
              assert(`${viewport.id} · H-48-UI-01 (${shiftValue}): cabecera montada`, false, 'Timeout esperando State B.');
            }
          }
        } finally {
          await shiftSurface.close();
        }
      }
    }
  }
} catch (error) {
  failures++;
  console.log(`\n  [FAIL] La certificación se interrumpió: ${error?.message ?? error}`);
} finally {
  cdp?.close();
  browser.kill();

  await new Promise((resolveExit) => {
    const deadline = setTimeout(() => {
      try {
        process.kill(browser.pid, 'SIGKILL');
      } catch {
        // El proceso ya no existe.
      }
      resolveExit();
    }, 3000);

    browser.once('exit', () => {
      clearTimeout(deadline);
      resolveExit();
    });
  });

  server.close();

  try {
    rmSync(profileDirectory, { recursive: true, force: true });
  } catch {
    // Windows puede retener el perfil temporal; no altera la medición.
  }
}

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);

if (failures === 0) {
  console.log(' RESULTADO: 100% EN VERDE. REPONEDOR M48 CERTIFICADO EN 4 VIEWPORTS.');
  console.log('======================================================================\n');
  process.exit(0);
}

console.log(' RESULTADO: FALLO EN LA CERTIFICACIÓN VISUAL DEL REPONEDOR M48.');
console.log('======================================================================\n');
process.exit(1);
