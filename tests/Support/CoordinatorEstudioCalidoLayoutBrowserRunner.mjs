/**
 * VendGuard - Certificación visual y responsiva M44 «Estudio Cálido» (T-EC-07)
 *
 * Monta CoordinatorDashboardView con los estilos de producción en Chromium
 * headless real y mide la cáscara de Coordinación y la superficie de Triaje en
 * los cuatro viewports objetivo:
 *
 *   - 1440 x 900
 *   - 1280 x 720
 *   - 768 x 1024
 *   - 360 x 800
 *
 * Comprueba ausencia de desbordamiento horizontal, colapso de barra lateral
 * (240px <-> 68px), cajón móvil (< 1024px) con cierre por Escape, cierre manual
 * y selección de sección con retorno de foco, filtros KPI 1:1 y caída a 0 con
 * btn-clear-kpi-empty, banner sanitario Art. II en carmesí de alto contraste,
 * aviso inline polling-error-notice con reintento y coordinación offline,
 * margen derecho de chat de 88px en >= 900px, transiciones 150-200ms y
 * prefers-reduced-motion, hojas A4 @media print intactas sin fondo crema y
 * cero errores de consola. T-M45-09 amplía la certificación a las tres pestañas
 * Chart.js (render de canvas e instancias, cambio rápido sin excepciones),
 * Mapa Territorial, Analítica Repuestos, Auditoría, Preventivo, ficha integral
 * de incidencia, informe ejecutivo en @media print y guarda de cero emojis en
 * innerText del DOM.
 *
 * La suite no usa dobles de layout: el documento se sirve con los estilos de
 * producción, sin red externa (las fuentes remotas se neutralizan por
 * DevTools), y se inspeccionan los rectángulos reales. Si no hay navegador o
 * Node 22+, sale con código 2 para que el canal lo declare no ejecutable en
 * lugar de fingir un verde.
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
const HARNESS_PATH = join(PROJECT_ROOT, 'tests', 'frontend', 'coordinator_estudio_calido_layout_harness.html');

const VIEWPORTS = [
  { id: '1440x900', width: 1440, height: 900, columns: 4, drawer: false, gutter: true },
  { id: '1280x720', width: 1280, height: 720, columns: 4, drawer: false, gutter: true },
  { id: '768x1024', width: 768, height: 1024, columns: 2, drawer: true, gutter: false },
  { id: '360x800', width: 360, height: 800, columns: 1, drawer: true, gutter: false }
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

async function measureHeadingHierarchy(surface) {
  return surface.evaluate(`(() => {
    const clean = (value) => (value || '').replace(/\\s+/g, ' ').trim();
    const headings = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter((heading) => {
      const style = getComputedStyle(heading);
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
      if (Number(style.opacity) === 0) return false;
      if (heading.getClientRects().length === 0) return false;
      if (heading.closest('[aria-hidden="true"]') !== null) return false;
      return true;
    });
    const entries = headings.map((heading) => ({ level: Number(heading.tagName.slice(1)), text: clean(heading.textContent).slice(0, 80) }));
    const skipped = [];
    let previous = 0;
    for (const entry of entries) {
      if (previous === 0 && entry.level !== 1) skipped.push({ from: 0, to: entry.level, text: entry.text.slice(0, 40) });
      else if (previous !== 0 && entry.level > previous + 1) skipped.push({ from: previous, to: entry.level, text: entry.text.slice(0, 40) });
      previous = entry.level;
    }
    return { h1Count: entries.filter((entry) => entry.level === 1).length, entries, skipped };
  })()`);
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
  notExecutable('No se encontró Chrome, Edge ni Chromium. Define VENDGUARD_CHROME_PATH para certificar el layout M44.');
}

if (typeof WebSocket !== 'function') {
  notExecutable('Este Node no expone `WebSocket` global (requiere Node 22+), necesario para hablar con DevTools.');
}

// ─────────────────────────────────────────────────────────────────────────
// 2. Servidor de pruebas: componentes reales y estilos de producción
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

  if (url.pathname === '/harness.html' || url.pathname === '/coordinator_estudio_calido_layout_harness.html') {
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
console.log(' VENDGUARD · Certificación visual y responsiva M44 · Estudio Cálido (T-EC-07)');
console.log(` Navegador: ${browserPath}`);
console.log(' Viewports: 1440x900 · 1280x720 · 768x1024 · 360x800');
console.log(' Categoría: new_engine (canal propio, fuera de la batería hermética)');
console.log('======================================================================\n');

// ─────────────────────────────────────────────────────────────────────────
// 3. Lanzar Chromium y conectar por DevTools
// ─────────────────────────────────────────────────────────────────────────

const profileDirectory = mkdtempSync(join(tmpdir(), 'vendguard-m44-layout-'));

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

/** Cliente mínimo del protocolo DevTools: sesiones planas y eventos por sesión. */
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

const SIGNALS = Object.freeze({
  open: 'Abrir menú de navegación',
  close: 'Cerrar menú de navegación',
  collapse: 'Colapsar barra lateral',
  expand: 'Expandir barra lateral'
});

async function openSurface(cdp, viewport, path = '/harness.html') {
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
    const isOsmTile = requestUrl.startsWith('https://tile.openstreetmap.org/');
    const OSM_TILE_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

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
            body: OSM_TILE_PNG_BASE64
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
        { urlPattern: 'https://tile.openstreetmap.org/*' }
      ]
    });
  } catch {
    // Sin intercepción de fuentes la medición sigue siendo válida.
  }

  const isMobileViewport = viewport.width < 1024;
  await send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: isMobileViewport,
    screenWidth: viewport.width,
    screenHeight: viewport.height
  });

  try {
    await send('Emulation.setScrollbarsHidden', { hidden: true });
  } catch {
    // La barra también se oculta por CSS en el arnés; este ajuste es opcional.
  }

  await send('Page.navigate', { url: `${origin}${path}` });

  const deadline = Date.now() + 20000;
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
    throw new Error(`El arnés M44 no terminó de cargar. Estado: ${JSON.stringify(state)}`);
  }

  await sleep(120);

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

async function waitForCondition(surface, expression, timeoutMs = 6000) {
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

async function clickSelector(surface, selector) {
  return surface.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (element === null) return false;
    element.click();
    return true;
  })()`);
}

async function focusSelector(surface, selector) {
  return surface.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (element === null || typeof element.focus !== 'function') return false;
    element.focus();
    return document.activeElement === element;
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

async function pressTab(surface, shiftKey = false) {
  const modifiers = shiftKey ? 8 : 0;
  await surface.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Tab',
    code: 'Tab',
    windowsVirtualKeyCode: 9,
    nativeVirtualKeyCode: 9,
    modifiers
  });
  await surface.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Tab',
    code: 'Tab',
    windowsVirtualKeyCode: 9,
    nativeVirtualKeyCode: 9,
    modifiers
  });
}

async function measureAccessibleNames(surface, selectors) {
  return surface.evaluate(`(() => {
    const clean = (value) => String(value ?? '').replace(/\\s+/g, ' ').trim();
    const nameOf = (element) => {
      if (!element) return '';
      const aria = clean(element.getAttribute('aria-label'));
      if (aria !== '') return aria;
      const labelledBy = clean(element.getAttribute('aria-labelledby'));
      if (labelledBy !== '') {
        const parts = labelledBy.split(' ').map((id) => document.getElementById(id)).filter(Boolean)
          .map((node) => clean(node.innerText || node.textContent)).filter(Boolean);
        if (parts.length > 0) return parts.join(' ');
      }
      if (element.id) {
        const explicit = [...document.querySelectorAll('label')].find((label) => label.htmlFor === element.id);
        if (explicit) {
          const text = clean(explicit.innerText || explicit.textContent);
          if (text !== '') return text;
        }
      }
      const wrapping = element.closest('label');
      if (wrapping) {
        const text = clean(wrapping.innerText || wrapping.textContent);
        if (text !== '') return text;
      }
      return clean(element.getAttribute('title'));
    };
    return ${JSON.stringify(selectors)}.map((selector) => {
      const element = document.querySelector(selector);
      const rect = element ? element.getBoundingClientRect() : null;
      return {
        selector,
        found: element !== null,
        visible: rect !== null && rect.width > 0 && rect.height > 0,
        name: element ? nameOf(element) : '',
        ariaLabel: element ? element.getAttribute('aria-label') : null
      };
    });
  })()`);
}

async function measureDocument(surface) {
  return surface.evaluate(`(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const sidebar = document.querySelector('.vg-sidebar');
    const drawerClosed = viewportWidth < 1024
      && sidebar !== null
      && !sidebar.classList.contains('vg-sidebar--mobile-open');

    const insideClosedDrawer = (element) => drawerClosed && sidebar !== null && sidebar.contains(element);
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
        if (insideClosedDrawer(element)) return false;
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

async function measureElement(surface, selector) {
  return surface.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (element === null) {
      return { found: false };
    }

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
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      paddingRight: style.paddingRight,
      display: style.display,
      position: style.position,
      overflowX: style.overflowX,
      transitionDuration: style.transitionDuration,
      animationName: style.animationName
    };
  })()`);
}

function parseRgb(color) {
  const match = String(color).match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (match === null) {
    return null;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function hexOf(color) {
  const rgb = parseRgb(color);
  if (rgb === null) {
    return '';
  }
  return rgb.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('');
}

function relativeLuminance(color) {
  const rgb = parseRgb(color);
  if (rgb === null) {
    return null;
  }
  const channels = rgb.map((value) => {
    const normalized = value / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : Math.pow((normalized + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(foreground, background) {
  const left = relativeLuminance(foreground);
  const right = relativeLuminance(background);
  if (left === null || right === null) {
    return 0;
  }
  const brighter = Math.max(left, right);
  const darker = Math.min(left, right);
  return (brighter + 0.05) / (darker + 0.05);
}

function durationsMs(value) {
  return String(value)
    .split(',')
    .map((part) => {
      const token = part.trim();
      if (token.endsWith('ms')) {
        return Number.parseFloat(token);
      }
      if (token.endsWith('s')) {
        return Number.parseFloat(token) * 1000;
      }
      return Number.NaN;
    });
}

// ─────────────────────────────────────────────────────────────────────────
// 5. Hojas A4 @media print intactas sin fondo crema
// ─────────────────────────────────────────────────────────────────────────

function extractMediaPrintBlocks(css) {
  const blocks = [];
  const matcher = /@media\s+print\s*\{/g;
  let match;
  while ((match = matcher.exec(css)) !== null) {
    const open = css.indexOf('{', match.index);
    let depth = 0;
    let end = -1;
    for (let index = open; index < css.length; index++) {
      const character = css[index];
      if (character === '{') {
        depth++;
      } else if (character === '}') {
        depth--;
        if (depth === 0) {
          end = index + 1;
          break;
        }
      }
    }
    if (end !== -1) {
      blocks.push(css.slice(match.index, end));
      matcher.lastIndex = end;
    }
  }
  return blocks;
}

function checkPrintSheets() {
  const sheets = [
    ['qr-print.css', 'Hoja A4 de etiquetas QR'],
    ['metrics-print.css', 'Hoja A4 de métricas ejecutivas'],
    ['service-sheet.css', 'Hoja A4 de hoja de servicio']
  ];

  for (const [filename, label] of sheets) {
    const path = join(PUBLIC_ROOT, 'assets', 'css', filename);
    assert(`A4 · ${label} (${filename}) existe`, existsSync(path));
    if (!existsSync(path)) {
      continue;
    }

    const css = readFileSync(path, 'utf8');
    const blocks = extractMediaPrintBlocks(css);
    const printCss = blocks.join('\n');

    assert(
      `A4 · ${label} conserva @media print con @page size: A4`,
      blocks.length >= 1 && /@page\s*\{[^}]*size\s*:\s*A4\b[^}]*\}/i.test(printCss),
      formatDetails({ blocks: blocks.length })
    );

    const hasNoCream = !/#f8f7f5/i.test(printCss) && !/var\(\s*--color-canvas/i.test(printCss);
    const hasPaperBackground = /(background\s*:\s*transparent|background\s*:\s*none|background-color\s*:\s*(?:#fff(?:fff)?|white))/i.test(printCss);
    assert(
      `A4 · ${label} imprime sin fondo crema (transparente o blanco técnico)`,
      hasNoCream && hasPaperBackground,
      formatDetails({ hasNoCream, hasPaperBackground })
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 6. Comprobaciones por viewport
// ─────────────────────────────────────────────────────────────────────────

async function measureSidebar(surface) {
  return surface.evaluate(`(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    if (sidebar === null) {
      return { found: false };
    }

    const trigger = document.querySelector('.vg-topbar [aria-controls="coord-sidebar"]');
    const closeButton = sidebar.querySelector('[aria-label="Cerrar menú de navegación"]');
    const backdrop = document.querySelector('.vg-sidebar-backdrop');
    const heading = document.querySelector('.vg-coord-content > h1');
    const active = document.activeElement;
    const labels = [...sidebar.querySelectorAll('.vg-sidebar-item__label')];
    const brandText = sidebar.querySelector('.vg-sidebar__brand-text');
    const nav = sidebar.querySelector('.vg-sidebar__nav');
    const navWrap = sidebar.querySelector('.vg-sidebar__nav-wrap');
    const navItems = [...sidebar.querySelectorAll('.vg-sidebar-item')];
    const lastNavItem = navItems[navItems.length - 1];
    const navRect = nav ? nav.getBoundingClientRect() : null;
    const lastNavRect = lastNavItem ? lastNavItem.getBoundingClientRect() : null;
    const navFade = navWrap ? getComputedStyle(navWrap, '::after') : null;
    const rect = sidebar.getBoundingClientRect();
    const triggerStyle = trigger ? getComputedStyle(trigger) : null;
    const backdropStyle = backdrop ? getComputedStyle(backdrop) : null;
    const backdropRect = backdrop ? backdrop.getBoundingClientRect() : null;

    return {
      found: true,
      left: Number(rect.left.toFixed(1)),
      right: Number(rect.right.toFixed(1)),
      width: Number(rect.width.toFixed(1)),
      top: Number(rect.top.toFixed(1)),
      bottom: Number(rect.bottom.toFixed(1)),
      collapsed: sidebar.classList.contains('vg-sidebar--collapsed'),
      mobileOpen: sidebar.classList.contains('vg-sidebar--mobile-open'),
      position: getComputedStyle(sidebar).position,
      labelsTotal: labels.length,
      labelsVisible: labels.filter((label) => getComputedStyle(label).display !== 'none').length,
      brandText: brandText ? {
        clientWidth: brandText.clientWidth,
        scrollWidth: brandText.scrollWidth,
        display: getComputedStyle(brandText).display
      } : null,
      nav: nav ? {
        scrollHeight: nav.scrollHeight,
        clientHeight: nav.clientHeight,
        lastItemVisible: navRect !== null && lastNavRect !== null
          ? lastNavRect.bottom <= navRect.bottom + 0.5
          : false,
        fadeOpacity: navFade ? navFade.opacity : null
      } : null,
      triggerFound: trigger !== null,
      triggerDisplay: triggerStyle ? triggerStyle.display : null,
      triggerExpanded: trigger ? trigger.getAttribute('aria-expanded') : null,
      triggerControls: trigger ? trigger.getAttribute('aria-controls') : null,
      sidebarId: sidebar.id,
      closeButtonFound: closeButton !== null,
      backdropFound: backdrop !== null,
      backdropDisplay: backdropStyle ? backdropStyle.display : null,
      backdropCoverage: backdropRect ? {
        left: Number(backdropRect.left.toFixed(1)),
        top: Number(backdropRect.top.toFixed(1)),
        right: Number(backdropRect.right.toFixed(1)),
        bottom: Number(backdropRect.bottom.toFixed(1))
      } : null,
      sidebarTabIndex: sidebar.getAttribute('tabindex'),
      activeIsSidebarPanel: active !== null && active === sidebar,
      activeIsTrigger: active !== null && active === trigger,
      activeIsHeading: active !== null && active === heading,
      activeIsSidebarItem: active !== null && sidebar.contains(active),
      activeTag: active ? active.tagName : null,
      activeTestId: active ? active.getAttribute('data-testid') : null,
      activeLabel: active ? active.getAttribute('aria-label') : null,
      activeText: active ? (active.textContent ?? '').trim().slice(0, 80) : null,
      headingText: heading ? (heading.textContent ?? '').trim() : null,
      storage: (() => {
        try {
          return localStorage.getItem('vendguard.coord.sidebarCollapsed');
        } catch {
          return 'unavailable';
        }
      })()
    };
  })()`);
}

async function runTopbarChecks(surface, viewport) {
  const compact = viewport.width <= 640;
  const state = await surface.evaluate(`(() => {
    const topbar = document.querySelector('.vg-topbar');
    const actions = document.querySelector('.vg-topbar__actions');
    const select = document.querySelector('[data-testid="profile-view-select"]');
    const hint = document.querySelector('[data-testid="topbar-actions-scroll-hint"]');
    if (!topbar || !actions || !select || !hint) return { found: false };

    const topbarRect = topbar.getBoundingClientRect();
    const actionsRect = actions.getBoundingClientRect();
    const actionsStyle = getComputedStyle(actions);
    const hintStyle = getComputedStyle(hint);
    const selectStyle = getComputedStyle(select);
    const hintRect = hint.getBoundingClientRect();
    const previousMaxWidth = select.style.maxWidth;
    select.style.maxWidth = 'none';
    const naturalSelectWidth = select.getBoundingClientRect().width;
    select.style.maxWidth = previousMaxWidth;
    const maxScroll = Math.max(0, actions.scrollWidth - actions.clientWidth);
    actions.scrollLeft = actions.scrollWidth;
    const scrolledLeft = actions.scrollLeft;
    const selectRect = select.getBoundingClientRect();
    const result = {
      found: true,
      hintDisplay: hintStyle.display,
      hintText: (hint.textContent || '').replace(/\\s+/g, ' ').trim(),
      actionsOverflowX: actionsStyle.overflowX,
      actionsFlexWrap: actionsStyle.flexWrap,
      maxScroll,
      scrolledLeft,
      actionsLeft: Number(actionsRect.left.toFixed(1)),
      actionsRight: Number(actionsRect.right.toFixed(1)),
      selectLeft: Number(selectRect.left.toFixed(1)),
      selectRight: Number(selectRect.right.toFixed(1)),
      selectWidth: Number(selectRect.width.toFixed(1)),
      naturalSelectWidth: Number(naturalSelectWidth.toFixed(1)),
      selectMaxWidth: selectStyle.maxWidth,
      selectScrollWidth: select.scrollWidth,
      selectClientWidth: select.clientWidth,
      topbarLeft: Number(topbarRect.left.toFixed(1)),
      topbarRight: Number(topbarRect.right.toFixed(1)),
      topbarBottom: Number(topbarRect.bottom.toFixed(1)),
      hintLeft: Number(hintRect.left.toFixed(1)),
      hintRight: Number(hintRect.right.toFixed(1)),
      hintTop: Number(hintRect.top.toFixed(1)),
      hintBottom: Number(hintRect.bottom.toFixed(1)),
      hintHeight: Number(hintRect.height.toFixed(1)),
      viewportWidth: document.documentElement.clientWidth
    };
    actions.scrollLeft = 0;
    return result;
  })()`);

  if (compact) {
    assert(
      `Topbar · ${viewport.id} muestra una indicación visible de desplazamiento horizontal`,
      state.found === true
        && state.hintDisplay !== 'none'
        && state.hintHeight > 0
        && state.hintText.includes('Desliza horizontalmente')
        && state.hintLeft >= -0.5
        && state.hintRight <= state.viewportWidth + 0.5
        && state.hintBottom <= state.topbarBottom + 0.5
        && state.actionsOverflowX === 'auto'
        && state.actionsFlexWrap === 'nowrap'
        && state.maxScroll > 0,
      formatDetails(state)
    );
    assert(
      `Topbar · ${viewport.id} el selector de perfil completo cabe dentro del carrusel y del viewport`,
      state.found === true
        && state.scrolledLeft > 0
        && state.selectWidth >= state.naturalSelectWidth - 0.5
        && state.selectScrollWidth <= state.selectClientWidth + 1
        && state.selectLeft >= state.actionsLeft - 0.5
        && state.selectRight <= state.actionsRight - 8
        && state.selectRight <= state.viewportWidth + 0.5
        && state.topbarLeft >= -0.5
        && state.topbarRight <= state.viewportWidth + 0.5,
      formatDetails(state)
    );
  } else {
    assert(
      `Topbar · ${viewport.id} sin carrusel móvil: indicación oculta y selector contenido`,
      state.found === true
        && state.hintDisplay === 'none'
        && state.actionsOverflowX !== 'auto'
        && state.actionsOverflowX !== 'scroll'
        && state.selectLeft >= state.actionsLeft - 0.5
        && state.selectRight <= state.actionsRight + 0.5
        && state.topbarLeft >= -0.5
        && state.topbarRight <= state.viewportWidth + 0.5,
      formatDetails(state)
    );
  }
}

async function runBannerChecks(surface, viewport) {
  const banner = await surface.evaluate(`(() => {
    const element = document.querySelector('.vg-sla-alert-banner');
    if (element === null) {
      return { found: false };
    }

    const strong = element.querySelector('strong');
    const span = [...element.querySelectorAll('span')]
      .find((candidate) => (candidate.textContent ?? '').includes('Averías críticas de frío'));
    const button = element.querySelector('button');
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const styleOf = (node) => {
      if (!node) return null;
      const computed = getComputedStyle(node);
      return { color: computed.color, backgroundColor: computed.backgroundColor, fontSize: computed.fontSize };
    };

    return {
      found: true,
      left: Number(rect.left.toFixed(1)),
      right: Number(rect.right.toFixed(1)),
      width: Number(rect.width.toFixed(1)),
      backgroundColor: style.backgroundColor,
      borderTopColor: style.borderTopColor,
      borderTopWidth: style.borderTopWidth,
      animationName: style.animationName,
      iconCount: element.querySelectorAll('svg').length,
      strongText: strong ? (strong.textContent ?? '').trim() : '',
      strongStyle: styleOf(strong),
      spanText: span ? (span.textContent ?? '').trim() : '',
      spanStyle: styleOf(span),
      buttonText: button ? (button.textContent ?? '').trim() : '',
      buttonStyle: styleOf(button)
    };
  })()`);

  assert(
    `Banner · ${viewport.id} muestra el banner sanitario Art. II con icono SVG y botón`,
    banner.found === true
      && banner.iconCount >= 1
      && banner.strongText.includes('ALERTA CRÍTICA DE SLA')
      && banner.buttonText.includes('Ver incidencias en riesgo SLA')
      && banner.left >= -0.5
      && banner.right <= viewport.width + 0.5,
    formatDetails(banner)
  );

  assert(
    `Banner · ${viewport.id} usa rosa arcilla y carmesí de alto contraste (#fceceb / #c95b54 / #8c2d27)`,
    banner.found === true
      && hexOf(banner.backgroundColor) === 'fceceb'
      && hexOf(banner.borderTopColor) === 'c95b54'
      && banner.strongStyle !== null
      && hexOf(banner.strongStyle.color) === '8c2d27'
      && banner.spanStyle !== null
      && hexOf(banner.spanStyle.color) === '8c2d27',
    formatDetails({
      backgroundColor: hexOf(banner.backgroundColor),
      borderTopColor: hexOf(banner.borderTopColor),
      strongColor: banner.strongStyle ? hexOf(banner.strongStyle.color) : null,
      spanColor: banner.spanStyle ? hexOf(banner.spanStyle.color) : null
    })
  );

  const strongContrast = banner.found === true ? contrastRatio(banner.strongStyle.color, banner.backgroundColor) : 0;
  const spanContrast = banner.found === true ? contrastRatio(banner.spanStyle.color, banner.backgroundColor) : 0;
  const buttonContrast = banner.found === true && banner.buttonStyle !== null
    ? contrastRatio(banner.buttonStyle.color, banner.buttonStyle.backgroundColor)
    : 0;
  assert(
    `Banner · ${viewport.id} supera contraste WCAG AA (>= 4,5:1) en texto y botón`,
    strongContrast >= 4.5 && spanContrast >= 4.5 && buttonContrast >= 4.5,
    formatDetails({
      strongContrast: Number(strongContrast.toFixed(2)),
      spanContrast: Number(spanContrast.toFixed(2)),
      buttonContrast: Number(buttonContrast.toFixed(2))
    })
  );
}

