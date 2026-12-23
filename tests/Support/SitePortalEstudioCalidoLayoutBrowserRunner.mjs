/**
 * VendGuard - Certificación visual y responsiva M46 · Portal de Sede B2B
 * «Estudio Cálido» (T-M46-08)
 *
 * Monta la aplicación real (`App` -> `LocationPortalView`) con los estilos de
 * producción y una API simulada en `window.fetch` dentro de Chromium headless,
 * y certifica la superficie B2B en los cuatro viewports objetivo:
 *
 *   - 1440 x 900
 *   - 1280 x 720
 *   - 768 x 1024
 *   - 360 x 800
 *
 * Cobertura funcional y visual:
 *   - State A (login) y State B autenticado con barra superior consolidada,
 *     botones compactos >= 44 px bajo 640 px y cabecera editorial única.
 *   - 4 pestañas en fila única desplazable a 360 px.
 *   - Pestaña Máquinas: reporte de avería + aviso Art. V.5 (`E4`) para
 *     archivo > 5 MB y formato inválido; error no destructivo `Q4 + Q8` (`E1`).
 *   - Pestaña Control Higiénico: tabla de 7 columnas dentro de `.vg-table-wrap`,
 *     `Q8`, `Q4`, `E2` (respuesta tardía de certificado) y `@media print`
 *     de `.vg-cert-printable-container` con cierre por Escape.
 *   - Pestaña Reintegros: modal `refund-pin-modal` a 360 x 800 y teclado PIN.
 *   - Pestaña Histórico: KPIs, tabla y selector de mes.
 *   - Deep link `?site=SEDE-BCN-02&ticket=INC-2026-0042` (`E3`) en cada viewport.
 *   - Cero errores JS, cero desbordamiento horizontal y cero emojis en
 *     `innerText` en todas las superficies.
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
const HARNESS_PATH = join(PROJECT_ROOT, 'tests', 'frontend', 'site_portal_estudio_calido_layout_harness.html');

const VIEWPORTS = [
  { id: '1440x900', width: 1440, height: 900, mobile: false },
  { id: '1280x720', width: 1280, height: 720, mobile: false },
  { id: '768x1024', width: 768, height: 1024, mobile: false },
  { id: '360x800', width: 360, height: 800, mobile: true }
];

const SITE_CODE = 'SEDE-BCN-01';
const ACCESS_CODE = 'K7M4P-2QX9R';
const DEEP_LINK_SITE_CODE = 'SEDE-BCN-02';
const DEEP_LINK_TICKET = 'INC-2026-0042';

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

function durationsMs(value) {
  return String(value ?? '')
    .split(',')
    .map((part) => {
      const token = part.trim();
      if (token.endsWith('ms')) return Number.parseFloat(token);
      if (token.endsWith('s')) return Number.parseFloat(token) * 1000;
      return Number.NaN;
    });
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
  notExecutable('No se encontró Chrome, Edge ni Chromium. Define VENDGUARD_CHROME_PATH para certificar el layout M46.');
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

  if (!target.startsWith(assetsRoot + sep) || !existsSync(target) || !readFileSyncSafe(target)) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('not_found');
    return;
  }

  serveFile(response, target);
}

function readFileSyncSafe(filePath) {
  try {
    return readFileSync(filePath).length > 0;
  } catch {
    return false;
  }
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');

  if (url.pathname === '/harness.html' || url.pathname === '/site_portal_estudio_calido_layout_harness.html') {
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
console.log(' VENDGUARD · Certificación visual y responsiva M46 · Portal de Sede «Estudio Cálido» (T-M46-08)');
console.log(` Navegador: ${browserPath}`);
console.log(' Viewports: 1440x900 · 1280x720 · 768x1024 · 360x800');
console.log(' Categoría: new_engine (canal propio, fuera de la batería hermética)');
console.log('======================================================================\n');

// ─────────────────────────────────────────────────────────────────────────
// 3. Lanzar Chromium y conectar por DevTools
// ─────────────────────────────────────────────────────────────────────────

const profileDirectory = mkdtempSync(join(tmpdir(), 'vendguard-m46-portal-'));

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

const cdp = await connectDevTools(devToolsUrl);

async function openSurface(viewport, urlPath = '/harness.html') {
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
    throw new Error(`El arnés M46 no terminó de cargar. Estado: ${JSON.stringify(state)}`);
  }

  const state = await evaluate('window.__harnessState ?? {}');
  if (state.initialized !== true || state.error !== null) {
    throw new Error(`El arnés M46 falló al montar la App: ${JSON.stringify(state)}`);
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

async function clickByText(surface, scopeSelector, text) {
  return surface.evaluate(`(() => {
    const scope = document.querySelector(${JSON.stringify(scopeSelector)}) || document;
    const candidates = [...scope.querySelectorAll('button, a')];
    const target = candidates.find((element) => {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const label = (element.innerText || element.textContent || '').replace(/\\s+/g, ' ').trim();
      return label.includes(${JSON.stringify(text)});
    });
    if (!target) return false;
    target.click();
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

async function measureEmoji(surface) {
  return surface.evaluate(`(() => {
    const text = document.body.innerText || '';
    const pattern = /[\\p{Extended_Pictographic}★✕✓✗✘]/gu;
    const matches = text.match(pattern) || [];
    return { matches: matches.slice(0, 12), count: matches.length };
  })()`);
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
    `${viewport.id} · ${label}: cero emojis en innerText`,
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
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      overflowX: style.overflowX,
      display: style.display,
      visibility: style.visibility
    };
  })()`);
}

async function loginThroughForm(surface, siteCode, accessCode) {
  await setInput(surface, '#site-code-input', siteCode);
  await setInput(surface, '#access-code-input', accessCode);
  await surface.evaluate(`document.querySelector('#site-code-input').closest('form').requestSubmit()`);
}

async function countRequests(surface, pathFragment, method = null) {
  return surface.evaluate(`(() => window.__requests.filter((request) => request.url.includes(${JSON.stringify(pathFragment)})${method === null ? '' : ` && request.method === ${JSON.stringify(method)}`}).length)()`);
}

// ─────────────────────────────────────────────────────────────────────────
// 5. Superficie principal por viewport
// ─────────────────────────────────────────────────────────────────────────

async function runViewport(surface, viewport) {
  const wide = viewport.width > 640;
  console.log(`\n── ${viewport.id} · Portal de Sede B2B «Estudio Cálido» ──`);

  // 5.1 State A · login
  const harnessState = await surface.evaluate('window.__harnessState');
  assert(
    `${viewport.id} · arnés monta App real sin sesión previa (State A)`,
    harnessState?.initialized === true && harnessState.loginForm === true && harnessState.authenticated === false,
    formatDetails(harnessState)
  );

  const loginA = await surface.evaluate(`(() => {
    const form = document.querySelector('.vg-location-portal-login');
    const submit = form ? form.querySelector('button[type="submit"]') : null;
    const guide = document.querySelector('[data-testid="link-role-guide-login-sede"]');
    const rect = form ? form.getBoundingClientRect() : null;
    return {
      form: form !== null,
      siteInput: document.querySelector('#site-code-input') !== null,
      accessInput: document.querySelector('#access-code-input') !== null,
      submitLabel: submit ? (submit.innerText || '').trim() : '',
      guide: guide !== null,
      profileBarVisible: document.querySelector('.vg-profile-bar') !== null
        && getComputedStyle(document.querySelector('.vg-profile-bar')).display !== 'none',
      navbarSite: document.querySelector('.vg-navbar--site-session') !== null,
      formLeft: rect ? Number(rect.left.toFixed(1)) : null,
      formRight: rect ? Number(rect.right.toFixed(1)) : null,
      formWidth: rect ? Number(rect.width.toFixed(1)) : null
    };
  })()`);
  assert(
    `${viewport.id} · State A muestra formulario de acceso con sitio y clave de centro`,
    loginA.form && loginA.siteInput && loginA.accessInput && loginA.submitLabel.includes('Acceder a mi sede') && loginA.guide,
    formatDetails(loginA)
  );
  assert(
    `${viewport.id} · State A conserva barra de perfiles y no muestra la barra de sede`,
    loginA.profileBarVisible === true && loginA.navbarSite === false,
    formatDetails(loginA)
  );
  assert(
    `${viewport.id} · State A cabe en el viewport sin recorte`,
    loginA.formWidth > 0 && loginA.formLeft >= -0.5 && loginA.formRight <= viewport.width + 0.5,
    formatDetails(loginA)
  );
  await assertSurfaceClean(surface, viewport, 'State A login');

  // H-50-QA-11 · reduced-motion en la cáscara de login (selector y botones de perfil)
  await surface.send('Emulation.setEmulatedMedia', {
    media: '',
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
  });
  const reducedProfile = await surface.evaluate(`(() => {
    const select = document.querySelector('select.vg-profile-tabs__select');
    const buttons = [...document.querySelectorAll('.vg-profile-tab-btn')];
    return {
      selectFound: select !== null,
      selectDuration: select ? getComputedStyle(select).transitionDuration : null,
      buttonCount: buttons.length,
      buttonDurations: buttons.map((button) => getComputedStyle(button).transitionDuration)
    };
  })()`);
  await surface.send('Emulation.setEmulatedMedia', { media: '', features: [] });
  const reducedDurations = [
    ...durationsMs(reducedProfile.selectDuration ?? ''),
    ...reducedProfile.buttonDurations.flatMap((value) => durationsMs(value))
  ];
  assert(
    `${viewport.id} · H-50-QA-11 reduced-motion anula las transiciones del selector y botones de perfil`,
    reducedProfile.selectFound === true
      && reducedProfile.buttonCount === 4
      && reducedDurations.length === 5
      && reducedDurations.every((duration) => Number.isFinite(duration) && duration === 0),
    formatDetails({ ...reducedProfile, reducedDurations })
  );

  // H-50-QA-11 · login de sede fallido: el foco pasa al mensaje de error
  await surface.evaluate('window.__harnessFlags.rejectSiteLogin = true');
  await loginThroughForm(surface, SITE_CODE, 'XXXXX-XXXXX');
  const loginErrorFocused = await waitForCondition(
    surface,
    `(() => {
      const alert = document.querySelector('.vg-location-portal-login [role="alert"]');
      return alert !== null && document.activeElement === alert;
    })()`,
    5000
  );
  const loginErrorState = await surface.evaluate(`(() => {
    const alert = document.querySelector('.vg-location-portal-login [role="alert"]');
    const active = document.activeElement;
    return {
      found: alert !== null,
      role: alert ? alert.getAttribute('role') : null,
      tabIndex: alert ? alert.getAttribute('tabindex') : null,
      text: alert ? (alert.innerText || '').replace(/\\s+/g, ' ').trim() : '',
      activeTag: active ? active.tagName : null,
      activeRole: active ? active.getAttribute('role') : null,
      focused: alert !== null && active === alert
    };
  })()`);
  await surface.evaluate('window.__harnessFlags.rejectSiteLogin = false');
  assert(
    `${viewport.id} · H-50-QA-11 login de sede inválido muestra el error y mueve el foco al alert`,
    loginErrorFocused === true
      && loginErrorState.found === true
      && loginErrorState.role === 'alert'
      && loginErrorState.tabIndex === '-1'
      && loginErrorState.focused === true
      && loginErrorState.activeRole === 'alert'
      && loginErrorState.text.includes('Código o clave no reconocidos'),
    formatDetails(loginErrorState)
  );

  // 5.2 State B · login real por formulario
  await loginThroughForm(surface, SITE_CODE, ACCESS_CODE);
  const loggedIn = await waitFor(
    surface,
    `document.querySelectorAll('.vg-machine-card').length === 3 && document.querySelectorAll('.vg-location-portal-tabs .vg-btn').length === 4`,
    `${viewport.id} · login real por formulario entra al State B y carga 3 máquinas`
  );

  const loginRequests = await surface.evaluate('window.__requests');
  const loginPost = loginRequests.find((request) => request.path === '/api/auth/site-login'
    && request.method === 'POST'
    && request.body?.access_code === ACCESS_CODE);
  assert(
    `${viewport.id} · login envía site_code y access_code al endpoint de sede`,
    loginPost?.body?.site_code === SITE_CODE && loginPost?.body?.access_code === ACCESS_CODE
      && loginRequests.some((request) => request.path === `/api/locations/${SITE_CODE}/machines`),
    formatDetails(loginPost ?? null)
  );

  const shell = await surface.evaluate(`(() => {
    const profileBar = document.querySelector('.vg-profile-bar');
    const navbar = document.querySelector('.vg-navbar');
    const header = document.querySelector('.vg-location-portal-header');
    const tabs = [...document.querySelectorAll('.vg-location-portal-tabs .vg-btn')];
    const select = document.querySelector('[data-testid="profile-view-select"]');
    const guide = document.querySelector('[data-testid="navbar-btn-role-guide"]');
    const credentials = document.querySelector('[data-testid="profile-credentials-toggle"]');
    const logout = navbar ? navbar.querySelector('[data-testid="navbar-logout"]') : null;
    const rectOf = (element) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        left: Number(rect.left.toFixed(1)),
        right: Number(rect.right.toFixed(1)),
        top: Number(rect.top.toFixed(1)),
        bottom: Number(rect.bottom.toFixed(1)),
        width: Number(rect.width.toFixed(1)),
        height: Number(rect.height.toFixed(1)),
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth
      };
    };
    const styles = (element) => {
      if (!element) return null;
      const style = getComputedStyle(element);
      return {
        display: style.display,
        flexWrap: style.flexWrap,
        overflowX: style.overflowX,
        whiteSpace: style.whiteSpace,
        position: style.position
      };
    };
    const compactLabels = [...document.querySelectorAll('.vg-navbar .vg-navbar__compact-label')].map((label) => {
      const style = getComputedStyle(label);
      return {
        text: label.textContent.trim(),
        position: style.position,
        width: style.width,
        height: style.height,
        clip: style.clip,
        overflow: style.overflow
      };
    });
    let selectTextFit = null;
    if (select) {
      const clone = select.cloneNode(true);
      clone.removeAttribute('data-testid');
      clone.setAttribute('aria-hidden', 'true');
      clone.style.position = 'absolute';
      clone.style.visibility = 'hidden';
      clone.style.width = 'auto';
      clone.style.maxWidth = 'none';
      clone.style.flex = 'none';
      clone.style.minWidth = '0';
      select.parentNode.appendChild(clone);
      const needed = Number(clone.getBoundingClientRect().width.toFixed(1));
      clone.remove();
      const selected = select.options[select.selectedIndex] ? select.options[select.selectedIndex].text : '';
      selectTextFit = {
        needed,
        actual: Number(select.getBoundingClientRect().width.toFixed(1)),
        selectedText: selected.trim()
      };
    }
    return {
      profileBar: profileBar === null || getComputedStyle(profileBar).display === 'none' ? null : profileBar.className,
      navbarSite: navbar ? navbar.classList.contains('vg-navbar--site-session') : false,
      navbarHeight: navbar ? Number(navbar.getBoundingClientRect().height.toFixed(1)) : null,
      headerCount: document.querySelectorAll('.vg-location-portal-header').length,
      headerText: header ? (header.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 220) : '',
      legacyRoleGuide: document.querySelector('[data-testid="btn-role-guide-location"]') !== null,
      slaTier: document.querySelector('[data-testid="location-portal-sla-tier"]') !== null,
      tabsCount: tabs.length,
      tabsTexts: tabs.map((tab) => (tab.innerText || '').replace(/\\s+/g, ' ').trim()),
      activeTabs: tabs.filter((tab) => tab.classList.contains('vg-btn-tab-active')).length,
      tabsTop: tabs.map((tab) => Number(tab.getBoundingClientRect().top.toFixed(1))),
      tabsRect: rectOf(document.querySelector('.vg-location-portal-tabs')),
      tabsStyle: styles(document.querySelector('.vg-location-portal-tabs')),
      tabButtons: tabs.map(rectOf),
      select: select ? { value: select.value, rect: rectOf(select), display: getComputedStyle(select).display } : null,
      selectTextFit,
      guide: guide ? rectOf(guide) : null,
      guideLabel: guide ? (guide.getAttribute('aria-label') || guide.getAttribute('title') || '') : '',
      hasCompactLabel: guide ? guide.querySelector('.vg-navbar__compact-label') !== null : false,
      credentials: credentials ? rectOf(credentials) : null,
      logout: logout ? rectOf(logout) : null,
      compactLabels,
      isWide: ${wide}
    };
  })()`);

  assert(
    `${viewport.id} · State B reemplaza la barra de perfiles por la barra consolidada de sede`,
    shell.profileBar === null && shell.navbarSite === true && shell.select !== null,
    formatDetails({ profileBar: shell.profileBar, navbarSite: shell.navbarSite, select: shell.select })
  );
  assert(
    `${viewport.id} · Selector de perfil visible y en modo portal`,
    shell.select !== null && shell.select.display !== 'none' && shell.select.value === 'portal'
      && shell.select.rect.left >= -0.5 && shell.select.rect.right <= viewport.width + 0.5,
    formatDetails(shell.select)
  );
  assert(
    `${viewport.id} · Cabecera editorial única con sede, estado y nivel SLA`,
    shell.headerCount === 1 && shell.legacyRoleGuide === false && shell.slaTier === true
      && shell.headerText.includes(SITE_CODE) && shell.headerText.includes('Hospital del Mar'),
    formatDetails({ count: shell.headerCount, legacy: shell.legacyRoleGuide, sla: shell.slaTier, text: shell.headerText })
  );
  assert(
    `${viewport.id} · 4 pestañas del portal presentes (Máquinas, Control Higiénico, Reintegros, Histórico)`,
    shell.tabsCount === 4 && shell.activeTabs === 1
      && shell.tabsTexts.some((text) => text.includes('Máquinas'))
      && shell.tabsTexts.some((text) => text.includes('Control Higiénico'))
      && shell.tabsTexts.some((text) => text.includes('Reintegros'))
      && shell.tabsTexts.some((text) => text.includes('Histórico')),
    formatDetails({ texts: shell.tabsTexts, active: shell.activeTabs })
  );

  const uniqueTops = new Set(shell.tabsTop.map((top) => Math.round(top))).size;
  assert(
    `${viewport.id} · 4 pestañas en fila única sin salto de línea`,
    shell.tabsCount === 4 && uniqueTops === 1
      && shell.tabsStyle.display === 'flex' && shell.tabsStyle.flexWrap === 'nowrap'
      && (shell.tabsStyle.overflowX === 'auto' || shell.tabsStyle.overflowX === 'scroll')
      && shell.tabButtons.every((rect) => rect.top >= shell.tabsRect.top - 1 && rect.bottom <= shell.tabsRect.bottom + 1),
    formatDetails({ tops: shell.tabsTop, style: shell.tabsStyle, rect: shell.tabsRect })
  );
  assert(
    `${viewport.id} · banda de pestañas contenida en el viewport`,
    shell.tabsRect.left >= -0.5 && shell.tabsRect.right <= viewport.width + 0.5
      && shell.tabsRect.width > 0,
    formatDetails(shell.tabsRect)
  );
  if (wide) {
    assert(
      `${viewport.id} · las 4 pestañas caben en su banda sin scroll horizontal en tableta/escritorio`,
      shell.tabsRect.scrollWidth <= shell.tabsRect.clientWidth + 1
        && shell.tabButtons.every((rect) => rect.right <= shell.tabsRect.right + 1),
      formatDetails({ scrollWidth: shell.tabsRect.scrollWidth, clientWidth: shell.tabsRect.clientWidth, tabs: shell.tabButtons })
    );
  } else {
    assert(
      `${viewport.id} · pestañas desplazables horizontalmente a 360 px (scrollWidth > clientWidth)`,
      shell.tabsRect.scrollWidth > shell.tabsRect.clientWidth,
      formatDetails({ scrollWidth: shell.tabsRect.scrollWidth, clientWidth: shell.tabsRect.clientWidth })
    );
    assert(
      `${viewport.id} · selector de perfil muestra «Responsable Sede» completo sin recorte`,
      shell.selectTextFit !== null
        && shell.selectTextFit.selectedText.includes('Responsable Sede')
        && shell.selectTextFit.actual + 0.5 >= shell.selectTextFit.needed,
      formatDetails(shell.selectTextFit)
    );
    assert(
      `${viewport.id} · botones compactos de barra (Ayuda, Credenciales, Salir) >= 44 px y dentro del viewport`,
      [shell.guide, shell.credentials, shell.logout].every((rect) => rect !== null
        && rect.width >= 44 && rect.height >= 44
        && rect.left >= -0.5 && rect.right <= viewport.width + 0.5),
      formatDetails({ guide: shell.guide, credentials: shell.credentials, logout: shell.logout })
    );
    assert(
      `${viewport.id} · etiqueta textual de Ayuda se oculta visualmente en compacto`,
      shell.hasCompactLabel === true
        && (shell.guideLabel.length > 0)
        && shell.compactLabels.length > 0
        && shell.compactLabels.every((label) => label.position === 'absolute' && (label.clip !== 'auto' || label.width === '1px')),
      formatDetails({ hasCompactLabel: shell.hasCompactLabel, labels: shell.compactLabels })
    );
  }

  if (wide) {
    assert(
      `${viewport.id} · barra consolidada de escritorio muestra acciones con etiqueta visible`,
      shell.guide !== null && shell.credentials !== null && shell.logout !== null
        && shell.guide.height >= 28 && shell.credentials.height >= 28,
      formatDetails({ guide: shell.guide, credentials: shell.credentials, logout: shell.logout })
    );
  }

  if (wide) {
    assert(
      `${viewport.id} · selector de perfil conserva ancho natural y acciones en una fila`,
      shell.select.rect.width <= 240
        && Math.abs(shell.credentials.top - shell.select.rect.top) <= 4
        && Math.abs(shell.logout.top - shell.select.rect.top) <= 4
        && shell.navbarHeight <= 64,
      formatDetails({ select: shell.select.rect, credentials: shell.credentials, logout: shell.logout, navbarHeight: shell.navbarHeight })
    );
  } else {
    assert(
      `${viewport.id} · cabecera móvil compacta en dos filas con selector táctil >= 44 px`,
      shell.select.rect.height >= 44
        && Math.abs(shell.logout.top - shell.select.rect.top) <= 4
        && shell.navbarHeight <= 124,
      formatDetails({ select: shell.select.rect, logout: shell.logout, navbarHeight: shell.navbarHeight })
    );
  }

  const touch = await surface.evaluate(`(() => {
    if (${wide}) return { checked: false, count: 0, offenders: [] };
    const buttons = [...document.querySelectorAll('.vg-location-portal button, .vg-location-portal a.vg-btn')]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
      });
    const offenders = buttons
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          label: (element.innerText || element.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim().slice(0, 50),
          testid: element.getAttribute('data-testid'),
          width: Number(rect.width.toFixed(1)),
          height: Number(rect.height.toFixed(1))
        };
      })
      .filter((item) => item.width < 44 - 0.5 || item.height < 44 - 0.5);
    return { checked: true, count: buttons.length, offenders };
  })()`);
  if (touch.checked) {
    assert(
      `${viewport.id} · objetivos táctiles del portal >= 44 px en State B`,
      touch.count > 0 && touch.offenders.length === 0,
      formatDetails(touch)
    );
  }
  await assertSurfaceClean(surface, viewport, 'State B autenticado');

  // 5.3 Pestaña Máquinas · E4 aviso de archivo Art. V.5 y cierre Escape
  const machines = await surface.evaluate(`(() => {
    const cards = [...document.querySelectorAll('.vg-machine-card')];
    const operational = document.querySelector('.vg-machine-card[data-machine-code="VEND-0101"]');
    const incident = document.querySelector('.vg-machine-card[data-machine-code="VEND-0102"]');
    return {
      cards: cards.length,
      operationalHasIncident: operational ? operational.getAttribute('data-has-incident') : null,
      incidentHasIncident: incident ? incident.getAttribute('data-has-incident') : null,
      commentsBadge: incident ? incident.querySelector('[data-testid="machine-card-comments-badge"]') !== null : false,
      incidentTicket: incident ? (incident.innerText || '').includes('INC-2026-0042') : false,
      reportButton: operational ? [...operational.querySelectorAll('button')].some((button) => (button.innerText || '').includes('Reportar avería')) : false
    };
  })()`);
  assert(
    `${viewport.id} · tarjetas distinguen 2 máquinas operativas y 1 con incidencia activa`,
    machines.cards === 3 && machines.operationalHasIncident === 'false' && machines.incidentHasIncident === 'true'
      && machines.commentsBadge && machines.incidentTicket && machines.reportButton,
    formatDetails(machines)
  );

  const reportClicked = await surface.evaluate(`(() => {
    const card = document.querySelector('.vg-machine-card[data-machine-code="VEND-0101"]');
    const button = card ? [...card.querySelectorAll('button')].find((item) => (item.innerText || '').includes('Reportar avería')) : null;
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert(`${viewport.id} · botón «Reportar avería» abre el modal de incidencia`, reportClicked
    && await waitForCondition(surface, `document.querySelector('.vg-modal') !== null`, 4000));

  const reportModal = await measureRect(surface, '.vg-modal');
  assert(
    `${viewport.id} · modal de reporte cabe en el viewport`,
    reportModal.found && reportModal.left >= -0.5 && reportModal.right <= viewport.width + 0.5
      && reportModal.top >= -0.5 && reportModal.bottom <= viewport.height + 0.5,
    formatDetails(reportModal)
  );

  const oversizeResult = await surface.evaluate(`(() => {
    const input = document.querySelector('.vg-modal input[type="file"]');
    if (!input) return { found: false };
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(6 * 1024 * 1024)], 'foto_gigante.jpg', { type: 'image/jpeg' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return { found: true };
  })()`);
  const oversizeVisible = await waitForCondition(
    surface,
    `(() => {
      const alert = document.querySelector('.vg-modal .vg-image-preview-container [role="alert"]');
      return alert !== null && (alert.innerText || '').includes('5 MB');
    })()`,
    4000
  );
  const oversizeText = await surface.evaluate(`(() => {
    const alert = document.querySelector('.vg-modal .vg-image-preview-container [role="alert"]');
    return alert ? (alert.innerText || '').replace(/\\s+/g, ' ').trim() : '';
  })()`);
  assert(
    `${viewport.id} · E4 archivo > 5 MB muestra aviso visible y bloquea el envío`,
    oversizeResult.found && oversizeVisible && oversizeText.length > 0,
    formatDetails({ oversizeResult, text: oversizeText })
  );

  await surface.evaluate(`(() => {
    const input = document.querySelector('.vg-modal input[type="file"]');
    if (!input) return false;
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(64)], 'script_no_permitido.php', { type: 'application/x-php' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  const invalidFormatVisible = await waitForCondition(
    surface,
    `(() => {
      const alert = document.querySelector('.vg-modal .vg-image-preview-container [role="alert"]');
      return alert !== null && (alert.innerText || '').includes('Formato de imagen no permitido');
    })()`,
    4000
  );
  const invalidFormatText = await surface.evaluate(`(() => {
    const alert = document.querySelector('.vg-modal .vg-image-preview-container [role="alert"]');
    return alert ? (alert.innerText || '').replace(/\\s+/g, ' ').trim() : '';
  })()`);
  assert(
    `${viewport.id} · E4 formato inválido muestra aviso de formatos permitidos (Art. V.5)`,
    invalidFormatVisible && invalidFormatText.length > 0,
    formatDetails({ text: invalidFormatText })
  );

  if (!wide) {
    const modalClose = await measureRect(surface, '.vg-modal .vg-btn-close');
    assert(
      `${viewport.id} · cierre del modal táctil >= 44 px`,
      modalClose.found && modalClose.width >= 44 && modalClose.height >= 44,
      formatDetails(modalClose)
    );
  }
  await assertSurfaceClean(surface, viewport, 'Modal de reporte con aviso E4');

  await pressEscape(surface);
  const reportClosed = await waitForCondition(surface, `document.querySelector('.vg-modal') === null`, 4000);
  const reportPosts = await countRequests(surface, '/api/incidents', 'POST');
  assert(
    `${viewport.id} · Escape cierra el modal de reporte sin enviar incidencia`,
    reportClosed && reportPosts === 0,
    formatDetails({ reportClosed, reportPosts })
  );

  // 5.4 Pestaña Control Higiénico · tabla 7 columnas, Q4/Q8, certificados E2/print
  const sanitaryTabClicked = await clickByText(surface, '.vg-location-portal-tabs', 'Control Higiénico');
  assert(
    `${viewport.id} · pestaña Control Higiénico activa su superficie`,
    sanitaryTabClicked
      && await waitForCondition(surface, `document.querySelector('[data-testid="site-sanitary-table-wrap"]') !== null && document.querySelectorAll('[data-testid="site-sanitary-table-wrap"] tbody tr').length === 3`, 6000)
  );

  const sanitaryTable = await surface.evaluate(`(() => {
    const wrap = document.querySelector('[data-testid="site-sanitary-table-wrap"]');
    if (!wrap) return { found: false };
    const table = wrap.querySelector('table');
    const headers = table ? [...table.querySelectorAll('thead th')].map((th) => (th.innerText || '').replace(/\\s+/g, ' ').trim()) : [];
    const rect = wrap.getBoundingClientRect();
    const style = getComputedStyle(wrap);
    const globalButton = [...document.querySelectorAll('.vg-site-sanitary-tab button')].find((button) => (button.innerText || '').includes('Certificado Global de Sede'));
    return {
      found: true,
      rows: wrap.querySelectorAll('tbody tr').length,
      headers,
      wrapClass: wrap.classList.contains('vg-table-wrap'),
      overflowX: style.overflowX,
      wrapLeft: Number(rect.left.toFixed(1)),
      wrapRight: Number(rect.right.toFixed(1)),
      scrollWidth: wrap.scrollWidth,
      clientWidth: wrap.clientWidth,
      tableText: (wrap.innerText || '').replace(/\\s+/g, ' ').trim(),
      globalButton: globalButton !== undefined
    };
  })()`);
  const upperSanitaryHeaders = sanitaryTable.headers.map((header) => header.toUpperCase());
  assert(
    `${viewport.id} · tabla higiénica de 7 columnas contenida en .vg-table-wrap`,
    sanitaryTable.found && sanitaryTable.wrapClass && sanitaryTable.rows === 3
      && sanitaryTable.headers.length === 7
      && upperSanitaryHeaders.some((header) => header.includes('SEMÁFORO'))
      && upperSanitaryHeaders.some((header) => header.includes('CERTIFICADO'))
      && (sanitaryTable.overflowX === 'auto' || sanitaryTable.overflowX === 'scroll')
      && sanitaryTable.wrapLeft >= -0.5 && sanitaryTable.wrapRight <= viewport.width + 0.5
      && sanitaryTable.globalButton,
    formatDetails(sanitaryTable)
  );
  assert(
    `${viewport.id} · máquina pendiente de inspección inicial muestra INSPECCIÓN PENDIENTE y no PRÓXIMA A VENCER`,
    sanitaryTable.tableText.includes('INSPECCIÓN PENDIENTE')
      && !sanitaryTable.tableText.includes('PRÓXIMA A VENCER')
      && !sanitaryTable.tableText.includes('PENDIENTE_INSPECCION'),
    formatDetails({ text: sanitaryTable.tableText.slice(0, 320) })
  );
  if (!wide) {
    assert(
      `${viewport.id} · tabla higiénica desplaza en horizontal dentro de la tarjeta sin romper el documento`,
      sanitaryTable.scrollWidth > sanitaryTable.clientWidth,
      formatDetails({ scrollWidth: sanitaryTable.scrollWidth, clientWidth: sanitaryTable.clientWidth })
    );
  }
  const sanitaryFilterLabels = await surface.evaluate(`(() => [...document.querySelectorAll('.vg-site-sanitary-tab button')].map((button) => (button.innerText || '').replace(/\\s+/g, ' ').trim()))()`);
  assert(
    `${viewport.id} · filtro higiénico distingue vigentes de próximas`,
    sanitaryFilterLabels.some((label) => label.includes('Vigentes o próximas (2)'))
      && !sanitaryFilterLabels.some((label) => label === 'Vigentes (2)'),
    formatDetails(sanitaryFilterLabels)
  );
  await assertSurfaceClean(surface, viewport, 'Pestaña Control Higiénico');

  const searchSelector = '.vg-site-sanitary-tab input[type="search"], .vg-site-sanitary-tab input[aria-label*="Buscar"]';
  await setInput(surface, searchSelector, 'ZZZ-SIN-RESULTADOS');
  const q8Empty = await waitForCondition(
    surface,
    `document.querySelector('.vg-site-sanitary-tab .vg-empty-state') !== null && document.querySelector('[data-testid="btn-clear-sanitary-filter"]') !== null`,
    4000
  );
  assert(`${viewport.id} · Q8 filtro higiénico sin resultados muestra empty-state con «Limpiar filtros»`, q8Empty);
  await clickSelector(surface, '[data-testid="btn-clear-sanitary-filter"]');
  const q8Restored = await waitForCondition(
    surface,
    `document.querySelectorAll('[data-testid="site-sanitary-table-wrap"] tbody tr').length === 3 && document.querySelector('.vg-site-sanitary-tab .vg-empty-state') === null`,
    4000
  );
  assert(`${viewport.id} · Q8 «Limpiar filtros» restaura las 3 filas de la tabla`, q8Restored);

  await surface.evaluate('window.__harnessFlags.failSanitary = true');
  const sanitaryRefreshClicked = await clickByText(surface, '.vg-site-sanitary-tab', 'Actualizar');
  const sanitaryErrorVisible = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="site-sanitary-inline-error"]') !== null`,
    4000
  );
  const sanitaryErrorState = await surface.evaluate(`(() => ({
    rows: document.querySelectorAll('[data-testid="site-sanitary-table-wrap"] tbody tr').length,
    error: document.querySelector('[data-testid="site-sanitary-inline-error"]')?.innerText?.replace(/\\s+/g, ' ').trim() || ''
  }))()`);
  assert(
    `${viewport.id} · Q4 error de refresco higiénico no borra las filas visibles`,
    sanitaryRefreshClicked && sanitaryErrorVisible && sanitaryErrorState.rows === 3 && sanitaryErrorState.error.includes('refrescar'),
    formatDetails(sanitaryErrorState)
  );
  await surface.evaluate('window.__harnessFlags.failSanitary = false');
  await clickByText(surface, '[data-testid="site-sanitary-inline-error"]', 'Reintentar');
  const sanitaryErrorGone = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="site-sanitary-inline-error"]') === null`,
    4000
  );
  assert(`${viewport.id} · Q4 «Reintentar» limpia el error higiénico`, sanitaryErrorGone);

  // E2 · respuesta tardía de certificado tras Escape
  await surface.evaluate('window.__harnessFlags.delayMachineCertMs = 450');
  const firstCertButtonClicked = await clickSelector(surface, '[data-testid="site-sanitary-table-wrap"] tbody tr button');
  const certLoadingVisible = await waitForCondition(
    surface,
    `document.querySelector('#printable-sanitary-cert') !== null && (document.querySelector('#printable-sanitary-cert').innerText || '').includes('Cargando')`,
    2500
  );
  assert(
    `${viewport.id} · certificado individual muestra estado de carga antes de la respuesta`,
    firstCertButtonClicked && certLoadingVisible
  );
  await pressEscape(surface);
  const certLoadingClosed = await waitForCondition(surface, `document.querySelector('#printable-sanitary-cert') === null`, 3000);
  await sleep(650);
  const certAfterLate = await surface.evaluate(`(() => ({
    modal: document.querySelector('#printable-sanitary-cert') !== null,
    backdrop: document.querySelector('.vg-modal-overlay') !== null
  }))()`);
  const certRequestCount = await countRequests(surface, '/api/site/certificates/machine/');
  assert(
    `${viewport.id} · E2 Escape durante la carga cierra el certificado y la respuesta tardía no lo reabre`,
    certLoadingClosed && certAfterLate.modal === false && certAfterLate.backdrop === false && certRequestCount === 1,
    formatDetails({ certLoadingClosed, certAfterLate, certRequestCount })
  );
  await surface.evaluate('window.__harnessFlags.delayMachineCertMs = 0');

  // Certificado individual: E2 apertura, A4 print y Escape
  await clickSelector(surface, '[data-testid="site-sanitary-table-wrap"] tbody tr button');
  const individualCertVisible = await waitForCondition(
    surface,
    `document.querySelector('#printable-sanitary-cert.vg-cert-printable-container') !== null && (document.querySelector('#printable-sanitary-cert').innerText || '').includes('CERT-2026-0142')`,
    5000
  );
  const individualCertState = await surface.evaluate(`(() => {
    const cert = document.querySelector('#printable-sanitary-cert');
    if (!cert) return { found: false };
    return {
      found: true,
      className: cert.className,
      text: (cert.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 260),
      printButton: [...cert.querySelectorAll('button')].some((button) => (button.innerText || '').includes('Imprimir / Guardar PDF')),
      printCalls: window.__printCalls
    };
  })()`);
  assert(
    `${viewport.id} · E2 certificado individual abre en .vg-cert-printable-container`,
    individualCertVisible && individualCertState.found
      && individualCertState.className.includes('vg-cert-printable-container')
      && individualCertState.text.toLowerCase().includes('certificado oficial')
      && individualCertState.printButton,
    formatDetails(individualCertState)
  );

  const individualLayout = await surface.evaluate(`(() => {
    const cert = document.querySelector('#printable-sanitary-cert');
    if (!cert) return { found: false };
    const rectOf = (element) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        left: Number(rect.left.toFixed(1)),
        right: Number(rect.right.toFixed(1)),
        width: Number(rect.width.toFixed(1)),
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth
      };
    };
    const page = cert.querySelector('.vg-cert-page');
    const body = cert.querySelector('.vg-cert-modal__body');
    const table = cert.querySelector('.vg-cert-table--items');
    const text = (cert.innerText || '').replace(/\\s+/g, ' ').trim();
    return {
      found: true,
      cert: rectOf(cert),
      page: rectOf(page),
      body: rectOf(body),
      table: rectOf(table),
      text
    };
  })()`);
  assert(
    `${viewport.id} · certificado individual traduce enums y no desborda en horizontal`,
    individualLayout.found
      && individualLayout.cert.left >= -0.5 && individualLayout.cert.right <= viewport.width + 0.5
      && individualLayout.page.width > 0
      && individualLayout.page.scrollWidth <= individualLayout.page.clientWidth + 1
      && individualLayout.body.scrollWidth <= individualLayout.body.clientWidth + 1
      && individualLayout.table.scrollWidth <= individualLayout.table.clientWidth + 1
      && individualLayout.text.includes('Comida Perecedera')
      && !individualLayout.text.includes('PERISHABLE_FOOD')
      && individualLayout.text.includes('NO APLICABLE')
      && individualLayout.text.includes('OBSERVACIÓN SECUNDARIA')
      && !individualLayout.text.includes('NOT_APPLICABLE')
      && !individualLayout.text.includes('NO_CONFORME'),
    formatDetails(individualLayout)
  );

  const individualPrintClicked = await surface.evaluate(`(() => {
    const cert = document.querySelector('#printable-sanitary-cert');
    const button = cert ? cert.querySelector('.no-print button.vg-btn-primary') : null;
    if (!button) return false;
    button.click();
    return true;
  })()`);
  await sleep(80);
  const individualPrintCalls = await surface.evaluate('window.__printCalls');
  assert(
    `${viewport.id} · botón A4 individual invoca window.print()`,
    individualPrintClicked && individualPrintCalls === 1,
    formatDetails({ individualPrintClicked, individualPrintCalls })
  );

  await surface.send('Emulation.setEmulatedMedia', { media: 'print' });
  await sleep(120);
  const individualPrintState = await surface.evaluate(`(() => {
    const cert = document.querySelector('#printable-sanitary-cert');
    if (!cert) return { found: false };
    const certStyle = getComputedStyle(cert);
    const rect = cert.getBoundingClientRect();
    const noPrint = cert.querySelector('.no-print');
    const nav = document.querySelector('.vg-navbar');
    const tabs = document.querySelector('.vg-location-portal-tabs');
    return {
      found: true,
      visibility: certStyle.visibility,
      display: certStyle.display,
      width: Number(rect.width.toFixed(1)),
      height: Number(rect.height.toFixed(1)),
      noPrintDisplay: noPrint ? getComputedStyle(noPrint).display : null,
      navHidden: nav === null || getComputedStyle(nav).display === 'none' || getComputedStyle(nav).visibility === 'hidden',
      tabsHidden: tabs === null || getComputedStyle(tabs).display === 'none' || getComputedStyle(tabs).visibility === 'hidden',
      text: (cert.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 180)
    };
  })()`);
  assert(
    `${viewport.id} · @media print muestra solo .vg-cert-printable-container y oculta .no-print y la App`,
    individualPrintState.found && individualPrintState.visibility === 'visible'
      && individualPrintState.display !== 'none'
      && individualPrintState.width > 100 && individualPrintState.height > 100
      && individualPrintState.noPrintDisplay === 'none'
      && individualPrintState.navHidden && individualPrintState.tabsHidden
      && individualPrintState.text.toLowerCase().includes('certificado oficial'),
    formatDetails(individualPrintState)
  );
  await surface.send('Emulation.setEmulatedMedia', { media: 'screen' });
  await sleep(80);

  await pressEscape(surface);
  const individualCertClosed = await waitForCondition(surface, `document.querySelector('#printable-sanitary-cert') === null`, 4000);
  assert(`${viewport.id} · Escape cierra el certificado individual`, individualCertClosed);

  // Certificado global: apertura, A4 print y Escape
  const globalClicked = await surface.evaluate(`(() => {
    const button = [...document.querySelectorAll('.vg-site-sanitary-tab button')].find((item) => (item.innerText || '').includes('Certificado Global de Sede'));
    if (!button) return false;
    button.click();
    return true;
  })()`);
  const globalCertVisible = await waitForCondition(
    surface,
    `document.querySelector('#printable-global-cert.vg-cert-printable-container') !== null && (document.querySelector('#printable-global-cert').innerText || '').includes('SEDE-BCN-01-SAN-2026-12')`,
    5000
  );
  const globalCertState = await surface.evaluate(`(() => {
    const cert = document.querySelector('#printable-global-cert');
    if (!cert) return { found: false };
    return {
      found: true,
      className: cert.className,
      printButton: [...cert.querySelectorAll('button')].some((button) => (button.innerText || '').includes('Imprimir Certificado Consolidado'))
    };
  })()`);
  assert(
    `${viewport.id} · certificado global de sede abre en #printable-global-cert`,
    globalClicked && globalCertVisible && globalCertState.found
      && globalCertState.className.includes('vg-cert-printable-container') && globalCertState.printButton,
    formatDetails(globalCertState)
  );

  const globalLayout = await surface.evaluate(`(() => {
    const cert = document.querySelector('#printable-global-cert');
    if (!cert) return { found: false };
    const rectOf = (element) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        left: Number(rect.left.toFixed(1)),
        right: Number(rect.right.toFixed(1)),
        width: Number(rect.width.toFixed(1)),
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth
      };
    };
    const page = cert.querySelector('.vg-cert-page');
    const body = cert.querySelector('.vg-cert-modal__body');
    const table = cert.querySelector('.vg-cert-table--global');
    const thead = table ? table.querySelector('thead') : null;
    const rows = table ? [...table.querySelectorAll('tbody tr')] : [];
    const detailCell = table ? table.querySelector('tbody td[data-label="Detalle / Observaciones"]') : null;
    let detailLabel = null;
    if (detailCell) {
      const cellStyle = getComputedStyle(detailCell);
      const beforeStyle = getComputedStyle(detailCell, '::before');
      const firstTrack = parseFloat((cellStyle.gridTemplateColumns || '').split(' ')[0]);
      const beforeWidth = parseFloat(beforeStyle.width);
      const columnWidth = Number((Number.isFinite(beforeWidth) ? beforeWidth : (firstTrack || 0)).toFixed(1));
      const context = document.createElement('canvas').getContext('2d');
      context.font = beforeStyle.fontStyle + ' ' + beforeStyle.fontWeight + ' ' + beforeStyle.fontSize + ' ' + beforeStyle.fontFamily;
      const widestWord = Math.max(...'Detalle / Observaciones'.split(' ').map((word) => context.measureText(word).width));
      detailLabel = {
        columnWidth,
        widestWord: Number(widestWord.toFixed(1)),
        label: beforeStyle.content
      };
    }
    const text = (cert.innerText || '').replace(/\\s+/g, ' ').trim();
    return {
      found: true,
      cert: rectOf(cert),
      page: rectOf(page),
      body: rectOf(body),
      table: rectOf(table),
      theadDisplay: thead ? getComputedStyle(thead).display : null,
      rows: rows.length,
      rowWidths: rows.map((row) => Number(row.getBoundingClientRect().width.toFixed(1))),
      detailLabel,
      text
    };
  })()`);
  assert(
    `${viewport.id} · certificado global traduce enums y no desborda en horizontal`,
    globalLayout.found
      && globalLayout.cert.left >= -0.5 && globalLayout.cert.right <= viewport.width + 0.5
      && globalLayout.page.width > 0
      && globalLayout.body.scrollWidth <= globalLayout.body.clientWidth + 1
      && globalLayout.table.scrollWidth <= globalLayout.table.clientWidth + 1
      && globalLayout.rows === 2
      && globalLayout.text.includes('Comida Perecedera')
      && globalLayout.text.includes('Snacks y Aperitivos')
      && !globalLayout.text.includes('PERISHABLE_FOOD')
      && !globalLayout.text.includes('SNACKS')
      && globalLayout.text.includes('NO CONFORME')
      && !globalLayout.text.includes('NO_CONFORME')
      && globalLayout.text.includes('2 máquinas')
      && !globalLayout.text.includes('máquina(s)'),
    formatDetails(globalLayout)
  );
  if (!wide) {
    assert(
      `${viewport.id} · certificado global apila el desglose en tarjetas legibles a 360 px`,
      globalLayout.theadDisplay === 'none'
        && globalLayout.rowWidths.every((width) => width <= globalLayout.page.width + 1),
      formatDetails({ theadDisplay: globalLayout.theadDisplay, rowWidths: globalLayout.rowWidths, page: globalLayout.page })
    );
    assert(
      `${viewport.id} · etiqueta «Detalle / Observaciones» cabe en su columna sin partir palabras`,
      globalLayout.detailLabel !== null
        && globalLayout.detailLabel.columnWidth >= globalLayout.detailLabel.widestWord + 0.5,
      formatDetails(globalLayout.detailLabel)
    );
  }

  await surface.evaluate(`(() => {
    const cert = document.querySelector('#printable-global-cert');
    const button = cert ? cert.querySelector('.no-print button.vg-btn-primary') : null;
    if (button) button.click();
  })()`);
  await sleep(80);
  await surface.send('Emulation.setEmulatedMedia', { media: 'print' });
  await sleep(120);
  const globalPrintState = await surface.evaluate(`(() => {
    const cert = document.querySelector('#printable-global-cert');
    if (!cert) return { found: false };
    const style = getComputedStyle(cert);
    const rect = cert.getBoundingClientRect();
    const noPrint = cert.querySelector('.no-print');
    const nav = document.querySelector('.vg-navbar');
    return {
      found: true,
      visibility: style.visibility,
      display: style.display,
      width: Number(rect.width.toFixed(1)),
      height: Number(rect.height.toFixed(1)),
      noPrintDisplay: noPrint ? getComputedStyle(noPrint).display : null,
      navHidden: nav === null || getComputedStyle(nav).display === 'none' || getComputedStyle(nav).visibility === 'hidden',
      printCalls: window.__printCalls
    };
  })()`);
  assert(
    `${viewport.id} · @media print del certificado global aísla la hoja y conserva su botón A4 funcional`,
    globalPrintState.found && globalPrintState.visibility === 'visible'
      && globalPrintState.display !== 'none'
      && globalPrintState.width > 100 && globalPrintState.height > 100
      && globalPrintState.noPrintDisplay === 'none' && globalPrintState.navHidden
      && globalPrintState.printCalls === 2,
    formatDetails(globalPrintState)
  );
  await surface.send('Emulation.setEmulatedMedia', { media: 'screen' });
  await sleep(80);
  await pressEscape(surface);
  const globalCertClosed = await waitForCondition(surface, `document.querySelector('#printable-global-cert') === null`, 4000);
  assert(`${viewport.id} · Escape cierra el certificado global`, globalCertClosed);
  await assertSurfaceClean(surface, viewport, 'Control Higiénico tras certificados');

  // 5.5 Pestaña Reintegros · modal refund-pin-modal a 360×800
  const refundsTabClicked = await clickByText(surface, '.vg-location-portal-tabs', 'Reintegros');
  assert(
    `${viewport.id} · pestaña Reintegros carga sus dos registros`,
    refundsTabClicked
      && await waitForCondition(surface, `document.querySelector('[data-testid="location-refunds-tab"]') !== null && document.querySelectorAll('[data-testid^="refund-row-"]').length >= 2`, 6000)
  );
  await assertSurfaceClean(surface, viewport, 'Pestaña Reintegros');

  const refundModalOpened = await clickSelector(surface, '[data-testid="deliver-refund-21"]');
  const refundModalVisible = await waitForCondition(surface, `document.querySelector('[data-testid="refund-pin-modal"]') !== null`, 4000);
  const refundModalRect = await measureRect(surface, '[data-testid="refund-pin-modal"] > div');
  assert(
    `${viewport.id} · modal refund-pin-modal abre y cabe en el viewport`,
    refundModalOpened && refundModalVisible && refundModalRect.found
      && refundModalRect.left >= -0.5 && refundModalRect.right <= viewport.width + 0.5
      && refundModalRect.top >= -0.5 && refundModalRect.bottom <= viewport.height + 0.5,
    formatDetails({ opened: refundModalOpened, visible: refundModalVisible, rect: refundModalRect })
  );

  const pinTargets = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="refund-pin-modal"]');
    if (!modal) return { keys: [], actions: [] };
    const keys = [...modal.querySelectorAll('[data-testid^="pin-key-"]')].map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        testid: element.getAttribute('data-testid'),
        width: Number(rect.width.toFixed(1)),
        height: Number(rect.height.toFixed(1)),
        left: Number(rect.left.toFixed(1)),
        right: Number(rect.right.toFixed(1))
      };
    });
    const actions = [...modal.querySelectorAll('[data-testid="pin-cancel"], [data-testid="confirm-pin-delivery"]')].map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        testid: element.getAttribute('data-testid'),
        width: Number(rect.width.toFixed(1)),
        height: Number(rect.height.toFixed(1)),
        left: Number(rect.left.toFixed(1)),
        right: Number(rect.right.toFixed(1))
      };
    });
    return { keys, actions };
  })()`);
  assert(
    `${viewport.id} · teclado PIN (11 teclas) y acciones del modal miden >= 48 px de alto y caben en el viewport`,
    pinTargets.keys.length === 11 && pinTargets.actions.length === 2
      && [...pinTargets.keys, ...pinTargets.actions].every((item) => item.height >= 48 - 0.5 && item.width >= 44 && item.left >= -0.5 && item.right <= viewport.width + 0.5),
    formatDetails(pinTargets)
  );

  await clickSelector(surface, '[data-testid="pin-key-1"]');
  const pinFilled = await waitForCondition(
    surface,
    `(() => {
      const slot = document.querySelector('[data-testid="pin-slot-0"], .vg-pin-slot, .pin-slot');
      if (slot) return (slot.innerText || '').trim().length > 0;
      const modal = document.querySelector('[data-testid="refund-pin-modal"]');
      return modal !== null && (modal.innerText || '').includes('•');
    })()`,
    3000
  );
  const pinFilledState = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="refund-pin-modal"]');
    return { text: modal ? (modal.innerText || '').replace(/\\s+/g, ' ').trim().slice(-120) : '' };
  })()`);
  assert(
    `${viewport.id} · tecla numérica del PIN actualiza el marcador de dígitos`,
    pinFilled,
    formatDetails(pinFilledState)
  );
  await assertSurfaceClean(surface, viewport, 'Modal refund-pin-modal');

  await clickSelector(surface, '[data-testid="pin-cancel"]');
  const refundModalClosed = await waitForCondition(surface, `document.querySelector('[data-testid="refund-pin-modal"]') === null`, 4000);
  assert(`${viewport.id} · botón Cancelar cierra refund-pin-modal sin entregar efectivo`, refundModalClosed
    && await countRequests(surface, '/deliver', 'POST') === 0);

  // 5.6 Pestaña Histórico
  const historyTabClicked = await clickSelector(surface, '[data-testid="location-portal-tab-history"]');
  const historyLoaded = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="location-service-history-tab"]') !== null && document.querySelectorAll('[data-testid="history-kpi-cards"] > *').length >= 4 && document.querySelector('[data-testid="history-table"]') !== null`,
    6000
  );
  const historyState = await surface.evaluate(`(() => ({
    kpis: document.querySelectorAll('[data-testid="history-kpi-cards"] > *').length,
    rows: document.querySelector('[data-testid="history-table"]')?.querySelectorAll('tbody tr').length || 0,
    hasTicket: (document.querySelector('[data-testid="history-table"]')?.innerText || '').includes('INC-SHV-0001'),
    monthSelect: document.querySelector('[data-testid="history-month-select"]') !== null,
    reportButton: document.querySelector('[data-testid="btn-monthly-sla-report"]') !== null
  }))()`);
  assert(
    `${viewport.id} · pestaña Histórico muestra KPIs, selector de mes y tabla con expedientes`,
    historyTabClicked && historyLoaded && historyState.kpis >= 4
      && historyState.rows >= 1 && historyState.hasTicket && historyState.monthSelect && historyState.reportButton,
    formatDetails(historyState)
  );
  const historyHierarchy = await measureHeadingHierarchy(surface);
  assert(
    `${viewport.id} · H-50-QA-04 Histórico: <h1> → <h2> «Histórico de actuaciones y SLA» sin saltos`,
    historyLoaded === true
      && historyHierarchy.h1Count >= 1
      && historyHierarchy.skipped.length === 0
      && historyHierarchy.entries.some((entry) => entry.level === 2 && entry.text.includes('Histórico de actuaciones y SLA')),
    formatDetails(historyHierarchy)
  );
  await assertSurfaceClean(surface, viewport, 'Pestaña Histórico');

  // 5.7 E1 · Q4 + Q8 en Máquinas (error no destructivo sobre empty state)
  await clickByText(surface, '.vg-location-portal-tabs', 'Máquinas');
  const backToMachines = await waitForCondition(surface, `document.querySelector('.vg-machine-card[data-machine-code="VEND-0101"]') !== null`, 4000);
  assert(`${viewport.id} · regreso a Máquinas conserva la superficie montada`, backToMachines);

  await surface.evaluate(`window.__machinesPayload = window.__harnessFixtures.incidentOnlyMachines`);
  await clickSelector(surface, '.vg-location-portal-header__action');
  const allIncident = await waitForCondition(
    surface,
    `document.querySelectorAll('.vg-machine-card').length === 2 && document.querySelectorAll('.vg-machine-card[data-has-incident="true"]').length === 2`,
    5000
  );
  const incidentFilterClicked = await clickByText(surface, '.vg-location-portal', 'Operativas (');
  const emptyWithClear = await waitForCondition(
    surface,
    `document.querySelector('.vg-location-portal .vg-empty-state') !== null && document.querySelector('[data-testid="btn-clear-machines-filter"]') !== null`,
    4000
  );
  assert(
    `${viewport.id} · E1 filtro «Operativas (0)» con dos máquinas en incidencia muestra empty-state y «Ver todas»`,
    allIncident && incidentFilterClicked && emptyWithClear
  );

  await surface.evaluate('window.__harnessFlags.failMachines = true');
  await clickSelector(surface, '.vg-location-portal-header__action');
  const e1ErrorVisible = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="location-portal-inline-error"]') !== null`,
    5000
  );
  const e1State = await surface.evaluate(`(() => {
    const error = document.querySelector('[data-testid="location-portal-inline-error"]');
    const empty = document.querySelector('.vg-location-portal .vg-empty-state');
    const cards = document.querySelectorAll('.vg-machine-card');
    const errorRect = error ? error.getBoundingClientRect() : null;
    const emptyRect = empty ? empty.getBoundingClientRect() : null;
    return {
      errorText: error ? (error.innerText || '').replace(/\\s+/g, ' ').trim() : '',
      errorTop: errorRect ? Number(errorRect.top.toFixed(1)) : null,
      emptyTop: emptyRect ? Number(emptyRect.top.toFixed(1)) : null,
      emptyPresent: empty !== null,
      clearPresent: document.querySelector('[data-testid="btn-clear-machines-filter"]') !== null,
      cards: cards.length
    };
  })()`);
  assert(
    `${viewport.id} · E1 fallo de refresco muestra inline-error arriba sin romper el empty-state ni las máquinas`,
    e1ErrorVisible && e1State.errorText.includes('No se pudo actualizar')
      && e1State.emptyPresent && e1State.clearPresent && e1State.cards === 0
      && e1State.errorTop !== null && e1State.emptyTop !== null && e1State.errorTop <= e1State.emptyTop,
    formatDetails(e1State)
  );
  await assertSurfaceClean(surface, viewport, 'E1 error Q4 + Q8 sobre empty state');

  await clickSelector(surface, '[data-testid="btn-clear-machines-filter"]');
  const clearedWithError = await waitForCondition(
    surface,
    `document.querySelectorAll('.vg-machine-card').length === 2 && document.querySelector('[data-testid="location-portal-inline-error"]') !== null`,
    4000
  );
  const orderAfterClear = await surface.evaluate(`(() => {
    const error = document.querySelector('[data-testid="location-portal-inline-error"]');
    const firstCard = document.querySelector('.vg-machine-card');
    if (!error || !firstCard) return null;
    return {
      errorTop: Number(error.getBoundingClientRect().top.toFixed(1)),
      cardTop: Number(firstCard.getBoundingClientRect().top.toFixed(1)),
      empty: document.querySelector('.vg-location-portal .vg-empty-state') !== null
    };
  })()`);
  assert(
    `${viewport.id} · E1 «Ver todas» restaura las 2 tarjetas manteniendo el inline-error arriba`,
    clearedWithError && orderAfterClear !== null && orderAfterClear.empty === false
      && orderAfterClear.errorTop <= orderAfterClear.cardTop,
    formatDetails(orderAfterClear)
  );

  await surface.evaluate('window.__harnessFlags.failMachines = false');
  await clickByText(surface, '[data-testid="location-portal-inline-error"]', 'Reintentar');
  const e1Recovered = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="location-portal-inline-error"]') === null && document.querySelectorAll('.vg-machine-card').length === 2`,
    5000
  );
  assert(`${viewport.id} · E1 «Reintentar» limpia el error y conserva las 2 tarjetas`, e1Recovered);
  await assertSurfaceClean(surface, viewport, 'E1 tras reintento');

  // 5.8 Consola limpia
  const consoleClean = surface.consoleErrors.length === 0 && surface.exceptions.length === 0 && surface.logErrors.length === 0;
  assert(
    `${viewport.id} · cero errores de consola, excepciones o logs de error`,
    consoleClean,
    consoleClean ? '' : formatDetails({
      consoleErrors: surface.consoleErrors,
      exceptions: surface.exceptions,
      logErrors: surface.logErrors
    })
  );
}

// ─────────────────────────────────────────────────────────────────────────
// 6. Deep link E3 por viewport
// ─────────────────────────────────────────────────────────────────────────

async function runDeepLinkViewport(viewport) {
  console.log(`\n── ${viewport.id} · Deep link E3 ?site=&ticket= ──`);
  const surface = await openSurface(
    viewport,
    `/harness.html?site=${encodeURIComponent(DEEP_LINK_SITE_CODE)}&ticket=${encodeURIComponent(DEEP_LINK_TICKET)}`
  );

  try {
    const prefill = await waitForCondition(surface, `document.querySelector('#site-code-input') !== null`, 5000);
    const prefillState = await surface.evaluate(`(() => ({
      siteValue: document.querySelector('#site-code-input')?.value || '',
      accessValue: document.querySelector('#access-code-input')?.value || '',
      profileBar: document.querySelector('.vg-profile-bar') !== null,
      navbarSite: document.querySelector('.vg-navbar--site-session') !== null
    }))()`);
    assert(
      `${viewport.id} · E3 State A precarga la sede del deep link en mayúsculas y la clave vacía`,
      prefill && prefillState.siteValue === DEEP_LINK_SITE_CODE && prefillState.accessValue === ''
        && prefillState.profileBar && !prefillState.navbarSite,
      formatDetails(prefillState)
    );
    await assertSurfaceClean(surface, viewport, 'E3 State A con sede precargada');

    await setInput(surface, '#access-code-input', ACCESS_CODE);
    await surface.evaluate(`document.querySelector('#site-code-input').closest('form').requestSubmit()`);
    const modalOpened = await waitForCondition(
      surface,
      `document.querySelector('[data-testid="incident-comment-modal"]') !== null && document.querySelector('[data-testid="incident-comment-item-1"]') !== null`,
      8000
    );
    const e3State = await surface.evaluate(`(() => {
      const modal = document.querySelector('[data-testid="incident-comment-modal"]');
      const code = document.querySelector('[data-testid="incident-comment-code"]');
      const channel = document.querySelector('[data-testid="incident-comment-channel"]');
      const close = document.querySelector('[data-testid="incident-comment-close"]');
      const rect = modal ? modal.getBoundingClientRect() : null;
      return {
        modal: modal !== null,
        code: code ? (code.innerText || '').replace(/\\s+/g, ' ').trim() : '',
        channel: channel ? (channel.innerText || '').replace(/\\s+/g, ' ').trim() : '',
        close: close !== null,
        text: modal ? (modal.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 400) : '',
        left: rect ? Number(rect.left.toFixed(1)) : null,
        right: rect ? Number(rect.right.toFixed(1)) : null,
        profileBar: document.querySelector('.vg-profile-bar') !== null,
        navbarSite: document.querySelector('.vg-navbar--site-session') !== null,
        headerCount: document.querySelectorAll('.vg-location-portal-header').length,
        requests: window.__requests.filter((request) => request.url.includes('/comments')).map((request) => request.url)
      };
    })()`);
    assert(
      `${viewport.id} · E3 tras autenticar abre el hilo del ticket citado (#INC-2026-0042)`,
      modalOpened && e3State.modal && e3State.code.includes(DEEP_LINK_TICKET)
        && e3State.text.includes('Revisando el lector de pago'),
      formatDetails(e3State)
    );
    assert(
      `${viewport.id} · E3 hilo en canal Responsable de Sede consume /api/location/incidents/202/comments`,
      e3State.channel.toLowerCase().includes('responsable de sede')
        && e3State.requests.some((url) => url.includes('/api/location/incidents/202/comments') && url.includes('limit=50')),
      formatDetails({ channel: e3State.channel, requests: e3State.requests })
    );
    assert(
      `${viewport.id} · E3 barra de sede consolidada activa y cabecera única bajo el modal`,
      e3State.profileBar === false && e3State.navbarSite === true && e3State.headerCount === 1
        && e3State.left !== null && e3State.left >= -0.5 && e3State.right <= viewport.width + 0.5,
      formatDetails({ profileBar: e3State.profileBar, navbarSite: e3State.navbarSite, headerCount: e3State.headerCount, left: e3State.left, right: e3State.right })
    );
    await assertSurfaceClean(surface, viewport, 'E3 hilo de incidencia abierto');

    await pressEscape(surface);
    const modalClosed = await waitForCondition(surface, `document.querySelector('[data-testid="incident-comment-modal"]') === null`, 4000);
    assert(
      `${viewport.id} · Escape cierra el hilo E3 sin sacar a la sede del portal`,
      modalClosed && await waitForCondition(surface, `document.querySelectorAll('.vg-machine-card').length === 3 && document.querySelector('.vg-navbar--site-session') !== null`, 3000)
    );

    const consoleClean = surface.consoleErrors.length === 0 && surface.exceptions.length === 0 && surface.logErrors.length === 0;
    assert(
      `${viewport.id} · E3 sin errores de consola ni excepciones`,
      consoleClean,
      consoleClean ? '' : formatDetails({ consoleErrors: surface.consoleErrors, exceptions: surface.exceptions, logErrors: surface.logErrors })
    );
  } finally {
    await surface.close();
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 7. Ejecutar la matriz de viewports
// ─────────────────────────────────────────────────────────────────────────

try {
  for (const viewport of VIEWPORTS) {
    const surface = await openSurface(viewport);
    try {
      await runViewport(surface, viewport);
    } finally {
      await surface.close();
    }
  }

  for (const viewport of VIEWPORTS) {
    await runDeepLinkViewport(viewport);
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

console.log('\n======================================================================');
console.log(` RESULTADO: ${assertions - failures}/${assertions} aserciones superadas`);
console.log('======================================================================');

if (failures > 0) {
  console.log(`  [FAIL] ${failures} fallo(s) en la certificación M46 del Portal de Sede.`);
  process.exit(1);
}

console.log('  [PASS] Certificación M46 del Portal de Sede «Estudio Cálido» completa (4 viewports + E1–E4).');
process.exit(0);