async function runTableChecks(surface, viewport) {
  const tableState = await surface.evaluate(`(() => {
    const table = document.querySelector('.vg-triage-table');
    const scroll = document.querySelector('.vg-triage-table-scroll');
    const card = document.querySelector('.vg-triage-table-card');
    if (table === null || scroll === null || card === null) {
      return { found: false };
    }

    const scrollRect = scroll.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const scrollStyle = getComputedStyle(scroll);
    const cardStyle = getComputedStyle(card);
    const maxScrollable = Math.max(0, scroll.scrollWidth - scroll.clientWidth);
    scroll.scrollLeft = scroll.scrollWidth;
    const appliedScrollLeft = scroll.scrollLeft;

    return {
      found: true,
      card: {
        left: Number(cardRect.left.toFixed(1)),
        right: Number(cardRect.right.toFixed(1)),
        width: Number(cardRect.width.toFixed(1)),
        paddingRight: cardStyle.paddingRight
      },
      scroll: {
        left: Number(scrollRect.left.toFixed(1)),
        right: Number(scrollRect.right.toFixed(1)),
        width: Number(scrollRect.width.toFixed(1)),
        clientWidth: scroll.clientWidth,
        scrollWidth: scroll.scrollWidth,
        overflowX: scrollStyle.overflowX,
        maxScrollable,
        appliedScrollLeft
      },
      rows: document.querySelectorAll('tr.vg-incident-row').length
    };
  })()`);

  assert(
    `Tabla · ${viewport.id} contiene la tabla en su scroller con overflow horizontal interno`,
    tableState.found === true
      && tableState.scroll.overflowX === 'auto'
      && tableState.card.left >= -0.5
      && tableState.card.right <= viewport.width + 0.5
      && tableState.scroll.left >= -0.5
      && tableState.scroll.right <= viewport.width + 0.5
      && tableState.scroll.width > 0
      && tableState.rows === 4,
    formatDetails(tableState)
  );

  const expectedPadding = viewport.gutter ? '88px' : '0px';
  assert(
    `Tabla · ${viewport.id} margen derecho de chat ${viewport.gutter ? '88px (>= 900px)' : 'sin reserva (< 900px)'}`,
    tableState.found === true && tableState.card.paddingRight === expectedPadding,
    formatDetails({ paddingRight: tableState.found ? tableState.card.paddingRight : null, expectedPadding })
  );

  const scrolledDocument = await measureDocument(surface);
  assert(
    `Tabla · ${viewport.id} al desplazar la tabla al máximo no desborda el documento`,
    scrolledDocument.documentScrollWidth <= scrolledDocument.clientWidth
      && scrolledDocument.bodyScrollWidth <= scrolledDocument.clientWidth
      && scrolledDocument.offenders.length === 0,
    formatDetails(scrolledDocument)
  );
}

async function runKpiChecks(surface, viewport) {
  const baseline = await surface.evaluate(`(() => {
    const grid = document.querySelector('[data-testid="triage-kpi-grid"]');
    const cards = [...document.querySelectorAll('[data-testid="triage-kpi-grid"] .vg-btn.vg-kpi-card')];
    return {
      gridFound: grid !== null,
      columns: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter((part) => part.trim() !== '').length : 0,
      cards: cards.map((card) => ({
        testid: card.getAttribute('data-testid'),
        value: Number((card.querySelector('.vg-kpi-card__value')?.textContent ?? '').trim()),
        pressed: card.getAttribute('aria-pressed'),
        disabled: card.disabled
      })),
      rows: document.querySelectorAll('tr.vg-incident-row').length
    };
  })()`);

  const expectedByTestId = {
    'kpi-filter-active': 4,
    'kpi-filter-critical-food': 2,
    'kpi-filter-unassigned': 2,
    'kpi-filter-pending-parts': 1
  };

  assert(
    `KPI · ${viewport.id} muestra 4 tarjetas .vg-btn.vg-kpi-card con cifras 1:1 (4/2/2/1)`,
    baseline.gridFound === true
      && baseline.cards.length === 4
      && baseline.cards.every((card) => expectedByTestId[card.testid] === card.value)
      && baseline.rows === 4,
    formatDetails(baseline)
  );

  assert(
    `KPI · ${viewport.id} rejilla responsiva de ${viewport.columns} columna(s)`,
    baseline.columns === viewport.columns,
    formatDetails({ columns: baseline.columns, expected: viewport.columns })
  );

  const cases = [
    { testid: 'kpi-filter-active', rows: 4, ids: [1, 2, 3, 4] },
    { testid: 'kpi-filter-critical-food', rows: 2, ids: [1, 4] },
    { testid: 'kpi-filter-unassigned', rows: 2, ids: [1, 2] },
    { testid: 'kpi-filter-pending-parts', rows: 1, ids: [2] }
  ];

  for (const kpiCase of cases) {
    const selector = `[data-testid="${kpiCase.testid}"]`;
    const clicked = await clickSelector(surface, selector);
    const activated = await waitForCondition(surface, `(() => {
      const card = document.querySelector(${JSON.stringify(selector)});
      return card !== null
        && card.getAttribute('aria-pressed') === 'true'
        && document.querySelectorAll('tr.vg-incident-row').length === ${kpiCase.rows};
    })()`);

    const activatedState = await surface.evaluate(`(() => {
      const cards = [...document.querySelectorAll('[data-testid="triage-kpi-grid"] .vg-btn.vg-kpi-card')];
      return {
        pressed: cards.map((card) => ({ testid: card.getAttribute('data-testid'), pressed: card.getAttribute('aria-pressed') })),
        ids: [...document.querySelectorAll('tr.vg-incident-row')].map((row) => Number(row.getAttribute('data-incident-id')))
      };
    })()`);

    assert(
      `KPI · ${viewport.id} ${kpiCase.testid} filtra 1:1 (${kpiCase.rows} fila(s) y excluye las demás tarjetas)`,
      clicked === true
        && activated === true
        && JSON.stringify(activatedState.ids) === JSON.stringify(kpiCase.ids)
        && activatedState.pressed.filter((card) => card.pressed === 'true').length === 1
        && activatedState.pressed.find((card) => card.testid === kpiCase.testid)?.pressed === 'true',
      formatDetails({ clicked, activated, activatedState })
    );

    await clickSelector(surface, selector);
    const deactivated = await waitForCondition(surface, `(() => {
      const card = document.querySelector(${JSON.stringify(selector)});
      return card !== null
        && card.getAttribute('aria-pressed') === 'false'
        && document.querySelectorAll('tr.vg-incident-row').length === 4;
    })()`);
    assert(
      `KPI · ${viewport.id} ${kpiCase.testid} se desactiva al pulsar de nuevo`,
      deactivated === true
    );
  }

  const unassignedSelector = '[data-testid="kpi-filter-unassigned"]';
  await clickSelector(surface, unassignedSelector);
  await waitForCondition(surface, `(() => {
    const card = document.querySelector(${JSON.stringify(unassignedSelector)});
    return card !== null
      && card.getAttribute('aria-pressed') === 'true'
      && document.querySelectorAll('tr.vg-incident-row').length === 2;
  })()`);

  await surface.evaluate(`(async () => {
    const kept = window.__vm.incidents.filter((incident) => [3, 4].includes(Number(incident.id)));
    await window.__harness.setIncidents(kept);
  })()`);

  const emptyReady = await waitForCondition(surface, `(() => {
    const card = document.querySelector(${JSON.stringify(unassignedSelector)});
    const button = document.querySelector('[data-testid="btn-clear-kpi-empty"]');
    return card !== null
      && card.getAttribute('aria-pressed') === 'true'
      && card.disabled === false
      && Number((card.querySelector('.vg-kpi-card__value')?.textContent ?? '').trim()) === 0
      && button !== null
      && document.querySelectorAll('tr.vg-incident-row').length === 0;
  })()`);

  const emptyState = await surface.evaluate(`(() => {
    const card = document.querySelector(${JSON.stringify(unassignedSelector)});
    const button = document.querySelector('[data-testid="btn-clear-kpi-empty"]');
    const row = document.querySelector('.vg-triage-table tbody tr');
    return {
      pressed: card ? card.getAttribute('aria-pressed') : null,
      disabled: card ? card.disabled : null,
      value: card ? Number((card.querySelector('.vg-kpi-card__value')?.textContent ?? '').trim()) : null,
      buttonText: button ? (button.textContent ?? '').trim() : null,
      emptyText: row ? (row.textContent ?? '').replace(/\\s+/g, ' ').trim() : null,
      rows: document.querySelectorAll('tr.vg-incident-row').length
    };
  })()`);

  assert(
    `KPI · ${viewport.id} tarjeta activa que cae a 0 sigue activa y ofrece btn-clear-kpi-empty`,
    emptyReady === true
      && emptyState.pressed === 'true'
      && emptyState.disabled === false
      && emptyState.value === 0
      && emptyState.rows === 0
      && emptyState.buttonText === 'Ver todos los avisos'
      && new RegExp('No hay incidencias activas en Sin Asignar').test(emptyState.emptyText ?? ''),
    formatDetails(emptyState)
  );

  const emptyDocument = await measureDocument(surface);
  assert(
    `KPI · ${viewport.id} estado vacío del KPI sin desbordamiento horizontal`,
    emptyDocument.documentScrollWidth <= emptyDocument.clientWidth
      && emptyDocument.bodyScrollWidth <= emptyDocument.clientWidth
      && emptyDocument.offenders.length === 0,
    formatDetails(emptyDocument)
  );

  await clickSelector(surface, '[data-testid="btn-clear-kpi-empty"]');
  const cleared = await waitForCondition(surface, `(() => {
    const card = document.querySelector(${JSON.stringify(unassignedSelector)});
    return card !== null
      && card.getAttribute('aria-pressed') === 'false'
      && document.querySelector('[data-testid="btn-clear-kpi-empty"]') === null
      && document.querySelectorAll('tr.vg-incident-row').length === 2;
  })()`);

  assert(
    `KPI · ${viewport.id} btn-clear-kpi-empty devuelve todos los avisos disponibles`,
    cleared === true
  );

  await surface.evaluate('window.__harness.restoreInitial()');
  const restored = await waitForCondition(surface, `(() => {
    const card = document.querySelector(${JSON.stringify(unassignedSelector)});
    return card !== null
      && card.getAttribute('aria-pressed') === 'false'
      && Number((card.querySelector('.vg-kpi-card__value')?.textContent ?? '').trim()) === 2
      && document.querySelectorAll('tr.vg-incident-row').length === 4;
  })()`);
  assert(
    `KPI · ${viewport.id} datos restaurados antes de las pruebas de sondeo`,
    restored === true
  );
}

async function runPollingChecks(surface, viewport) {
  await surface.evaluate('window.__harness.failNextRequest()');
  await clickSelector(surface, '[data-testid="btn-refresh-incidents"]');

  const shown = await waitForCondition(surface, `(() => {
    const notice = document.querySelector('[data-testid="polling-error-notice"]');
    const vm = window.__vm;
    return notice !== null
      && vm !== undefined
      && vm.incidentsError !== ''
      && vm.isLoading === false;
  })()`);

  const noticeState = await surface.evaluate(`(() => {
    const notice = document.querySelector('[data-testid="polling-error-notice"]');
    if (notice === null) {
      return { found: false };
    }

    const retry = notice.querySelector('[data-testid="btn-retry-polling"]');
    const rect = notice.getBoundingClientRect();
    return {
      found: true,
      role: notice.getAttribute('role'),
      text: (notice.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      retryFound: retry !== null,
      retryText: retry ? (retry.textContent ?? '').trim() : '',
      rect: {
        left: Number(rect.left.toFixed(1)),
        right: Number(rect.right.toFixed(1)),
        width: Number(rect.width.toFixed(1))
      },
      rows: document.querySelectorAll('tr.vg-incident-row').length,
      kpiValues: [...document.querySelectorAll('[data-testid="triage-kpi-grid"] .vg-kpi-card__value')]
        .map((element) => Number((element.textContent ?? '').trim()))
    };
  })()`);

  assert(
    `Sondeo · ${viewport.id} fallo inline muestra polling-error-notice con última actualización y Reintentar`,
    shown === true
      && noticeState.found === true
      && noticeState.role === 'alert'
      && noticeState.retryFound === true
      && noticeState.retryText.includes('Reintentar')
      && noticeState.text.includes('Error simulado de red al cargar la bandeja de averías.')
      && /Última actualización correcta:\s*\d{2}:\d{2}/.test(noticeState.text)
      && noticeState.rows === 4
      && JSON.stringify(noticeState.kpiValues) === JSON.stringify([4, 2, 2, 1])
      && noticeState.rect.left >= -0.5
      && noticeState.rect.right <= viewport.width + 0.5,
    formatDetails(noticeState)
  );

  const failureDocument = await measureDocument(surface);
  assert(
    `Sondeo · ${viewport.id} aviso inline sin desbordamiento horizontal y conserva tabla y KPIs`,
    failureDocument.documentScrollWidth <= failureDocument.clientWidth
      && failureDocument.bodyScrollWidth <= failureDocument.clientWidth
      && failureDocument.offenders.length === 0,
    formatDetails(failureDocument)
  );

  const retryClicked = await clickSelector(surface, '[data-testid="btn-retry-polling"]');
  const recovered = await waitForCondition(surface, `(() => {
    const vm = window.__vm;
    return vm !== undefined
      && vm.incidentsError === ''
      && vm.isLoading === false
      && document.querySelector('[data-testid="polling-error-notice"]') === null
      && document.querySelectorAll('tr.vg-incident-row').length === 4;
  })()`);

  assert(
    `Sondeo · ${viewport.id} Reintentar recarga y retira polling-error-notice`,
    retryClicked === true && recovered === true
  );

  if (viewport.id === '360x800') {
    await surface.evaluate('window.__harness.setOnline(false); window.__harness.failNextRequest();');
    await clickSelector(surface, '[data-testid="btn-refresh-incidents"]');

    const offlineFailed = await waitForCondition(surface, `(() => {
      const vm = window.__vm;
      return vm !== undefined && vm.incidentsError !== '' && vm.isLoading === false;
    })()`);

    const offlineState = await surface.evaluate(`(() => ({
      noticePresent: document.querySelector('[data-testid="polling-error-notice"]') !== null,
      rows: document.querySelectorAll('tr.vg-incident-row').length,
      online: navigator.onLine !== false
    }))()`);

    assert(
      `Sondeo · ${viewport.id} sin conexión no duplica el aviso inline y conserva filas`,
      offlineFailed === true
        && offlineState.noticePresent === false
        && offlineState.rows === 4
        && offlineState.online === false,
      formatDetails(offlineState)
    );

    const offlineRecovered = await surface.evaluate(`(async () => {
      window.__harness.setOnline(true);
      await window.__harness.recoverAfterOffline();
      const vm = window.__vm;
      return vm.incidentsError === ''
        && document.querySelector('[data-testid="polling-error-notice"]') === null
        && document.querySelectorAll('tr.vg-incident-row').length === 4;
    })()`);

    assert(
      `Sondeo · ${viewport.id} al recuperar conexión y recargar vuelve la bandeja limpia`,
      offlineRecovered === true
    );
  }
}

async function runDesktopSidebarChecks(surface, viewport) {
  const initial = await measureSidebar(surface);
  assert(
    `Sidebar · ${viewport.id} expandida a 240px y disparador móvil oculto`,
    initial.found === true
      && Math.abs(initial.width - 240) <= 0.6
      && initial.collapsed === false
      && initial.labelsVisible > 0
      && initial.triggerFound === true
      && initial.triggerDisplay === 'none'
      && initial.position === 'sticky',
    formatDetails(initial)
  );

  const brandComplete = initial.brandText !== null
    && initial.brandText.display !== 'none'
    && initial.brandText.scrollWidth <= initial.brandText.clientWidth + 1;
  const navAllVisible = initial.nav !== null
    && initial.nav.lastItemVisible === true
    && initial.nav.scrollHeight <= initial.nav.clientHeight + 1;
  const navHasScrollHint = initial.nav !== null
    && initial.nav.scrollHeight > initial.nav.clientHeight
    && initial.nav.fadeOpacity === '1';
  assert(
    `Sidebar · ${viewport.id} marca completa y navegación inferior visible o con pista de scroll`,
    brandComplete && (viewport.height >= 900 ? navAllVisible : navHasScrollHint),
    formatDetails({ brandText: initial.brandText, nav: initial.nav })
  );

  const hoverProbe = await surface.evaluate(`(() => {
    const items = [...document.querySelectorAll('.vg-btn.vg-sidebar-item')];
    const active = items.find((item) => item.classList.contains('is-active') || item.getAttribute('aria-current') === 'page');
    const other = items.find((item) => item !== active && !item.disabled && (() => {
      const rect = item.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight && rect.width > 0;
    })());
    if (!active || !other) return null;
    const rect = other.getBoundingClientRect();
    const styleOf = (element) => {
      const style = getComputedStyle(element);
      return {
        background: style.backgroundColor,
        border: style.borderTopColor,
        weight: style.fontWeight
      };
    };
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      active: styleOf(active),
      target: styleOf(other),
      activeLabel: (active.innerText || '').replace(/\\s+/g, ' ').trim(),
      targetLabel: (other.innerText || '').replace(/\\s+/g, ' ').trim()
    };
  })()`);
  if (hoverProbe !== null) {
    await surface.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: Math.round(hoverProbe.x),
      y: Math.round(hoverProbe.y)
    });
    await sleep(260);
  }
  const hoverState = await surface.evaluate(`(() => {
    const active = [...document.querySelectorAll('.vg-btn.vg-sidebar-item')].find((item) => item.classList.contains('is-active') || item.getAttribute('aria-current') === 'page');
    const hovered = document.querySelector('.vg-btn.vg-sidebar-item:hover');
    if (!active || !hovered) return null;
    const styleOf = (element) => {
      const style = getComputedStyle(element);
      return {
        background: style.backgroundColor,
        border: style.borderTopColor,
        weight: style.fontWeight
      };
    };
    return { active: styleOf(active), hovered: styleOf(hovered), hoveredIsActive: hovered === active };
  })()`);
  await surface.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
  assert(
    `Sidebar · ${viewport.id} H-50-QA-11 hover distinguible del ítem activo (fondo y borde propios)`,
    hoverProbe !== null
      && hoverState !== null
      && hoverState.hoveredIsActive === false
      && hoverState.active.background === hoverProbe.active.background
      && hoverState.hovered.background === 'rgb(235, 240, 246)'
      && hoverState.hovered.border === 'rgb(198, 211, 227)'
      && hoverState.hovered.background !== hoverState.active.background
      && hoverState.hovered.border !== hoverState.active.border,
    formatDetails({ hoverProbe, hoverState })
  );

  const transitionState = await surface.evaluate(`(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    const kpi = document.querySelector('.vg-btn.vg-kpi-card');
    const item = document.querySelector('.vg-btn.vg-sidebar-item');
    return {
      sidebar: sidebar ? getComputedStyle(sidebar).transitionDuration : null,
      kpi: kpi ? getComputedStyle(kpi).transitionDuration : null,
      item: item ? getComputedStyle(item).transitionDuration : null
    };
  })()`);

  const allDurations = [
    ...durationsMs(transitionState.sidebar ?? ''),
    ...durationsMs(transitionState.kpi ?? ''),
    ...durationsMs(transitionState.item ?? '')
  ];
  assert(
    `Movimiento · ${viewport.id} transiciones interactivas acotadas a 150-200ms`,
    allDurations.length > 0
      && allDurations.every((duration) => Number.isFinite(duration) && duration >= 150 && duration <= 200),
    formatDetails({ transitionState, allDurations })
  );

  await surface.send('Emulation.setEmulatedMedia', {
    media: '',
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
  });
  const reducedMotion = await surface.evaluate(`(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    const kpi = document.querySelector('.vg-btn.vg-kpi-card');
    const item = document.querySelector('.vg-btn.vg-sidebar-item');
    const banner = document.querySelector('.vg-sla-alert-banner');
    return {
      sidebar: sidebar ? getComputedStyle(sidebar).transitionDuration : null,
      kpi: kpi ? getComputedStyle(kpi).transitionDuration : null,
      item: item ? getComputedStyle(item).transitionDuration : null,
      animationName: banner ? getComputedStyle(banner).animationName : null
    };
  })()`);
  const reducedDurations = [
    ...durationsMs(reducedMotion.sidebar ?? ''),
    ...durationsMs(reducedMotion.kpi ?? ''),
    ...durationsMs(reducedMotion.item ?? '')
  ];
  assert(
    `Movimiento · ${viewport.id} prefers-reduced-motion desactiva transiciones y animaciones`,
    reducedDurations.length > 0
      && reducedDurations.every((duration) => duration === 0)
      && reducedMotion.animationName === 'none',
    formatDetails(reducedMotion)
  );
  await surface.send('Emulation.setEmulatedMedia', { media: '', features: [] });

  const collapseClicked = await clickSelector(surface, `.vg-sidebar__footer button[aria-label="${SIGNALS.collapse}"]`);
  const collapsedReady = await waitForCondition(surface, `(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    return sidebar !== null
      && sidebar.classList.contains('vg-sidebar--collapsed')
      && sidebar.getBoundingClientRect().width <= 68.5;
  })()`, 2500);

  const collapsed = await measureSidebar(surface);
  const collapsedDocument = await measureDocument(surface);
  assert(
    `Sidebar · ${viewport.id} colapsa a rail de 68px, oculta etiquetas y persiste preferencia`,
    collapseClicked === true
      && collapsedReady === true
      && collapsed.collapsed === true
      && Math.abs(collapsed.width - 68) <= 0.6
      && collapsed.labelsVisible === 0
      && collapsed.storage === 'true'
      && collapsedDocument.documentScrollWidth <= collapsedDocument.clientWidth
      && collapsedDocument.bodyScrollWidth <= collapsedDocument.clientWidth
      && collapsedDocument.offenders.length === 0,
    formatDetails({ collapsed, collapsedDocument })
  );

  const expandClicked = await clickSelector(surface, `.vg-sidebar__footer button[aria-label="${SIGNALS.expand}"]`);
  const expandedReady = await waitForCondition(surface, `(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    return sidebar !== null
      && !sidebar.classList.contains('vg-sidebar--collapsed')
      && sidebar.getBoundingClientRect().width >= 239.5;
  })()`, 2500);

  const expanded = await measureSidebar(surface);
  const expandedDocument = await measureDocument(surface);
  assert(
    `Sidebar · ${viewport.id} se expande de nuevo a 240px sin desbordamiento`,
    expandClicked === true
      && expandedReady === true
      && expanded.collapsed === false
      && Math.abs(expanded.width - 240) <= 0.6
      && expanded.labelsVisible > 0
      && expanded.storage === 'false'
      && expandedDocument.documentScrollWidth <= expandedDocument.clientWidth
      && expandedDocument.bodyScrollWidth <= expandedDocument.clientWidth
      && expandedDocument.offenders.length === 0,
    formatDetails({ expanded, expandedDocument })
  );
}

async function runDrawerChecks(surface, viewport) {
  const triggerSelector = `.vg-topbar [aria-controls="coord-sidebar"]`;
  const closeSelector = `.vg-sidebar [aria-label="${SIGNALS.close}"]`;

  const initial = await measureSidebar(surface);
  assert(
    `Cajón · ${viewport.id} barra lateral oculta como cajón y disparador accesible en topbar`,
    initial.found === true
      && initial.mobileOpen === false
      && initial.right <= 0.5
      && initial.labelsVisible > 0
      && initial.triggerFound === true
      && initial.triggerDisplay !== 'none'
      && initial.triggerExpanded === 'false'
      && initial.triggerControls === initial.sidebarId
      && initial.closeButtonFound === true
      && initial.backdropFound === false,
    formatDetails(initial)
  );

  await clickSelector(surface, triggerSelector);
  const opened = await waitForCondition(surface, `(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    const trigger = document.querySelector(${JSON.stringify(triggerSelector)});
    return sidebar !== null
      && sidebar.classList.contains('vg-sidebar--mobile-open')
      && trigger !== null
      && trigger.getAttribute('aria-expanded') === 'true';
  })()`);
  await sleep(260);

  const openState = await measureSidebar(surface);
  const openDocument = await measureDocument(surface);
  assert(
    `Cajón · ${viewport.id} abre superpuesto con fondo atenuado y sin desbordamiento`,
    opened === true
      && openState.mobileOpen === true
      && openState.left >= -0.5
      && openState.right <= viewport.width + 0.5
      && openState.width > 0
      && openState.triggerExpanded === 'true'
      && openState.backdropFound === true
      && openState.backdropDisplay === 'block'
      && openState.backdropCoverage !== null
      && openState.backdropCoverage.left <= 0.5
      && openState.backdropCoverage.top <= 0.5
      && openState.backdropCoverage.right >= viewport.width - 0.5
      && openState.backdropCoverage.bottom >= viewport.height - 0.5
      && openState.brandText !== null
      && openState.brandText.scrollWidth <= openState.brandText.clientWidth + 1
      && openDocument.documentScrollWidth <= openDocument.clientWidth
      && openDocument.bodyScrollWidth <= openDocument.clientWidth
      && openDocument.offenders.length === 0,
    formatDetails({ openState, openDocument })
  );

  const panelFocused = await waitForCondition(surface, `(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    return sidebar !== null && document.activeElement === sidebar;
  })()`);
  const openFocus = await measureSidebar(surface);
  await pressTab(surface);
  const firstAfterTab = await waitForCondition(surface, `(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    const close = document.querySelector(${JSON.stringify(closeSelector)});
    return sidebar !== null && close !== null && document.activeElement === close && sidebar.contains(close);
  })()`);
  const afterTab = await measureSidebar(surface);
  assert(
    `Cajón · ${viewport.id} al abrir mueve el foco al panel y Tab entra al primer control`,
    panelFocused === true
      && openFocus.activeIsSidebarPanel === true
      && openFocus.sidebarTabIndex === '-1'
      && firstAfterTab === true
      && afterTab.activeIsSidebarItem === true
      && afterTab.activeLabel === SIGNALS.close,
    formatDetails({ panelFocused, openFocus, firstAfterTab, afterTab })
  );

  const logoutSelector = '.vg-sidebar [aria-label="Cerrar sesión"]';
  await focusSelector(surface, logoutSelector);
  await pressTab(surface);
  const wrappedForward = await waitForCondition(surface, `(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    const close = document.querySelector(${JSON.stringify(closeSelector)});
    return sidebar !== null && close !== null && document.activeElement === close;
  })()`);
  const forwardState = await measureSidebar(surface);
  await focusSelector(surface, closeSelector);
  await pressTab(surface, true);
  const wrappedBackward = await waitForCondition(surface, `(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    const logout = document.querySelector(${JSON.stringify(logoutSelector)});
    return sidebar !== null && logout !== null && document.activeElement === logout;
  })()`);
  const backwardState = await measureSidebar(surface);
  assert(
    `Cajón · ${viewport.id} atrapa el foco dentro del panel con Tab y Shift+Tab`,
    forwardState.activeIsSidebarItem === true
      && wrappedForward === true
      && forwardState.activeLabel === SIGNALS.close
      && backwardState.activeIsSidebarItem === true
      && wrappedBackward === true
      && backwardState.activeLabel === 'Cerrar sesión',
    formatDetails({ wrappedForward, forwardState, wrappedBackward, backwardState })
  );

  const focusedItem = await focusSelector(surface, '[data-testid="tab-incidents"]');
  const beforeEscape = await measureSidebar(surface);
  await pressEscape(surface);
  const closedByEscape = await waitForCondition(surface, `(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    const trigger = document.querySelector(${JSON.stringify(triggerSelector)});
    return sidebar !== null
      && !sidebar.classList.contains('vg-sidebar--mobile-open')
      && trigger !== null
      && trigger.getAttribute('aria-expanded') === 'false';
  })()`);
  await sleep(260);

  const afterEscape = await measureSidebar(surface);
  const escapeDocument = await measureDocument(surface);
  assert(
    `Cajón · ${viewport.id} Escape cierra y devuelve el foco al disparador`,
    focusedItem === true
      && beforeEscape.activeIsSidebarItem === true
      && closedByEscape === true
      && afterEscape.mobileOpen === false
      && afterEscape.activeIsTrigger === true
      && afterEscape.backdropFound === false
      && afterEscape.right <= 0.5
      && escapeDocument.documentScrollWidth <= escapeDocument.clientWidth
      && escapeDocument.bodyScrollWidth <= escapeDocument.clientWidth
      && escapeDocument.offenders.length === 0,
    formatDetails({ beforeEscape, afterEscape, escapeDocument })
  );

  await clickSelector(surface, triggerSelector);
  const reopenedForManual = await waitForCondition(surface, `(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    const trigger = document.querySelector(${JSON.stringify(triggerSelector)});
    return sidebar !== null
      && sidebar.classList.contains('vg-sidebar--mobile-open')
      && trigger !== null
      && trigger.getAttribute('aria-expanded') === 'true';
  })()`);
  await sleep(260);
  const focusedClose = await focusSelector(surface, closeSelector);
  await clickSelector(surface, closeSelector);
  const closedManually = await waitForCondition(surface, `(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    const trigger = document.querySelector(${JSON.stringify(triggerSelector)});
    return sidebar !== null
      && !sidebar.classList.contains('vg-sidebar--mobile-open')
      && trigger !== null
      && trigger.getAttribute('aria-expanded') === 'false';
  })()`);
  await sleep(260);
  const afterManual = await measureSidebar(surface);
  assert(
    `Cajón · ${viewport.id} cierre manual devuelve el foco al disparador`,
    reopenedForManual === true
      && focusedClose === true
      && closedManually === true
      && afterManual.activeIsTrigger === true
      && afterManual.backdropFound === false
      && afterManual.right <= 0.5,
    formatDetails({ focusedClose, afterManual })
  );

  await clickSelector(surface, triggerSelector);
  const reopenedForSelection = await waitForCondition(surface, `(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    return sidebar !== null && sidebar.classList.contains('vg-sidebar--mobile-open');
  })()`);
  await sleep(260);
  await clickSelector(surface, '[data-testid="tab-incidents"]');
  const selected = await waitForCondition(surface, `(() => {
    const sidebar = document.querySelector('.vg-sidebar');
    const heading = document.querySelector('.vg-coord-content > h1');
    return sidebar !== null
      && !sidebar.classList.contains('vg-sidebar--mobile-open')
      && heading !== null
      && document.activeElement === heading;
  })()`);
  await sleep(260);
  const afterSelection = await measureSidebar(surface);
  const selectionDocument = await measureDocument(surface);
  const selectionSnapshot = await surface.evaluate('window.__harness.snapshot()');
  assert(
    `Cajón · ${viewport.id} seleccionar sección cierra el cajón y enfoca el encabezado principal`,
    reopenedForSelection === true
      && selected === true
      && afterSelection.mobileOpen === false
      && afterSelection.activeIsHeading === true
      && afterSelection.backdropFound === false
      && afterSelection.right <= 0.5
      && (afterSelection.headingText ?? '').includes('Triaje y Avisos')
      && selectionSnapshot.activeTab === 'incidents'
      && selectionDocument.documentScrollWidth <= selectionDocument.clientWidth
      && selectionDocument.bodyScrollWidth <= selectionDocument.clientWidth
      && selectionDocument.offenders.length === 0,
    formatDetails({ afterSelection, selectionSnapshot, selectionDocument })
  );
}

async function measureEmoji(surface) {
  return surface.evaluate(`(() => {
    const pattern = /[\\p{Extended_Pictographic}★✕✓✗✘]/gu;
    const text = document.body.innerText ?? '';
    const matches = text.match(pattern) ?? [];
    const unique = [...new Set(matches)];
    const samples = unique.map((glyph) => {
      const index = text.indexOf(glyph);
      return {
        glyph,
        codePoint: 'U+' + glyph.codePointAt(0).toString(16).toUpperCase(),
        context: text.slice(Math.max(0, index - 24), index + 24).replace(/\\s+/g, ' ')
      };
    });
    return { count: matches.length, unique, samples };
  })()`);
}

async function assertSurfaceClean(surface, viewport, label) {
  const emoji = await measureEmoji(surface);
  assert(
    `${viewport.id} · ${label} sin emojis en innerText del DOM`,
    emoji.count === 0,
    formatDetails(emoji)
  );

  const documentState = await measureDocument(surface);
  assert(
    `${viewport.id} · ${label} sin overflow horizontal`,
    documentState.documentScrollWidth <= documentState.clientWidth
      && documentState.bodyScrollWidth <= documentState.clientWidth
      && documentState.offenders.length === 0,
    formatDetails(documentState)
  );
}

async function selectSidebarTab(surface, viewport, tab, testid) {
  if (viewport.drawer) {
    const trigger = '.vg-topbar [aria-controls="coord-sidebar"]';
    await clickSelector(surface, trigger);
    await waitForCondition(surface, `(() => {
      const sidebar = document.querySelector('.vg-sidebar');
      return sidebar !== null && sidebar.classList.contains('vg-sidebar--mobile-open');
    })()`);
    await sleep(260);
  }

  const clicked = await clickSelector(surface, `[data-testid="${testid}"]`);
  const active = await waitForCondition(surface, `window.__vm !== undefined && window.__vm.activeTab === ${JSON.stringify(tab)}`);
  await sleep(260);
  return clicked === true && active === true;
}

async function clickButtonByText(surface, text, scopeSelector = 'body') {
  return surface.evaluate(`(() => {
    const scope = document.querySelector(${JSON.stringify(scopeSelector)});
    if (scope === null) return false;
    const target = [...scope.querySelectorAll('button')].find((button) =>
      (button.textContent ?? '').replace(/\\s+/g, ' ').trim().includes(${JSON.stringify(text)})
    );
    if (!target) return false;
    target.click();
    return true;
  })()`);
}

async function measureCharts(surface, rootSelector) {
  return surface.evaluate(`(() => {
    const root = document.querySelector(${JSON.stringify(rootSelector)});
    if (root === null) {
      return { found: false, canvases: 0, instances: 0 };
    }
    const canvases = [...root.querySelectorAll('canvas')];
    const instances = typeof window.Chart === 'function'
      ? canvases.filter((canvas) => window.Chart.getChart(canvas) !== undefined).length
      : 0;
    return { found: true, canvases: canvases.length, instances };
  })()`);
}

async function runChartChecks(surface, viewport) {
  const metricsSelected = await selectSidebarTab(surface, viewport, 'metrics', 'tab-metrics');
  const metricsReady = await waitForCondition(surface, `document.querySelector('.vg-coordinator-metrics-view') !== null`);
  assert(
    `Chart.js · ${viewport.id} abre Métricas y BI`,
    metricsSelected === true && metricsReady === true
  );

  const periodSetCustom = await surface.evaluate(`(() => {
    const select = document.getElementById('coordinator-metrics-period');
    if (!select) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(select, 'custom');
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return select.value === 'custom';
  })()`);
  const customDatesReady = await waitForCondition(surface, `document.querySelectorAll('.vg-metrics-toolbar input[type="date"]').length === 2`);
  const periodControls = await measureAccessibleNames(surface, [
    '#coordinator-metrics-period',
    'input[aria-label="Fecha inicial del rango personalizado"]',
    'input[aria-label="Fecha final del rango personalizado"]'
  ]);
  assert(
    `Métricas · ${viewport.id} H-50-QA-09 selector de periodo y rango personalizado con nombre accesible`,
    periodSetCustom === true
      && customDatesReady === true
      && periodControls.length === 3
      && periodControls.every((control) => control.found === true && control.visible === true && control.name !== '')
      && periodControls[0].name === 'Período:'
      && periodControls[1].name === 'Fecha inicial del rango personalizado'
      && periodControls[2].name === 'Fecha final del rango personalizado',
    formatDetails({ periodSetCustom, customDatesReady, periodControls })
  );
  const metricsChrome = await surface.evaluate(`(() => {
    const select = document.getElementById('coordinator-metrics-period');
    const dates = [...document.querySelectorAll('.vg-metrics-toolbar input[type="date"]')];
    const buttons = [...document.querySelectorAll('.vg-metrics-toolbar .vg-action-group .vg-btn')];
    const toolbar = document.querySelector('.vg-metrics-toolbar');
    const selectStyle = select ? getComputedStyle(select) : null;
    return {
      selectBorder: selectStyle ? selectStyle.borderTopColor : '',
      selectRadius: selectStyle ? parseFloat(selectStyle.borderTopLeftRadius) : 0,
      dateBorders: dates.map((input) => getComputedStyle(input).borderTopColor),
      toolbarOverflow: toolbar ? toolbar.scrollWidth > toolbar.clientWidth + 1 : true,
      buttons: buttons.map((button) => {
        const rect = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        return {
          text: (button.textContent || '').trim(),
          top: Math.round(rect.top),
          height: Math.round(rect.height),
          radius: parseFloat(style.borderTopLeftRadius),
          icons: button.querySelectorAll('svg').length
        };
      })
    };
  })()`);
  const metricsSelectContrast = contrastRatio(metricsChrome.selectBorder, 'rgb(255, 255, 255)');
  const metricsDateContrasts = metricsChrome.dateBorders.map((color) => contrastRatio(color, 'rgb(255, 255, 255)'));
  const metricsButtonsAligned = viewport.width <= 767
    ? metricsChrome.buttons.length === 2
    : metricsChrome.buttons.length === 2
      && Math.abs(metricsChrome.buttons[0].top - metricsChrome.buttons[1].top) <= 1;
  assert(
    `Métricas · ${viewport.id} H-50-QA-10 periodo y rango con borde tokenizado (>= 3:1) y botones alineados con icono`,
    metricsChrome.selectRadius >= 6
      && metricsSelectContrast >= 3
      && metricsDateContrasts.every((ratio) => ratio >= 3)
      && metricsChrome.toolbarOverflow === false
      && metricsButtonsAligned
      && metricsChrome.buttons.every((button) => button.icons >= 1 && button.radius >= 6 && button.height === metricsChrome.buttons[0].height),
    formatDetails({ metricsChrome, metricsSelectContrast: Number(metricsSelectContrast.toFixed(2)), metricsDateContrasts })
  );
  await surface.evaluate(`(() => {
    const select = document.getElementById('coordinator-metrics-period');
    if (!select) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(select, 'last_30_days');
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await sleep(60);

  const restockingClicked = await clickSelector(surface, '[data-testid="tab-restocking-bi"]');
  const restockingReady = await waitForCondition(surface, `(() => {
    const root = document.querySelector('[data-testid="restocking-bi-tab"]');
    if (root === null) return false;
    const canvases = [...root.querySelectorAll('canvas')];
    return canvases.length >= 2
      && typeof window.Chart === 'function'
      && canvases.every((canvas) => window.Chart.getChart(canvas) !== undefined);
  })()`, 8000);
  const restockingCharts = await measureCharts(surface, '[data-testid="restocking-bi-tab"]');
  assert(
    `Chart.js · ${viewport.id} Reposición renderiza canvas con instancia Chart.js`,
    restockingClicked === true
      && restockingReady === true
      && restockingCharts.canvases > 0
      && restockingCharts.instances === restockingCharts.canvases,
    formatDetails(restockingCharts)
  );
  await assertSurfaceClean(surface, viewport, 'Reposición');

  const unitClicked = await clickSelector(surface, '[data-testid="tab-unit-economics-bi"]');
  const unitReady = await waitForCondition(surface, `(() => {
    const root = document.querySelector('[data-testid="unit-economics-bi-tab"]');
    if (root === null) return false;
    const canvases = [...root.querySelectorAll('canvas')];
    return canvases.length >= 2
      && typeof window.Chart === 'function'
      && canvases.every((canvas) => window.Chart.getChart(canvas) !== undefined);
  })()`, 8000);
  const unitCharts = await measureCharts(surface, '[data-testid="unit-economics-bi-tab"]');
  assert(
    `Chart.js · ${viewport.id} Rentabilidad renderiza canvas con instancia Chart.js`,
    unitClicked === true
      && unitReady === true
      && unitCharts.canvases > 0
      && unitCharts.instances === unitCharts.canvases,
    formatDetails(unitCharts)
  );
  await assertSurfaceClean(surface, viewport, 'Rentabilidad');

  const exceptionsBefore = surface.exceptions.length;
  await clickSelector(surface, '[data-testid="tab-restocking-bi"]');
  await sleep(30);
  await clickSelector(surface, '[data-testid="tab-unit-economics-bi"]');
  await sleep(30);
  await clickSelector(surface, '[data-testid="tab-restocking-bi"]');
  await sleep(30);
  await clickSelector(surface, '[data-testid="tab-unit-economics-bi"]');
  const rapidReady = await waitForCondition(surface, `(() => {
    const root = document.querySelector('[data-testid="unit-economics-bi-tab"]');
    if (root === null) return false;
    const canvases = [...root.querySelectorAll('canvas')];
    return canvases.length >= 2
      && typeof window.Chart === 'function'
      && canvases.every((canvas) => window.Chart.getChart(canvas) !== undefined);
  })()`, 8000);
  const rapidCharts = await measureCharts(surface, '[data-testid="unit-economics-bi-tab"]');
  assert(
    `Chart.js · ${viewport.id} cambio rápido entre pestañas sin excepciones`,
    rapidReady === true
      && rapidCharts.canvases > 0
      && surface.exceptions.length === exceptionsBefore,
    formatDetails({ rapidCharts, exceptions: surface.exceptions.slice(exceptionsBefore) })
  );

  const paretoSelected = await selectSidebarTab(surface, viewport, 'pareto-causas', 'tab-pareto-causas');
  const paretoReady = await waitForCondition(surface, `(() => {
    const root = document.querySelector('[data-testid="coordinator-root-cause-pareto-tab"]');
    if (root === null) return false;
    const canvas = root.querySelector('canvas[data-testid="pareto-chart"]');
    return canvas !== null
      && typeof window.Chart === 'function'
      && window.Chart.getChart(canvas) !== undefined;
  })()`, 8000);
  const paretoCharts = await measureCharts(surface, '[data-testid="coordinator-root-cause-pareto-tab"]');
  assert(
    `Chart.js · ${viewport.id} Pareto renderiza canvas con instancia Chart.js`,
    paretoSelected === true
      && paretoReady === true
      && paretoCharts.canvases > 0
      && paretoCharts.instances === paretoCharts.canvases,
    formatDetails(paretoCharts)
  );
  await assertSurfaceClean(surface, viewport, 'Pareto');
}

async function runMapChecks(surface, viewport) {
  const selected = await selectSidebarTab(surface, viewport, 'mapa-territorial', 'tab-mapa-territorial');
  const ready = await waitForCondition(surface, `(() => {
    const root = document.querySelector('.territorial-map-tab');
    const canvas = document.querySelector('[data-testid="territorial-canvas"]');
    const summary = document.querySelector('[data-testid="territorial-summary"]');
    const tiles = [...document.querySelectorAll('.territorial-tile')];
    return root !== null
      && canvas !== null
      && summary !== null
      && document.querySelectorAll('.territorial-marker').length >= 3
      && tiles.length > 0
      && tiles.some((tile) => tile.complete && tile.naturalWidth > 0);
  })()`, 8000);
  const state = await surface.evaluate(`(() => {
    const summary = document.querySelector('[data-testid="territorial-summary"]');
    const tiles = [...document.querySelectorAll('.territorial-tile')];
    return {
      markers: document.querySelectorAll('.territorial-marker').length,
      tiles: tiles.length,
      loadedTiles: tiles.filter((tile) => tile.complete && tile.naturalWidth > 0).length,
      summary: summary ? (summary.textContent ?? '').replace(/\\s+/g, ' ').trim() : '',
      attribution: (document.querySelector('.territorial-map-attribution')?.textContent ?? '').replace(/\\s+/g, ' ').trim()
    };
  })()`);
  assert(
    `Mapa · ${viewport.id} Mapa Territorial renderiza teselas, 3 sedes y resumen`,
    selected === true
      && ready === true
      && state.markers === 3
      && state.tiles > 0
      && state.loadedTiles > 0
      && state.summary.includes('3 sede(s)'),
    formatDetails(state)
  );
  await assertSurfaceClean(surface, viewport, 'Mapa Territorial');
  const mapHierarchy = await measureHeadingHierarchy(surface);
  assert(
    `Mapa · ${viewport.id} H-50-QA-04 <h1> → <h2> «Mapa Territorial de Averías» sin saltos`,
    selected === true && ready === true
      && mapHierarchy.h1Count >= 1
      && mapHierarchy.skipped.length === 0
      && mapHierarchy.entries.some((entry) => entry.level === 1 && entry.text.includes('Mapa Territorial'))
      && mapHierarchy.entries.some((entry) => entry.level === 2 && entry.text.includes('Mapa Territorial de Averías')),
    formatDetails(mapHierarchy)
  );
  const mapFilterState = await surface.evaluate(`(() => {
    const container = document.querySelector('.territorial-filters');
    const zoneSelect = document.querySelector('[data-testid="filter-territorial-zone"]');
    const checks = [...document.querySelectorAll('.territorial-filters .territorial-filter-check')];
    const zoneRect = zoneSelect ? zoneSelect.getBoundingClientRect() : null;
    const rects = checks.map((check) => check.getBoundingClientRect());
    const axisGap = (from, to) => {
      if (!from || !to) return -1;
      const sameRow = to.top < from.bottom - 0.5 && to.bottom > from.top + 0.5;
      return sameRow ? Number((to.left - from.right).toFixed(1)) : Number((to.top - from.bottom).toFixed(1));
    };
    return {
      count: checks.length,
      labels: checks.map((check) => (check.querySelector('label')?.textContent || '').trim()),
      zoneBorder: zoneSelect ? getComputedStyle(zoneSelect).borderTopColor : '',
      firstCheckGap: axisGap(zoneRect, rects[0]),
      betweenChecksGap: axisGap(rects[0], rects[1]),
      minHeights: checks.map((check) => parseFloat(getComputedStyle(check).minHeight || '0')),
      containerOverflow: container ? container.scrollWidth > container.clientWidth + 1 : true
    };
  })()`);
  const mapZoneBorderContrast = contrastRatio(mapFilterState.zoneBorder, 'rgb(255, 255, 255)');
  assert(
    `Mapa · ${viewport.id} H-50-QA-10 casillas separadas del selector y entre sí, con select tokenizado`,
    mapFilterState.count === 2
      && mapFilterState.firstCheckGap >= 7
      && mapFilterState.betweenChecksGap >= 7
      && mapZoneBorderContrast >= 3
      && mapFilterState.containerOverflow === false
      && mapFilterState.minHeights.every((height) => height >= (viewport.width <= 767 ? 44 : 36)),
    formatDetails({ ...mapFilterState, mapZoneBorderContrast: Number(mapZoneBorderContrast.toFixed(2)) })
  );
}

async function runSparePartsChecks(surface, viewport) {
  const selected = await selectSidebarTab(surface, viewport, 'analitica-repuestos', 'tab-analitica-repuestos');
  const ready = await waitForCondition(surface, `(() => {
    const root = document.querySelector('.coordinator-spare-parts-analytics-tab');
    const kpi = document.querySelector('[data-testid="kpi-total-parts-replaced"]');
    const chronic = document.querySelector('[data-testid="chronic-failure-alerts-container"]');
    const pending = document.querySelector('[data-testid="pending-review-section"]');
    const ranking = document.querySelector('[data-testid="ranking-section"]');
    return root !== null
      && kpi !== null
      && chronic !== null
      && pending !== null
      && ranking !== null
      && (kpi.textContent ?? '').trim() === '18';
  })()`, 8000);
  const state = await surface.evaluate(`(() => ({
    kpi: (document.querySelector('[data-testid="kpi-total-parts-replaced"]')?.textContent ?? '').trim(),
    chronicItems: document.querySelectorAll('[data-testid^="chronic-alert-item-"]').length,
    pendingRows: document.querySelectorAll('[data-testid^="pending-review-row-"]').length,
    rankingRows: document.querySelectorAll('[data-testid="ranking-section"] tbody tr').length
  }))()`);
  assert(
    `Repuestos · ${viewport.id} Analítica Repuestos carga KPIs, alertas crónicas, pendientes y ranking`,
    selected === true
      && ready === true
      && state.kpi === '18'
      && state.chronicItems === 2
      && state.pendingRows === 1
      && state.rankingRows === 4,
    formatDetails(state)
  );
  await assertSurfaceClean(surface, viewport, 'Analítica Repuestos');
}

async function runSparePartsCatalogChecks(surface, viewport) {
  const selected = await selectSidebarTab(surface, viewport, 'repuestos', 'tab-repuestos');
  const ready = await waitForCondition(surface, `(() => {
    const root = document.querySelector('.coordinator-spare-parts-tab');
    const table = root ? root.querySelector('table.vg-table') : null;
    return root !== null && table !== null && table.querySelectorAll('tbody tr').length > 0;
  })()`, 8000);
  const state = await surface.evaluate(`(() => {
    window.scrollTo(0, 0);
    const root = document.querySelector('.coordinator-spare-parts-tab');
    const bar = document.querySelector('.vg-subtabs-scroll[aria-label="Vistas de repuestos"]');
    const buttons = bar ? Array.from(bar.querySelectorAll('button')) : [];
    const tops = buttons.map((button) => Math.round(button.getBoundingClientRect().top));
    const table = root ? root.querySelector('table.vg-table') : null;
    const wrap = table ? table.closest('.vg-table-wrap') : null;
    const tableRect = table ? table.getBoundingClientRect() : null;
    const controls = ['spare-parts-search-input', 'spare-parts-category-filter', 'spare-parts-model-filter']
      .map((id) => (root ? root.querySelector('[data-testid="' + id + '"]') : null));
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const placeholderFits = controls.filter((el) => el && el.tagName === 'INPUT').map((el) => {
      const style = getComputedStyle(el);
      ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
      const textWidth = ctx.measureText(el.placeholder || '').width;
      const available = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
        - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
      return { testId: el.getAttribute('data-testid'), textWidth: Math.round(textWidth), available: Math.round(available), fits: textWidth <= available + 1 };
    });
    const controlBorders = controls.map((el) => ({
      testId: el ? el.getAttribute('data-testid') : null,
      border: el ? getComputedStyle(el).borderTopColor : ''
    }));
    const rows = table ? Array.from(table.querySelectorAll('tbody tr')) : [];
    const actionRows = rows.map((row) => {
      const actionButtons = Array.from(row.querySelectorAll('.vg-row-actions .vg-btn'));
      return new Set(actionButtons.map((button) => Math.round(button.getBoundingClientRect().top))).size;
    });
    const nameCells = rows.map((row) => row.cells[1]);
    const tableText = table ? (table.textContent || '') : '';
    return {
      buttons: buttons.length,
      rowsOfButtons: new Set(tops).size,
      tableTop: tableRect ? Math.round(tableRect.top) : 0,
      docClientWidth: document.documentElement.clientWidth,
      docScrollWidth: document.documentElement.scrollWidth,
      placeholderFits,
      controlBorders,
      rows: rows.length,
      actionRows,
      tableOverflow: wrap ? wrap.scrollWidth > wrap.clientWidth + 1 : true,
      hasFullNotes: tableText.includes('Diseñado para equipos de agua potable con filtro de sedimentos y selección de usuario.')
        && tableText.includes('Módulo con selección de usuario y contraste ajustable para interiores.'),
      hasEllipsisNotes: tableText.includes('...'),
      clippedNameCells: nameCells.filter((cell) => cell.scrollWidth > cell.clientWidth + 1).length
    };
  })()`);
  assert(
    `Catálogo y Taller · ${viewport.id} carga la tabla y en móvil la muestra antes del segundo viewport`,
    selected === true
      && ready === true
      && state.buttons >= 4
      && state.docScrollWidth <= state.docClientWidth
      && (viewport.width > 1023 || (state.rowsOfButtons === 1 && state.tableTop > 0 && state.tableTop < viewport.height)),
    formatDetails(state)
  );
  const catalogControls = await measureAccessibleNames(surface, [
    '[data-testid="spare-parts-search-input"]',
    '[data-testid="spare-parts-category-filter"]',
    '[data-testid="spare-parts-model-filter"]'
  ]);
  assert(
    `Catálogo y Taller · ${viewport.id} H-50-QA-09 buscador, categoría y modelo con nombre accesible`,
    catalogControls.length === 3
      && catalogControls.every((control) => control.found === true && control.visible === true && control.name !== '')
      && catalogControls[0].name === 'Buscar repuesto por código, denominación o fabricante'
      && catalogControls[1].name === 'Filtrar repuestos por categoría'
      && catalogControls[2].name === 'Filtrar repuestos por modelo compatible',
    formatDetails(catalogControls)
  );
  const spareBorderContrasts = state.controlBorders.map((entry) => contrastRatio(entry.border, 'rgb(255, 255, 255)'));
  assert(
    `Catálogo y Taller · ${viewport.id} H-50-QA-10 filtros con borde tokenizado (>= 3:1) y placeholder completo`,
    spareBorderContrasts.length === 3
      && spareBorderContrasts.every((ratio) => ratio >= 3)
      && state.placeholderFits.length === 1
      && state.placeholderFits.every((entry) => entry.fits === true),
    formatDetails({ placeholderFits: state.placeholderFits, spareBorderContrasts: spareBorderContrasts.map((ratio) => Number(ratio.toFixed(2))) })
  );
  assert(
    `Catálogo y Taller · ${viewport.id} H-50-QA-10 nombres y notas completos sin truncado y acciones en una fila`,
    state.rows >= 3
      && state.hasFullNotes === true
      && state.hasEllipsisNotes === false
      && state.clippedNameCells === 0
      && state.actionRows.length === state.rows
      && state.actionRows.every((count) => count === 1)
      && (viewport.width < 1440 || state.tableOverflow === false),
    formatDetails({ rows: state.rows, actionRows: state.actionRows, hasFullNotes: state.hasFullNotes, hasEllipsisNotes: state.hasEllipsisNotes, clippedNameCells: state.clippedNameCells, tableOverflow: state.tableOverflow })
  );
  await assertSurfaceClean(surface, viewport, 'Catálogo y Taller');
}

async function runRefundsChecks(surface, viewport) {
  const selected = await selectSidebarTab(surface, viewport, 'refunds', 'tab-refunds');
  const ready = await waitForCondition(surface, `(() => {
    const root = document.querySelector('[data-testid="coordinator-refunds-tab"]');
    return root !== null
      && root.querySelector('[data-testid="refund-status-filter"]') !== null
      && root.querySelector('[data-testid="refund-search"]') !== null;
  })()`, 6000);
  const controls = await measureAccessibleNames(surface, [
    '[data-testid="refund-status-filter"]',
    '[data-testid="refund-search"]'
  ]);
  assert(
    `Reintegros · ${viewport.id} H-50-QA-09 filtro de estado y buscador con nombre accesible`,
    selected === true
      && ready === true
      && controls.length === 2
      && controls.every((control) => control.found === true && control.visible === true && control.name !== '')
      && controls[0].name === 'Filtrar reintegros por estado'
      && controls[1].name === 'Buscar reintegros por ticket, máquina, sede o afectado',
    formatDetails({ selected, ready, controls })
  );
  const toolbarState = await surface.evaluate(`(() => {
    const root = document.querySelector('[data-testid="coordinator-refunds-tab"]');
    const toolbar = root ? root.querySelector('.vg-refunds-toolbar') : null;
    const controlsRow = toolbar ? toolbar.querySelector('.vg-refunds-toolbar__controls') : null;
    const counter = toolbar ? toolbar.querySelector('.vg-refunds-toolbar__count') : null;
    const search = root ? root.querySelector('[data-testid="refund-search"]') : null;
    if (toolbar === null || controlsRow === null || counter === null || search === null) {
      return { found: false };
    }
    const toolbarRect = toolbar.getBoundingClientRect();
    const controlsRect = controlsRow.getBoundingClientRect();
    const counterRect = counter.getBoundingClientRect();
    const style = getComputedStyle(search);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    const textWidth = ctx.measureText(search.placeholder || '').width;
    const available = search.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
    return {
      found: true,
      overflow: toolbar.scrollWidth > toolbar.clientWidth + 1,
      placeholder: search.placeholder,
      placeholderFits: textWidth <= available + 1,
      countBelowControls: counterRect.top >= controlsRect.bottom - 1,
      countInside: counterRect.left >= toolbarRect.left - 0.5 && counterRect.right <= toolbarRect.right + 0.5,
      countText: (counter.textContent || '').trim()
    };
  })()`);
  assert(
    `Reintegros · ${viewport.id} H-50-QA-10 barra de filtros sin hueco a la derecha y placeholder completo`,
    selected === true
      && ready === true
      && toolbarState.found === true
      && toolbarState.overflow === false
      && toolbarState.placeholderFits === true
      && toolbarState.placeholder === 'Buscar ticket, sede o afectado...'
      && toolbarState.countBelowControls === true
      && toolbarState.countInside === true,
    formatDetails(toolbarState)
  );
}

async function runAuditChecks(surface, viewport) {
  const metricsSelected = await selectSidebarTab(surface, viewport, 'metrics', 'tab-metrics');
  const metricsReady = await waitForCondition(surface, `document.querySelector('.vg-coordinator-metrics-view') !== null`);
  const auditClicked = await clickButtonByText(surface, 'Pistas de Auditoría');
  const ready = await waitForCondition(surface, `(() => {
    const card = document.querySelector('.vg-audit-viewer-card');
    const table = card ? card.querySelector('table.vg-table') : null;
    return card !== null && table !== null && table.querySelectorAll('tbody tr').length === 3;
  })()`, 8000);
  const state = await surface.evaluate(`(() => {
    window.scrollTo(0, 0);
    const card = document.querySelector('.vg-audit-viewer-card');
    const table = card ? card.querySelector('table.vg-table') : null;
    const filterBar = card ? card.querySelector('.audit-log-filters') : null;
    const controls = filterBar ? Array.from(filterBar.querySelectorAll('.audit-filter-control')) : [];
    const jsonButton = table ? table.querySelector('tbody button.audit-json-button') : null;
    const rectOf = (element) => {
      const rect = element.getBoundingClientRect();
      return { top: rect.top, left: rect.left, right: rect.right, width: rect.width, height: rect.height };
    };
    const barStyle = filterBar ? getComputedStyle(filterBar) : null;
    const barContentWidth = filterBar && barStyle
      ? filterBar.clientWidth - parseFloat(barStyle.paddingLeft) - parseFloat(barStyle.paddingRight)
      : 0;
    return {
      cardFound: card !== null,
      rows: table ? table.querySelectorAll('tbody tr').length : 0,
      tableTop: table ? Math.round(table.getBoundingClientRect().top) : 0,
      text: card ? (card.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 160) : '',
      barContentWidth,
      controls: controls.map((control) => ({
        ...rectOf(control),
        clientWidth: control.clientWidth,
        scrollWidth: control.scrollWidth
      })),
      jsonButton: jsonButton ? {
        ...rectOf(jsonButton),
        clientWidth: jsonButton.clientWidth,
        scrollWidth: jsonButton.scrollWidth,
        whiteSpace: getComputedStyle(jsonButton).whiteSpace
      } : null
    };
  })()`);
  const filterControls = state ? state.controls : [];
  const selectsShareRow = viewport.width < 1024
    || (filterControls.length === 4 && Math.abs(filterControls[0].top - filterControls[1].top) <= 1);
  const filtersNotFullWidth = state !== null
    && state.barContentWidth > 0
    && filterControls.length === 4
    && filterControls.every((control) => control.width < state.barContentWidth - 1);
  const jsonButtonOnOneLine = state !== null
    && state.jsonButton !== null
    && state.jsonButton.whiteSpace === 'nowrap'
    && state.jsonButton.height <= 36
    && state.jsonButton.scrollWidth <= state.jsonButton.clientWidth + 1;
  assert(
    `Auditoría · ${viewport.id} Pistas de Auditoría renderiza 3 eventos en tabla`,
    metricsSelected === true
      && metricsReady === true
      && auditClicked === true
      && ready === true
      && state.cardFound === true
      && state.rows === 3,
    formatDetails(state)
  );
  assert(
    `Auditoría · ${viewport.id} filtros compactos y botón Ver JSON en una línea`,
    selectsShareRow && filtersNotFullWidth && jsonButtonOnOneLine
      && (viewport.width > 1023 || (state.tableTop > 0 && state.tableTop < viewport.height)),
    formatDetails(state)
  );
  const jsonClicked = await clickSelector(surface, '.vg-audit-viewer-card tbody button.audit-json-button');
  const modalOpen = await waitForCondition(surface, `document.querySelector('.vg-audit-viewer-card .vg-modal') !== null`);
  await pressEscape(surface);
  const modalClosed = await waitForCondition(surface, `document.querySelector('.vg-audit-viewer-card .vg-modal') === null`);
  assert(
    `Auditoría · ${viewport.id} Escape cierra el modal Ver JSON`,
    jsonClicked === true && modalOpen === true && modalClosed === true,
    formatDetails({ jsonClicked, modalOpen, modalClosed })
  );
  await assertSurfaceClean(surface, viewport, 'Auditoría');
}

async function runAdminChecks(surface, viewport) {
  const selected = await selectSidebarTab(surface, viewport, 'admin', 'tab-admin');
  const panelReady = await waitForCondition(surface, `document.querySelector('[data-testid="admin-panel-container"]') !== null`);
  const adminHeadingReady = await waitForCondition(surface, `document.querySelector('.vg-admin-management-container h2') !== null`, 6000);
  const adminHierarchy = await measureHeadingHierarchy(surface);
  assert(
    `Admin · ${viewport.id} H-50-QA-04 <h1> → <h2> «Gestión y Catálogo de Sedes» sin saltos`,
    selected === true && panelReady === true && adminHeadingReady === true
      && adminHierarchy.h1Count >= 1
      && adminHierarchy.skipped.length === 0
      && adminHierarchy.entries.some((entry) => entry.level === 1 && entry.text.includes('Administración'))
      && adminHierarchy.entries.some((entry) => entry.level === 2 && entry.text.includes('Gestión y Catálogo de Sedes')),
    formatDetails(adminHierarchy)
  );
  const locationControls = await measureAccessibleNames(surface, [
    '#admin-location-search',
    '#admin-locations-status-filter'
  ]);
  assert(
    `Admin · ${viewport.id} H-50-QA-09 buscador de sedes y filtro de estado con nombre accesible`,
    locationControls.length === 2
      && locationControls.every((control) => control.found === true && control.visible === true && control.name !== '')
      && locationControls[0].name === 'Buscar sede o dirección'
      && locationControls[1].name === 'Estado:',
    formatDetails(locationControls)
  );
  const adminChrome = await surface.evaluate(`(() => {
    const container = document.querySelector('[data-testid="admin-panel-container"]');
    const subtabs = container ? container.querySelector(':scope > .vg-subtabs-card') : null;
    const filters = container ? container.querySelector('.vg-admin-locations-filters') : null;
    const search = document.getElementById('admin-location-search');
    const select = document.getElementById('admin-locations-status-filter');
    const table = document.querySelector('.vg-admin-locations-table');
    const tableCard = table ? table.closest('.card') : null;
    const rect = (element) => (element ? element.getBoundingClientRect() : null);
    const subtabsRect = rect(subtabs);
    const filtersRect = rect(filters);
    const tableRect = rect(tableCard);
    const searchRect = rect(search);
    const selectRect = rect(select);
    const subtabsStyle = subtabs ? getComputedStyle(subtabs) : null;
    const searchStyle = search ? getComputedStyle(search) : null;
    let placeholderFits = false;
    if (search && searchStyle) {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      ctx.font = searchStyle.fontWeight + ' ' + searchStyle.fontSize + ' ' + searchStyle.fontFamily;
      const textWidth = ctx.measureText(search.placeholder || '').width;
      const available = search.clientWidth - parseFloat(searchStyle.paddingLeft) - parseFloat(searchStyle.paddingRight)
        - parseFloat(searchStyle.borderLeftWidth) - parseFloat(searchStyle.borderRightWidth);
      placeholderFits = textWidth <= available + 1;
    }
    return {
      hasSubtabs: subtabs !== null,
      hasFilters: filters !== null,
      legacyCount: filters ? filters.querySelectorAll('.form-control, .form-select, .input-group, .card-body').length : -1,
      subtabsPadding: subtabsStyle ? {
        top: parseFloat(subtabsStyle.paddingTop),
        bottom: parseFloat(subtabsStyle.paddingBottom),
        left: parseFloat(subtabsStyle.paddingLeft)
      } : null,
      alignedLeft: subtabsRect && filtersRect && tableRect
        ? Math.max(Math.abs(subtabsRect.left - filtersRect.left), Math.abs(subtabsRect.left - tableRect.left)) <= 1
        : false,
      alignedWidth: subtabsRect && filtersRect && tableRect
        ? Math.max(Math.abs(subtabsRect.width - filtersRect.width), Math.abs(subtabsRect.width - tableRect.width)) <= 1
        : false,
      searchBorder: searchStyle ? searchStyle.borderTopColor : '',
      selectBorder: select ? getComputedStyle(select).borderTopColor : '',
      searchHeight: searchRect ? searchRect.height : 0,
      selectHeight: selectRect ? selectRect.height : 0,
      placeholderFits
    };
  })()`);
  const adminSearchContrast = contrastRatio(adminChrome.searchBorder, 'rgb(255, 255, 255)');
  const adminSelectContrast = contrastRatio(adminChrome.selectBorder, 'rgb(255, 255, 255)');
  const adminMinHeight = viewport.width <= 767 ? 44 : 36;
  const compactAdminSubtabs = viewport.width <= 1023;
  const expectedSubtabsPadding = compactAdminSubtabs
    ? { top: 8, bottom: 8, left: 10 }
    : { top: 10, bottom: 10, left: 16 };
  assert(
    `Admin · ${viewport.id} H-50-QA-10 filtros tokenizados, borde >= 3:1 y subbarra alineada con las tarjetas`,
    adminChrome.hasSubtabs === true
      && adminChrome.hasFilters === true
      && adminChrome.legacyCount === 0
      && adminChrome.subtabsPadding !== null
      && adminChrome.subtabsPadding.top === expectedSubtabsPadding.top
      && adminChrome.subtabsPadding.bottom === expectedSubtabsPadding.bottom
      && adminChrome.subtabsPadding.left === expectedSubtabsPadding.left
      && adminChrome.alignedLeft === true
      && adminChrome.alignedWidth === true
      && adminSearchContrast >= 3
      && adminSelectContrast >= 3
      && adminChrome.searchHeight >= adminMinHeight
      && adminChrome.selectHeight >= adminMinHeight
      && adminChrome.placeholderFits === true,
    formatDetails({ ...adminChrome, adminSearchContrast: Number(adminSearchContrast.toFixed(2)), adminSelectContrast: Number(adminSelectContrast.toFixed(2)) })
  );
  const machinesClicked = await clickSelector(surface, '[data-testid="subtab-machines"]');
  const machinesReady = await waitForCondition(surface, `(() => {
    const table = document.querySelector('.admin-machines-table');
    return table !== null && table.querySelectorAll('tbody tr').length > 0;
  })()`, 8000);
  const machinesState = await surface.evaluate(`(() => {
    const table = document.querySelector('.admin-machines-table');
    const wrap = table ? table.closest('.table-responsive') : null;
    const row = table ? table.querySelector('tbody tr') : null;
    const actions = row ? row.querySelector('.vg-row-actions') : null;
    const buttons = actions ? Array.from(actions.querySelectorAll('button')) : [];
    const tops = buttons.map((button) => Math.round(button.getBoundingClientRect().top));
    const headerOverflows = table ? Array.from(table.querySelectorAll('thead th'))
      .filter((th) => th.scrollWidth > th.clientWidth + 1)
      .map((th) => ({ text: th.textContent.trim(), sw: th.scrollWidth, cw: th.clientWidth })) : [];
    const cellOverflows = table ? Array.from(table.querySelectorAll('tbody td'))
      .flatMap((td, idx) => {
        const tdRect = td.getBoundingClientRect();
        const issues = [];
        if (td.scrollWidth > td.clientWidth + 1) {
          issues.push({ idx, kind: 'td', sw: td.scrollWidth, cw: td.clientWidth });
        }
        for (const badge of td.querySelectorAll('.badge')) {
          const br = badge.getBoundingClientRect();
          if (br.right > tdRect.right + 1 || badge.scrollWidth > badge.clientWidth + 1) {
            issues.push({ idx, kind: 'badge', text: badge.textContent.trim(), overRight: Math.round(br.right - tdRect.right), sw: badge.scrollWidth, cw: badge.clientWidth });
          }
        }
        return issues;
      }) : [];
    return {
      found: table !== null,
      rows: table ? table.querySelectorAll('tbody tr').length : 0,
      buttons: buttons.length,
      rowsOfButtons: new Set(tops).size,
      tableWidth: table ? Math.round(table.getBoundingClientRect().width) : 0,
      wrapClientWidth: wrap ? wrap.clientWidth : 0,
      wrapScrollWidth: wrap ? wrap.scrollWidth : 0,
      rowHeight: row ? Math.round(row.getBoundingClientRect().height) : 0,
      tableTop: table ? Math.round(table.getBoundingClientRect().top) : 0,
      headerOverflows,
      cellOverflows
    };
  })()`);
  const machinesMaxRows = viewport.width >= 1440 ? 1 : 2;
  const machinesNoHorizontalScroll = viewport.width < 1280
    || (machinesState.wrapScrollWidth <= machinesState.wrapClientWidth + 1);
  assert(
    `Admin · ${viewport.id} Parque de Máquinas carga la tabla de máquinas`,
    selected === true
      && panelReady === true
      && machinesClicked === true
      && machinesReady === true
      && machinesState.found === true
      && machinesState.rows > 0,
    formatDetails(machinesState)
  );
  assert(
    `Admin · ${viewport.id} acciones de Parque de Máquinas en una fila (1440) o máximo dos sin scroll horizontal en escritorio`,
    machinesState.buttons >= 4
      && machinesState.rowsOfButtons >= 1
      && machinesState.rowsOfButtons <= machinesMaxRows
      && machinesNoHorizontalScroll,
    formatDetails(machinesState)
  );
  assert(
    `Admin · ${viewport.id} Parque de Máquinas sin solapes en cabeceras ni insignias de tipología`,
    machinesState.headerOverflows.length === 0
      && machinesState.cellOverflows.length === 0,
    formatDetails(machinesState)
  );

  const usersClicked = await clickSelector(surface, '[data-testid="subtab-users"]');
  const usersReady = await waitForCondition(surface, `(() => {
    const table = document.querySelector('.admin-users-table');
    return table !== null && table.querySelectorAll('tbody tr').length > 0;
  })()`, 8000);
  const usersState = await surface.evaluate(`(() => {
    window.scrollTo(0, 0);
    const table = document.querySelector('.admin-users-table');
    const wrap = table ? table.closest('.table-responsive') : null;
    const row = table ? table.querySelector('tbody tr') : null;
    const actions = row ? row.querySelector('.vg-row-actions') : null;
    const buttons = actions ? Array.from(actions.querySelectorAll('button')) : [];
    const tops = buttons.map((button) => Math.round(button.getBoundingClientRect().top));
    const headerOverflows = table ? Array.from(table.querySelectorAll('thead th'))
      .filter((th) => th.scrollWidth > th.clientWidth + 1)
      .map((th) => ({ text: th.textContent.trim(), sw: th.scrollWidth, cw: th.clientWidth })) : [];
    const cellOverflows = table ? Array.from(table.querySelectorAll('tbody td'))
      .flatMap((td, idx) => {
        const tdRect = td.getBoundingClientRect();
        const issues = [];
        if (td.scrollWidth > td.clientWidth + 1) {
          issues.push({ idx, kind: 'td', sw: td.scrollWidth, cw: td.clientWidth });
        }
        for (const badge of td.querySelectorAll('.badge')) {
          const br = badge.getBoundingClientRect();
          if (br.right > tdRect.right + 1 || badge.scrollWidth > badge.clientWidth + 1) {
            issues.push({ idx, kind: 'badge', text: badge.textContent.trim(), overRight: Math.round(br.right - tdRect.right), sw: badge.scrollWidth, cw: badge.clientWidth });
          }
        }
        return issues;
      }) : [];
    return {
      found: table !== null,
      rows: table ? table.querySelectorAll('tbody tr').length : 0,
      buttons: buttons.length,
      rowsOfButtons: new Set(tops).size,
      tableWidth: table ? Math.round(table.getBoundingClientRect().width) : 0,
      wrapClientWidth: wrap ? wrap.clientWidth : 0,
      wrapScrollWidth: wrap ? wrap.scrollWidth : 0,
      rowHeight: row ? Math.round(row.getBoundingClientRect().height) : 0,
      tableTop: table ? Math.round(table.getBoundingClientRect().top) : 0,
      headerOverflows,
      cellOverflows
    };
  })()`);
  const usersMaxRows = viewport.width >= 1440 ? 1 : 2;
  const usersNoHorizontalScroll = viewport.width < 1280
    || (usersState.wrapScrollWidth <= usersState.wrapClientWidth + 1);
  assert(
    `Admin · ${viewport.id} Personal Interno carga la tabla de personal`,
    usersClicked === true
      && usersReady === true
      && usersState.found === true
      && usersState.rows > 0,
    formatDetails(usersState)
  );
  assert(
    `Admin · ${viewport.id} acciones de Personal Interno en una fila (1440) o máximo dos sin scroll horizontal en escritorio`,
    usersState.buttons >= 3
      && usersState.rowsOfButtons >= 1
      && usersState.rowsOfButtons <= usersMaxRows
      && usersNoHorizontalScroll,
    formatDetails(usersState)
  );
  assert(
    `Admin · ${viewport.id} Personal Interno sin solapes en cabeceras ni insignias de rol`,
    usersState.headerOverflows.length === 0
      && usersState.cellOverflows.length === 0
      && (viewport.width > 1023 || (usersState.tableTop > 0 && usersState.tableTop < viewport.height)),
    formatDetails(usersState)
  );
  await assertSurfaceClean(surface, viewport, 'Administración');
}

async function runAbsencesChecks(surface, viewport) {
  const selected = await selectSidebarTab(surface, viewport, 'absences', 'tab-absences');
  const ready = await waitForCondition(surface, `document.querySelector('.vg-coordinator-absences-tab h2') !== null`, 6000);
  const hierarchy = await measureHeadingHierarchy(surface);
  assert(
    `Ausencias · ${viewport.id} H-50-QA-04 <h1> → <h2> «Gestión de Ausencias y Turnos» sin saltos`,
    selected === true && ready === true
      && hierarchy.h1Count >= 1
      && hierarchy.skipped.length === 0
      && hierarchy.entries.some((entry) => entry.level === 1 && entry.text.includes('Ausencias'))
      && hierarchy.entries.some((entry) => entry.level === 2 && entry.text.includes('Gestión de Ausencias y Turnos')),
    formatDetails(hierarchy)
  );
  await assertSurfaceClean(surface, viewport, 'Ausencias');
}

async function runPlanogramChecks(surface, viewport) {
  const selected = await selectSidebarTab(surface, viewport, 'planogram', 'tab-planogram');
  const ready = await waitForCondition(surface, `(() => {
    const panel = document.querySelector('[data-testid="planogram-panel"]');
    const bar = panel ? panel.querySelector('.vg-subtabs-scroll') : null;
    const table = document.querySelector('[data-testid="planogram-product-table"]');
    return panel !== null && bar !== null && bar.querySelectorAll('button').length >= 2 && table !== null;
  })()`, 8000);
  const state = await surface.evaluate(`(() => {
    const panel = document.querySelector('[data-testid="planogram-panel"]');
    const bar = panel ? panel.querySelector('.vg-subtabs-scroll') : null;
    const buttons = bar ? Array.from(bar.querySelectorAll('button')) : [];
    const tops = buttons.map((button) => Math.round(button.getBoundingClientRect().top));
    const panelRect = panel ? panel.getBoundingClientRect() : null;
    const barRect = bar ? bar.getBoundingClientRect() : null;
    const table = document.querySelector('[data-testid="planogram-product-table"]');
    const tableRect = table ? table.getBoundingClientRect() : null;
    return {
      found: panel !== null && bar !== null,
      buttons: buttons.length,
      rowsOfButtons: new Set(tops).size,
      panelWidth: panelRect ? Math.round(panelRect.width) : 0,
      barClientWidth: bar ? bar.clientWidth : 0,
      barScrollWidth: bar ? bar.scrollWidth : 0,
      barRightOverflow: panelRect && barRect ? Math.round(barRect.right - panelRect.right) : 0,
      tableTop: tableRect ? Math.round(tableRect.top) : 0,
      docClientWidth: document.documentElement.clientWidth,
      docScrollWidth: document.documentElement.scrollWidth
    };
  })()`);
  assert(
    `Planogramas · ${viewport.id} barra de subpestañas en una fila contenida sin ensanchar el documento`,
    selected === true
      && ready === true
      && state.found === true
      && state.buttons >= 2
      && state.rowsOfButtons === 1
      && state.barRightOverflow <= 1
      && state.docScrollWidth <= state.docClientWidth,
    formatDetails(state)
  );
  if (viewport.width <= 1023) {
    assert(
      `Planogramas · ${viewport.id} primera tabla visible antes del segundo viewport`,
      state.tableTop > 0 && state.tableTop < viewport.height,
      formatDetails(state)
    );
  }
  await assertSurfaceClean(surface, viewport, 'Planogramas');
}

async function runProductLoadingChecks(surface, viewport) {
  const selected = await selectSidebarTab(surface, viewport, 'product-loading', 'tab-product-loading');
  const ready = await waitForCondition(surface, `(() => {
    const panel = document.querySelector('[data-testid="coordinator-product-loading-tab"]');
    const bar = panel ? panel.querySelector('.vg-subtabs-scroll') : null;
    const table = document.querySelector('[data-testid="product-loading-orders-table"]');
    return panel !== null && bar !== null && bar.querySelectorAll('button').length >= 6
      && table !== null && table.querySelectorAll('tbody tr').length > 0;
  })()`, 8000);
  const state = await surface.evaluate(`(() => {
    const panel = document.querySelector('[data-testid="coordinator-product-loading-tab"]');
    const bar = panel ? panel.querySelector('.vg-subtabs-scroll') : null;
    const buttons = bar ? Array.from(bar.querySelectorAll('button')) : [];
    const tops = buttons.map((button) => Math.round(button.getBoundingClientRect().top));
    const panelRect = panel ? panel.getBoundingClientRect() : null;
    const barRect = bar ? bar.getBoundingClientRect() : null;
    const table = document.querySelector('[data-testid="product-loading-orders-table"]');
    const tableRect = table ? table.getBoundingClientRect() : null;
    return {
      found: panel !== null && bar !== null,
      buttons: buttons.length,
      rowsOfButtons: new Set(tops).size,
      panelWidth: panelRect ? Math.round(panelRect.width) : 0,
      barClientWidth: bar ? bar.clientWidth : 0,
      barScrollWidth: bar ? bar.scrollWidth : 0,
      barRightOverflow: panelRect && barRect ? Math.round(barRect.right - panelRect.right) : 0,
      tableTop: tableRect ? Math.round(tableRect.top) : 0,
      docClientWidth: document.documentElement.clientWidth,
      docScrollWidth: document.documentElement.scrollWidth
    };
  })()`);
  assert(
    `Cargas y Rutas · ${viewport.id} barra de subpestañas contenida sin ensanchar el documento`,
    selected === true
      && ready === true
      && state.found === true
      && state.buttons >= 6
      && state.barRightOverflow <= 1
      && state.docScrollWidth <= state.docClientWidth,
    formatDetails(state)
  );
  if (viewport.width <= 1023) {
    assert(
      `Cargas y Rutas · ${viewport.id} subpestañas en una fila desplazable y primera tabla antes del segundo viewport`,
      state.rowsOfButtons === 1
        && state.barScrollWidth > state.barClientWidth
        && state.tableTop > 0
        && state.tableTop < viewport.height,
      formatDetails(state)
    );
  }
  await assertSurfaceClean(surface, viewport, 'Cargas y Rutas');
}

async function runPreventiveChecks(surface, viewport) {
  const selected = await selectSidebarTab(surface, viewport, 'preventive', 'tab-preventive');
  const ready = await waitForCondition(surface, `(() => {
    const root = document.querySelector('.vg-preventive-dashboard');
    const banner = document.querySelector('[data-testid="quarantine-alert-banner"]');
    const generate = document.querySelector('[data-testid="btn-generate-due"]');
    return root !== null && banner !== null && generate !== null;
  })()`, 8000);
  const state = await surface.evaluate(`(() => {
    const banner = document.querySelector('[data-testid="quarantine-alert-banner"]');
    return {
      rootFound: document.querySelector('.vg-preventive-dashboard') !== null,
      bannerFound: banner !== null,
      bannerText: banner ? (banner.textContent ?? '').replace(/\\s+/g, ' ').trim() : '',
      generateFound: document.querySelector('[data-testid="btn-generate-due"]') !== null
    };
  })()`);
  assert(
    `Preventivo · ${viewport.id} Preventivo y Sanitario renderiza banner de cuarentena y acción`,
    selected === true
      && ready === true
      && state.rootFound === true
      && state.bannerFound === true
      && state.generateFound === true
      && state.bannerText.includes('VEND-0101')
      && state.bannerText.includes('Hospital del Mar'),
    formatDetails(state)
  );
  await assertSurfaceClean(surface, viewport, 'Preventivo');
}

async function runWideTableChecks(surface, viewport) {
  const preventiveSelected = await selectSidebarTab(surface, viewport, 'preventive', 'tab-preventive');
  const ordersClicked = await clickSelector(surface, '[data-testid="subtab-preventive-orders"]');
  const ordersReady = await waitForCondition(surface, `(() => {
    const table = document.querySelector('[data-testid="orders-table"]');
    return table !== null && table.querySelectorAll('tbody tr').length > 0;
  })()`, 8000);
  const ordersState = await surface.evaluate(`(() => {
    const wrap = document.querySelector('.vg-preventive-orders-wrap');
    const table = document.querySelector('[data-testid="orders-table"]');
    const button = table ? table.querySelector('tbody tr [data-testid="btn-view-order-detail"]') : null;
    const hint = document.querySelector('[data-testid="orders-scroll-hint"]');
    const wrapRect = wrap ? wrap.getBoundingClientRect() : null;
    const buttonRect = button ? button.getBoundingClientRect() : null;
    return {
      found: table !== null,
      rows: table ? table.querySelectorAll('tbody tr').length : 0,
      wrapClientWidth: wrap ? wrap.clientWidth : 0,
      wrapScrollWidth: wrap ? wrap.scrollWidth : 0,
      actionVisible: wrapRect !== null && buttonRect !== null
        && buttonRect.left >= wrapRect.left - 0.5
        && buttonRect.right <= wrapRect.right + 0.5,
      hintDisplay: hint ? getComputedStyle(hint).display : null
    };
  })()`);
  if (viewport.width <= 1023) {
    const subtabState = await surface.evaluate(`(() => {
      const card = document.querySelector('[data-testid="preventive-panel-container"] > .vg-subtabs-card');
      const scroll = card ? card.querySelector('.vg-subtabs-scroll') : null;
      const buttons = scroll ? Array.from(scroll.querySelectorAll('button')) : [];
      const tops = buttons.map((button) => Math.round(button.getBoundingClientRect().top));
      const table = document.querySelector('[data-testid="orders-table"]');
      const cardRect = card ? card.getBoundingClientRect() : null;
      const tableRect = table ? table.getBoundingClientRect() : null;
      return {
        cardHeight: cardRect ? Math.round(cardRect.height) : 0,
        buttons: buttons.length,
        rowsOfButtons: new Set(tops).size,
        scrollClientWidth: scroll ? scroll.clientWidth : 0,
        scrollScrollWidth: scroll ? scroll.scrollWidth : 0,
        tableTop: tableRect ? Math.round(tableRect.top) : 0
      };
    })()`);
    assert(
      `Subpestañas · ${viewport.id} fila desplazable y primera tabla visible antes del segundo viewport`,
      subtabState.cardHeight > 0
        && subtabState.cardHeight <= 80
        && subtabState.buttons >= 6
        && subtabState.rowsOfButtons === 1
        && subtabState.scrollScrollWidth > subtabState.scrollClientWidth
        && subtabState.tableTop < viewport.height,
      formatDetails(subtabState)
    );
  }

  const ordersDesktop = viewport.width >= 1440;
  assert(
    `Tablas · ${viewport.id} Listado de Órdenes muestra la acción principal y pista de scroll cuando la tabla desborda`,
    preventiveSelected === true
      && ordersClicked === true
      && ordersReady === true
      && ordersState.found === true
      && ordersState.rows > 0
      && ordersState.actionVisible === true
      && (ordersDesktop
        ? ordersState.wrapScrollWidth <= ordersState.wrapClientWidth + 1
          && ordersState.hintDisplay === 'none'
        : ordersState.hintDisplay !== 'none'),
    formatDetails(ordersState)
  );

  const spoilageClicked = await clickSelector(surface, '[data-testid="subtab-preventive-spoilage"]');
  const spoilageReady = await waitForCondition(surface, `(() => {
    const table = document.querySelector('[data-testid="spoilage-records-table"]');
    return table !== null && table.querySelectorAll('tbody tr').length > 0;
  })()`, 8000);
  const spoilageState = await surface.evaluate(`(() => {
    window.scrollTo(0, 0);
    const wrap = document.querySelector('.vg-spoilage-table-wrap');
    const table = document.querySelector('[data-testid="spoilage-records-table"]');
    const button = table ? table.querySelector('tbody tr [data-testid^="spoilage-act-"]') : null;
    const hint = document.querySelector('[data-testid="spoilage-scroll-hint"]');
    const wrapRect = wrap ? wrap.getBoundingClientRect() : null;
    const buttonRect = button ? button.getBoundingClientRect() : null;
    return {
      found: table !== null,
      rows: table ? table.querySelectorAll('tbody tr').length : 0,
      tableTop: table ? Math.round(table.getBoundingClientRect().top) : 0,
      wrapClientWidth: wrap ? wrap.clientWidth : 0,
      wrapScrollWidth: wrap ? wrap.scrollWidth : 0,
      actionVisible: wrapRect !== null && buttonRect !== null
        && buttonRect.left >= wrapRect.left - 0.5
        && buttonRect.right <= wrapRect.right + 0.5,
      hintDisplay: hint ? getComputedStyle(hint).display : null
    };
  })()`);
  const spoilageDesktop = viewport.width >= 1440;
  assert(
    `Tablas · ${viewport.id} Actas de Merma muestra Acta A4 y pista de scroll cuando la tabla desborda`,
    spoilageClicked === true
      && spoilageReady === true
      && spoilageState.found === true
      && spoilageState.rows > 0
      && spoilageState.actionVisible === true
      && (viewport.width > 1023 || (spoilageState.tableTop > 0 && spoilageState.tableTop < viewport.height))
      && (spoilageDesktop
        ? spoilageState.wrapScrollWidth <= spoilageState.wrapClientWidth + 1
          && spoilageState.hintDisplay === 'none'
        : spoilageState.hintDisplay !== 'none'),
    formatDetails(spoilageState)
  );

  const metricsSelected = await selectSidebarTab(surface, viewport, 'metrics', 'tab-metrics');
  const metricsReady = await waitForCondition(surface, `document.querySelector('.vg-coordinator-metrics-view') !== null`);
  const breakdownClicked = await clickButtonByText(surface, 'Desglose Multidimensional');
  const breakdownReady = await waitForCondition(surface, `(() => {
    const table = document.querySelector('.metric-breakdown-table');
    return table !== null && table.querySelectorAll('tbody tr').length > 0;
  })()`, 8000);
  const breakdownState = await surface.evaluate(`(() => {
    window.scrollTo(0, 0);
    const wrap = document.querySelector('.metric-breakdown-wrap');
    const table = wrap ? wrap.querySelector('.metric-breakdown-table') : null;
    const lastHeader = table ? table.querySelector('thead th:last-child') : null;
    const hint = document.querySelector('[data-testid="breakdown-scroll-hint"]');
    const wrapRect = wrap ? wrap.getBoundingClientRect() : null;
    const headerRect = lastHeader ? lastHeader.getBoundingClientRect() : null;
    return {
      found: table !== null,
      rows: table ? table.querySelectorAll('tbody tr').length : 0,
      tableTop: table ? Math.round(table.getBoundingClientRect().top) : 0,
      wrapClientWidth: wrap ? wrap.clientWidth : 0,
      wrapScrollWidth: wrap ? wrap.scrollWidth : 0,
      lastHeaderText: lastHeader ? (lastHeader.textContent ?? '').trim() : '',
      lastHeaderVisible: wrapRect !== null && headerRect !== null
        && headerRect.right <= wrapRect.right + 0.5,
      hintDisplay: hint ? getComputedStyle(hint).display : null
    };
  })()`);
  const breakdownDesktop = viewport.width >= 1440;
  assert(
    `Tablas · ${viewport.id} Desglose Multidimensional muestra Estado SLA a 1440 y pista de scroll en pantallas estrechas`,
    metricsSelected === true
      && metricsReady === true
      && breakdownClicked === true
      && breakdownReady === true
      && breakdownState.found === true
      && breakdownState.rows > 0
      && (viewport.width > 1023 || (breakdownState.tableTop > 0 && breakdownState.tableTop < viewport.height))
      && (breakdownDesktop
        ? breakdownState.lastHeaderVisible === true
          && breakdownState.wrapScrollWidth <= breakdownState.wrapClientWidth + 1
          && breakdownState.hintDisplay === 'none'
        : breakdownState.hintDisplay !== 'none'),
    formatDetails(breakdownState)
  );
}

async function runDetailChecks(surface, viewport) {
  const selected = await selectSidebarTab(surface, viewport, 'incidents', 'tab-incidents');
  const rowsReady = await waitForCondition(surface, `document.querySelectorAll('tr.vg-incident-row').length === 4`);
  const focusedTrigger = await focusSelector(surface, '[data-testid="btn-view-detail"]');
  const clicked = await clickSelector(surface, '[data-testid="btn-view-detail"]');
  const ready = await waitForCondition(surface, `(() => {
    const modal = document.querySelector('[data-testid="incident-detail-modal"]');
    const code = document.querySelector('[data-testid="incident-detail-code"]');
    const body = document.querySelector('[data-testid="incident-detail-body"]');
    return modal !== null
      && code !== null
      && (code.textContent ?? '').trim() === '#INC-2026-0001'
      && body !== null
      && !(body.textContent ?? '').includes('Cargando el expediente');
  })()`, 8000);
  const state = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="incident-detail-modal"]');
    const body = document.querySelector('[data-testid="incident-detail-body"]');
    const rect = modal ? modal.getBoundingClientRect() : null;
    return {
      modalFound: modal !== null,
      code: (document.querySelector('[data-testid="incident-detail-code"]')?.textContent ?? '').trim(),
      bodyText: body ? (body.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 200) : '',
      rect: rect ? {
        left: Number(rect.left.toFixed(1)),
        right: Number(rect.right.toFixed(1)),
        width: Number(rect.width.toFixed(1)),
        height: Number(rect.height.toFixed(1))
      } : null
    };
  })()`);
  assert(
    `Detalle · ${viewport.id} abre ficha integral de INC-2026-0001 y carga Hospital del Mar`,
    selected === true
      && rowsReady === true
      && clicked === true
      && ready === true
      && state.modalFound === true
      && state.code === '#INC-2026-0001'
      && state.bodyText.includes('Hospital del Mar')
      && state.rect !== null
      && state.rect.left >= -0.5
      && state.rect.right <= viewport.width + 0.5,
    formatDetails(state)
  );
  const commentControl = await measureAccessibleNames(surface, ['[data-testid="comment-input"]']);
  assert(
    `Detalle · ${viewport.id} H-50-QA-09 textarea de comentario con nombre accesible`,
    commentControl.length === 1
      && commentControl[0].found === true
      && commentControl[0].visible === true
      && commentControl[0].name === 'Escribir comentario o nota técnica',
    formatDetails(commentControl)
  );
  const commentChrome = await surface.evaluate(`(() => {
    const textarea = document.querySelector('[data-testid="comment-input"]');
    if (textarea === null) return null;
    const style = getComputedStyle(textarea);
    return {
      borderColor: style.borderTopColor,
      borderWidth: parseFloat(style.borderTopWidth),
      radius: parseFloat(style.borderTopLeftRadius),
      background: style.backgroundColor
    };
  })()`);
  const commentBorderContrast = commentChrome
    ? contrastRatio(commentChrome.borderColor, commentChrome.background)
    : 0;
  assert(
    `Detalle · ${viewport.id} H-50-QA-10 textarea de comentario con borde tokenizado (>= 3:1)`,
    commentChrome !== null
      && commentBorderContrast >= 3
      && commentChrome.borderWidth >= 1
      && commentChrome.radius >= 6,
    formatDetails({ ...commentChrome, commentBorderContrast: Number(commentBorderContrast.toFixed(2)) })
  );
  const modalFocus = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="incident-detail-modal"]');
    const active = document.activeElement;
    return {
      focusInsideModal: modal !== null && active !== null && modal.contains(active),
      activeTestId: active && active.getAttribute ? (active.getAttribute('data-testid') || '') : ''
    };
  })()`);
  assert(
    `Detalle · ${viewport.id} al abrir mueve el foco al diálogo (H-50-QA-03)`,
    focusedTrigger === true && clicked === true && ready === true && modalFocus.focusInsideModal === true,
    formatDetails({ focusedTrigger, ...modalFocus })
  );

  const detailFocusableSelector = `a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])`;
  const trapSetup = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="incident-detail-modal"]');
    if (!modal) return { ok: false };
    const focusables = Array.from(modal.querySelectorAll(${JSON.stringify(detailFocusableSelector)}))
      .filter((element) => !element.hidden && (typeof element.getClientRects !== 'function' || element.getClientRects().length > 0));
    if (focusables.length < 2) return { ok: false, count: focusables.length };
    window.__detailFocusables = focusables;
    focusables[focusables.length - 1].focus();
    return { ok: true, count: focusables.length };
  })()`);
  await pressTab(surface);
  await sleep(50);
  const tabWrap = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="incident-detail-modal"]');
    const list = window.__detailFocusables || [];
    const active = document.activeElement;
    return {
      inside: modal !== null && active !== null && modal.contains(active),
      firstFocused: list.length > 0 && active === list[0],
      activeTestId: active && active.getAttribute ? (active.getAttribute('data-testid') || '') : ''
    };
  })()`);
  const shiftSetup = await surface.evaluate(`(() => {
    const list = window.__detailFocusables || [];
    if (list.length < 2) return false;
    list[0].focus();
    return document.activeElement === list[0];
  })()`);
  await pressTab(surface, true);
  await sleep(50);
  const shiftWrap = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="incident-detail-modal"]');
    const list = window.__detailFocusables || [];
    const active = document.activeElement;
    return {
      inside: modal !== null && active !== null && modal.contains(active),
      lastFocused: list.length > 0 && active === list[list.length - 1]
    };
  })()`);
  assert(
    `Detalle · ${viewport.id} atrapa Tab y Shift+Tab dentro del diálogo (H-50-QA-03)`,
    trapSetup.ok === true
      && tabWrap.inside === true && tabWrap.firstFocused === true
      && shiftSetup === true && shiftWrap.inside === true && shiftWrap.lastFocused === true,
    formatDetails({ trapSetup, tabWrap, shiftSetup, shiftWrap })
  );

  await assertSurfaceClean(surface, viewport, 'Ficha de detalle');

  const closeClicked = await clickSelector(surface, '[data-testid="incident-detail-close"]');
  const closed = await waitForCondition(surface, `(() => {
    return document.querySelector('[data-testid="incident-detail-modal"]') === null
      && document.body.style.overflow !== 'hidden';
  })()`);
  assert(
    `Detalle · ${viewport.id} cierra la ficha y libera el scroll del fondo`,
    closeClicked === true && closed === true
  );
  const restoredFocus = await waitForCondition(surface, `(() => {
    const trigger = document.querySelector('[data-testid="btn-view-detail"]');
    return trigger !== null && document.activeElement === trigger;
  })()`);
  assert(
    `Detalle · ${viewport.id} al cerrar devuelve el foco al disparador (H-50-QA-03)`,
    restoredFocus === true,
    formatDetails({ restoredFocus })
  );
}

async function runCommentModalFocusChecks(surface, viewport) {
  const selected = await selectSidebarTab(surface, viewport, 'incidents', 'tab-incidents');
  const rowsReady = await waitForCondition(surface, `document.querySelectorAll('tr.vg-incident-row').length === 4`);
  const triggerSelector = '[data-testid="btn-row-comments"]';
  const focusedTrigger = await focusSelector(surface, triggerSelector);
  const clicked = await clickSelector(surface, triggerSelector);
  const ready = await waitForCondition(surface, `(() => {
    const modal = document.querySelector('[data-testid="incident-comment-modal"]');
    const loading = document.querySelector('[data-testid="incident-comment-loading"]');
    return modal !== null
      && loading === null
      && (document.querySelector('[data-testid="incident-comment-empty"]') !== null
        || document.querySelector('[data-testid="incident-comment-thread"]') !== null
        || document.querySelector('[data-testid="incident-comment-error"]') !== null);
  })()`, 8000);
  const openedFocus = await waitForCondition(surface, `(() => {
    const modal = document.querySelector('[data-testid="incident-comment-modal"]');
    const active = document.activeElement;
    return modal !== null && active !== null && modal.contains(active);
  })()`, 2000);
  const modalState = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="incident-comment-modal"]');
    const active = document.activeElement;
    return {
      modalFound: modal !== null,
      focusInsideModal: modal !== null && active !== null && modal.contains(active),
      activeTestId: active && active.getAttribute ? (active.getAttribute('data-testid') || '') : '',
      tabIndex: modal ? modal.getAttribute('tabindex') : null
    };
  })()`);
  assert(
    `Hilo · ${viewport.id} al abrir mueve el foco al diálogo`,
    selected === true
      && rowsReady === true
      && focusedTrigger === true
      && clicked === true
      && ready === true
      && openedFocus === true
      && modalState.focusInsideModal === true
      && modalState.tabIndex === '-1',
    formatDetails({ selected, rowsReady, focusedTrigger, clicked, ready, openedFocus, ...modalState })
  );

  const focusableSelector = `a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])`;
  const trapSetup = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="incident-comment-modal"]');
    if (!modal) return { ok: false };
    const focusables = Array.from(modal.querySelectorAll(${JSON.stringify(focusableSelector)}))
      .filter((element) => !element.hidden && (typeof element.getClientRects !== 'function' || element.getClientRects().length > 0));
    if (focusables.length < 2) return { ok: false, count: focusables.length };
    window.__commentFocusables = focusables;
    focusables[focusables.length - 1].focus();
    return { ok: true, count: focusables.length };
  })()`);
  await pressTab(surface);
  await sleep(50);
  const tabWrap = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="incident-comment-modal"]');
    const list = window.__commentFocusables || [];
    const active = document.activeElement;
    return {
      inside: modal !== null && active !== null && modal.contains(active),
      firstFocused: list.length > 0 && active === list[0],
      activeTestId: active && active.getAttribute ? (active.getAttribute('data-testid') || '') : ''
    };
  })()`);
  const shiftSetup = await surface.evaluate(`(() => {
    const list = window.__commentFocusables || [];
    if (list.length < 2) return false;
    list[0].focus();
    return document.activeElement === list[0];
  })()`);
  await pressTab(surface, true);
  await sleep(50);
  const shiftWrap = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="incident-comment-modal"]');
    const list = window.__commentFocusables || [];
    const active = document.activeElement;
    return {
      inside: modal !== null && active !== null && modal.contains(active),
      lastFocused: list.length > 0 && active === list[list.length - 1]
    };
  })()`);
  assert(
    `Hilo · ${viewport.id} atrapa Tab y Shift+Tab dentro del diálogo`,
    trapSetup.ok === true
      && tabWrap.inside === true && tabWrap.firstFocused === true
      && shiftSetup === true && shiftWrap.inside === true && shiftWrap.lastFocused === true,
    formatDetails({ trapSetup, tabWrap, shiftSetup, shiftWrap })
  );

  await assertSurfaceClean(surface, viewport, 'Hilo de conversación');

  const closeClicked = await clickSelector(surface, '[data-testid="incident-comment-close"]');
  const closed = await waitForCondition(surface, `(() => {
    return document.querySelector('[data-testid="incident-comment-modal"]') === null
      && document.body.style.overflow !== 'hidden';
  })()`);
  assert(
    `Hilo · ${viewport.id} cierra el diálogo y libera el scroll del fondo`,
    closeClicked === true && closed === true
  );
  const restoredFocus = await waitForCondition(surface, `(() => {
    const trigger = document.querySelector('[data-testid="btn-row-comments"]');
    return trigger !== null && document.activeElement === trigger;
  })()`);
  assert(
    `Hilo · ${viewport.id} al cerrar devuelve el foco al disparador`,
    restoredFocus === true,
    formatDetails({ restoredFocus })
  );
}

async function runNotificationModalFocusChecks(surface, viewport) {
  const triggerSelector = '[data-testid="open-notification-center"]';
  const focusedTrigger = await focusSelector(surface, triggerSelector);
  const clicked = await clickSelector(surface, triggerSelector);
  const ready = await waitForCondition(surface, `document.querySelector('[data-testid="notification-center-dialog"]') !== null`, 8000);
  const openedFocus = await waitForCondition(surface, `(() => {
    const modal = document.querySelector('[data-testid="notification-center-dialog"]');
    const active = document.activeElement;
    return modal !== null && active !== null && modal.contains(active);
  })()`, 2000);
  const modalState = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="notification-center-dialog"]');
    const active = document.activeElement;
    return {
      modalFound: modal !== null,
      focusInsideModal: modal !== null && active !== null && modal.contains(active),
      activeTestId: active && active.getAttribute ? (active.getAttribute('data-testid') || '') : '',
      tabIndex: modal ? modal.getAttribute('tabindex') : null
    };
  })()`);
  assert(
    `Notificaciones · ${viewport.id} al abrir mueve el foco al diálogo`,
    focusedTrigger === true
      && clicked === true
      && ready === true
      && openedFocus === true
      && modalState.focusInsideModal === true
      && modalState.tabIndex === '-1',
    formatDetails({ focusedTrigger, clicked, ready, openedFocus, ...modalState })
  );

  const focusableSelector = `a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])`;
  const trapSetup = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="notification-center-dialog"]');
    if (!modal) return { ok: false };
    const focusables = Array.from(modal.querySelectorAll(${JSON.stringify(focusableSelector)}))
      .filter((element) => !element.hidden && (typeof element.getClientRects !== 'function' || element.getClientRects().length > 0));
    if (focusables.length < 2) return { ok: false, count: focusables.length };
    window.__notificationFocusables = focusables;
    focusables[focusables.length - 1].focus();
    return { ok: true, count: focusables.length };
  })()`);
  await pressTab(surface);
  await sleep(50);
  const tabWrap = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="notification-center-dialog"]');
    const list = window.__notificationFocusables || [];
    const active = document.activeElement;
    return {
      inside: modal !== null && active !== null && modal.contains(active),
      firstFocused: list.length > 0 && active === list[0],
      activeTestId: active && active.getAttribute ? (active.getAttribute('data-testid') || '') : ''
    };
  })()`);
  const shiftSetup = await surface.evaluate(`(() => {
    const list = window.__notificationFocusables || [];
    if (list.length < 2) return false;
    list[0].focus();
    return document.activeElement === list[0];
  })()`);
  await pressTab(surface, true);
  await sleep(50);
  const shiftWrap = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="notification-center-dialog"]');
    const list = window.__notificationFocusables || [];
    const active = document.activeElement;
    return {
      inside: modal !== null && active !== null && modal.contains(active),
      lastFocused: list.length > 0 && active === list[list.length - 1]
    };
  })()`);
  assert(
    `Notificaciones · ${viewport.id} atrapa Tab y Shift+Tab dentro del diálogo`,
    trapSetup.ok === true
      && tabWrap.inside === true && tabWrap.firstFocused === true
      && shiftSetup === true && shiftWrap.inside === true && shiftWrap.lastFocused === true,
    formatDetails({ trapSetup, tabWrap, shiftSetup, shiftWrap })
  );

  await assertSurfaceClean(surface, viewport, 'Centro de Notificaciones');

  const closeClicked = await clickSelector(surface, '[data-testid="btn-close-notification-center"]');
  const closed = await waitForCondition(surface, `(() => {
    return document.querySelector('[data-testid="notification-center-dialog"]') === null
      && document.body.style.overflow !== 'hidden';
  })()`);
  assert(
    `Notificaciones · ${viewport.id} cierra el diálogo y libera el scroll del fondo`,
    closeClicked === true && closed === true
  );
  const restoredFocus = await waitForCondition(surface, `(() => {
    const trigger = document.querySelector('[data-testid="open-notification-center"]');
    return trigger !== null && document.activeElement === trigger;
  })()`);
  assert(
    `Notificaciones · ${viewport.id} al cerrar devuelve el foco al disparador`,
    restoredFocus === true,
    formatDetails({ restoredFocus })
  );
}

async function runExecutiveReportChecks(surface, viewport) {
  const selected = await selectSidebarTab(surface, viewport, 'metrics', 'tab-metrics');
  const metricsReady = await waitForCondition(surface, `document.querySelector('.vg-coordinator-metrics-view') !== null`);
  const clicked = await clickButtonByText(surface, 'Generar Informe Ejecutivo');
  const ready = await waitForCondition(surface, `(() => {
    const sheet = document.querySelector('.executive-report-sheet');
    const actions = document.querySelector('.executive-report-actions');
    return sheet !== null && actions !== null;
  })()`, 8000);
  assert(
    `Informe · ${viewport.id} abre ExecutiveReportModal con hoja y acciones`,
    selected === true && metricsReady === true && clicked === true && ready === true
  );

  const headerLayout = await surface.evaluate(`(() => {
    const actions = document.querySelector('.executive-report-actions');
    const group = actions ? actions.querySelector('.executive-report-actions__buttons') : null;
    const buttons = group ? Array.from(group.querySelectorAll('button')) : [];
    const rectOf = (element) => {
      const rect = element.getBoundingClientRect();
      return { top: rect.top, left: rect.left, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    };
    const actionsRect = actions ? rectOf(actions) : null;
    return {
      actions: actionsRect,
      actionsClientWidth: actions ? actions.clientWidth : 0,
      actionsScrollWidth: actions ? actions.scrollWidth : 0,
      buttons: buttons.map((button) => ({
        ...rectOf(button),
        clientWidth: button.clientWidth,
        scrollWidth: button.scrollWidth
      }))
    };
  })()`);
  const headerButtons = headerLayout ? headerLayout.buttons : [];
  const desktopButtonsInOneRow = viewport.width < 1024
    || (headerButtons.length === 2 && Math.abs(headerButtons[0].top - headerButtons[1].top) <= 1);
  const headerButtonsContained = headerLayout !== null
    && headerLayout.actions !== null
    && headerLayout.actionsScrollWidth <= headerLayout.actionsClientWidth + 1
    && headerButtons.length === 2
    && headerButtons.every((button) => button.left >= headerLayout.actions.left - 0.5
      && button.right <= headerLayout.actions.right + 0.5
      && button.left >= -0.5
      && button.right <= viewport.width + 0.5
      && button.scrollWidth <= button.clientWidth + 1);
  assert(
    `Informe · ${viewport.id} cabecera sin apilar en escritorio y sin recortar botones`,
    desktopButtonsInOneRow && headerButtonsContained,
    formatDetails(headerLayout)
  );

  let printState = null;
  try {
    await surface.send('Emulation.setEmulatedMedia', { media: 'print' });
    await sleep(100);
    printState = await surface.evaluate(`(() => {
      const zone = document.querySelector('.executive-report-print-zone');
      const sheet = document.querySelector('.executive-report-sheet');
      const actions = document.querySelector('.executive-report-actions');
      const shell = document.querySelector('.vg-coord-shell');
      const styleOf = (element) => (element ? getComputedStyle(element) : null);
      const zoneStyle = styleOf(zone);
      const sheetStyle = styleOf(sheet);
      const actionsStyle = styleOf(actions);
      const shellStyle = styleOf(shell);
      return {
        zoneVisibility: zoneStyle ? zoneStyle.visibility : null,
        zonePosition: zoneStyle ? zoneStyle.position : null,
        sheetVisibility: sheetStyle ? sheetStyle.visibility : null,
        sheetBackground: sheetStyle ? sheetStyle.backgroundColor : null,
        actionsDisplay: actionsStyle ? actionsStyle.display : null,
        shellVisibility: shellStyle ? shellStyle.visibility : null,
        bodyVisibility: getComputedStyle(document.body).visibility
      };
    })()`);
  } finally {
    await surface.send('Emulation.setEmulatedMedia', { media: '' });
  }

  assert(
    `Informe · ${viewport.id} @media print aísla la hoja A4, oculta acciones y fondo`,
    printState !== null
      && printState.zoneVisibility === 'visible'
      && printState.zonePosition === 'absolute'
      && printState.sheetVisibility === 'visible'
      && printState.sheetBackground === 'rgb(255, 255, 255)'
      && printState.actionsDisplay === 'none'
      && printState.shellVisibility === 'hidden',
    formatDetails(printState)
  );

  await pressEscape(surface);
  const closedByEscape = await waitForCondition(surface, `document.querySelector('.executive-report-sheet') === null`);
  const reopenedClicked = await clickButtonByText(surface, 'Generar Informe Ejecutivo');
  const reopenedReady = await waitForCondition(surface, `document.querySelector('.executive-report-sheet') !== null`);
  const closeClicked = await clickButtonByText(surface, 'Cerrar', '.executive-report-actions');
  const closed = await waitForCondition(surface, `document.querySelector('.executive-report-sheet') === null`);
  assert(
    `Informe · ${viewport.id} cierra ExecutiveReportModal con Escape y con el botón Cerrar`,
    closedByEscape === true && reopenedClicked === true && reopenedReady === true && closeClicked === true && closed === true
  );
  await assertSurfaceClean(surface, viewport, 'Informe Ejecutivo');
}

async function runLoginChecks(cdp, viewport) {
  const surface = await openSurface(cdp, viewport, '/harness.html?login=1');
  try {
    const ready = await waitForCondition(
      surface,
      `document.querySelector('.vg-coord-login') !== null
        && document.querySelector('#coord-email') !== null
        && document.querySelector('#coord-password') !== null`,
      6000
    );
    assert(
      `${viewport.id} · H-50-QA-07 login de Coordinador montado en State A`,
      ready
    );
    if (!ready) {
      return;
    }

    const state = await surface.evaluate(`(() => {
      const card = document.querySelector('.vg-coord-login');
      const email = document.querySelector('#coord-email');
      const password = document.querySelector('#coord-password');
      const submit = document.querySelector('.vg-coord-login__submit');
      const heading = card ? card.querySelector('h1') : null;
      const cardRect = card ? card.getBoundingClientRect() : null;
      const measure = (element) => {
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          width: Number(rect.width.toFixed(1)),
          height: Number(rect.height.toFixed(1)),
          left: Number(rect.left.toFixed(1)),
          right: Number(rect.right.toFixed(1)),
          fontSize: parseFloat(style.fontSize),
          minHeight: style.minHeight
        };
      };
      return {
        shellPresent: document.querySelector('.vg-coord-shell') !== null,
        headingTag: heading ? heading.tagName : null,
        headingText: heading ? (heading.innerText || '').trim() : '',
        email: measure(email),
        password: measure(password),
        submit: measure(submit),
        card: cardRect ? {
          left: Number(cardRect.left.toFixed(1)),
          right: Number(cardRect.right.toFixed(1)),
          width: Number(cardRect.width.toFixed(1))
        } : null,
        documentScrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        bodyScrollWidth: document.body.scrollWidth
      };
    })()`);

    assert(
      `${viewport.id} · H-50-QA-07 login: State A con campos, botón y sin cáscara autenticada`,
      state.shellPresent === false
        && state.headingTag === 'H1'
        && state.headingText.includes('Panel de Coordinación')
        && state.email !== null
        && state.password !== null
        && state.submit !== null
        && state.card !== null
        && state.card.left >= 0
        && state.card.right <= viewport.width + 1,
      formatDetails(state)
    );
    assert(
      `${viewport.id} · H-50-QA-07 login: campos y botón de envío >= 44 px de alto`,
      state.email !== null
        && state.password !== null
        && state.submit !== null
        && state.email.height >= 44 - 0.5
        && state.password.height >= 44 - 0.5
        && state.submit.height >= 44 - 0.5,
      formatDetails(state)
    );
    if (viewport.width < 768) {
      assert(
        `${viewport.id} · H-50-QA-07 login móvil: campos a 16px o más y sin desbordamiento`,
        state.email !== null
          && state.password !== null
          && state.email.fontSize >= 16
          && state.password.fontSize >= 16
          && state.documentScrollWidth <= state.clientWidth + 1
          && state.bodyScrollWidth <= state.clientWidth + 1,
        formatDetails(state)
      );
    } else {
      assert(
        `${viewport.id} · H-50-QA-07 login: sin desbordamiento horizontal en escritorio`,
        state.documentScrollWidth <= state.clientWidth + 1
          && state.bodyScrollWidth <= state.clientWidth + 1,
        formatDetails(state)
      );
    }

    await sleep(120);
    assert(
      `${viewport.id} · H-50-QA-07 login: cero errores de consola, excepciones y errores de log`,
      surface.consoleErrors.length === 0
        && surface.exceptions.length === 0
        && surface.logErrors.length === 0,
      formatDetails({
        consoleErrors: surface.consoleErrors,
        exceptions: surface.exceptions,
        logErrors: surface.logErrors
      })
    );
  } finally {
    await surface.close();
  }
}

async function runViewport(cdp, viewport) {
  console.log(`\n--- Viewport ${viewport.id} (${viewport.width} x ${viewport.height}) ---`);
  const surface = await openSurface(cdp, viewport);

  try {
    const baseline = await measureDocument(surface);
    assert(
      `${viewport.id} · viewport real ${viewport.width}x${viewport.height} sin scroll horizontal`,
      baseline.viewportWidth === viewport.width
        && baseline.viewportHeight === viewport.height
        && baseline.clientWidth === viewport.width
        && baseline.documentScrollWidth <= baseline.clientWidth
        && baseline.bodyScrollWidth <= baseline.clientWidth,
      formatDetails(baseline)
    );

    assert(
      `${viewport.id} · ningún elemento visible se sale del viewport`,
      baseline.offenders.length === 0,
      formatDetails(baseline.offenders)
    );

    const shell = await measureElement(surface, '.vg-coord-shell');
    const topbar = await measureElement(surface, '.vg-topbar');
    assert(
      `${viewport.id} · cáscara .vg-coord-shell y topbar presentes y contenidas`,
      shell.found === true
        && shell.left >= -0.5
        && shell.right <= viewport.width + 0.5
        && topbar.found === true
        && topbar.left >= -0.5
        && topbar.right <= viewport.width + 0.5
        && topbar.height >= 56,
      formatDetails({ shell, topbar })
    );

    await runTopbarChecks(surface, viewport);
    await runBannerChecks(surface, viewport);
    await runTableChecks(surface, viewport);
    await runKpiChecks(surface, viewport);
    await runPollingChecks(surface, viewport);

    if (viewport.drawer) {
      await runDrawerChecks(surface, viewport);
    } else {
      await runDesktopSidebarChecks(surface, viewport);
    }

    await runChartChecks(surface, viewport);
    await runMapChecks(surface, viewport);
    await runSparePartsChecks(surface, viewport);
    await runSparePartsCatalogChecks(surface, viewport);
    await runRefundsChecks(surface, viewport);
    await runAuditChecks(surface, viewport);
    await runAdminChecks(surface, viewport);
    await runAbsencesChecks(surface, viewport);
    await runPlanogramChecks(surface, viewport);
    await runProductLoadingChecks(surface, viewport);
    await runPreventiveChecks(surface, viewport);
    await runWideTableChecks(surface, viewport);
    await runDetailChecks(surface, viewport);
    await runCommentModalFocusChecks(surface, viewport);
    await runNotificationModalFocusChecks(surface, viewport);
    await runExecutiveReportChecks(surface, viewport);

    await sleep(120);
    assert(
      `${viewport.id} · cero errores de consola, excepciones y errores de log`,
      surface.consoleErrors.length === 0
        && surface.exceptions.length === 0
        && surface.logErrors.length === 0,
      formatDetails({
        consoleErrors: surface.consoleErrors,
        exceptions: surface.exceptions,
        logErrors: surface.logErrors
      })
    );
  } finally {
    await surface.close();
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 7. Ejecución
// ─────────────────────────────────────────────────────────────────────────

let cdp = null;

try {
  cdp = await connectDevTools(devToolsUrl);

  console.log('--- Hojas A4 @media print ---');
  checkPrintSheets();

  for (const viewport of VIEWPORTS) {
    await runLoginChecks(cdp, viewport);
    await runViewport(cdp, viewport);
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
  console.log(' RESULTADO: 100% EN VERDE. LAYOUT M44 CERTIFICADO EN LOS 4 VIEWPORTS.');
  console.log('======================================================================\n');
  process.exit(0);
}

console.log(' RESULTADO: FALLO EN LA CERTIFICACIÓN VISUAL Y RESPONSIVA M44.');
console.log('======================================================================\n');
process.exit(1);
