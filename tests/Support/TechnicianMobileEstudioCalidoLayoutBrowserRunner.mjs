/**
 * VendGuard - Certificación visual y responsiva M47 · Técnico «Estudio Cálido»
 * (T-M47-09)
 *
 * Monta la aplicación real (`App` -> `TechnicianRouteView`) con los estilos de
 * producción y una API simulada en `window.fetch` dentro de Chromium headless,
 * y certifica la superficie móvil del Técnico en los cuatro viewports objetivo:
 *
 *   - 360 x 800
 *   - 768 x 1024
 *   - 1280 x 720
 *   - 1440 x 900
 *
 * Cobertura funcional y visual:
 *   - State A (login) y State B con `.vg-profile-bar` oculta, navbar de
 *     técnico sin overflow y badge `navbar-offline-queue-badge` (`QA-15`).
 *   - Cabecera compacta (~56-64 px), barra inferior fija `< 768 px` vs barra
 *     superior `>= 768 px`, primera parada visible en el primer viewport de
 *     360 x 800.
 *   - «En curso ahora» (`Q6`) y `tech-pending-critical-banner` encima (`QA-10`,
 *     `K3`), objetivos táctiles `>= 44 x 44 px` y CTA de 48 px.
 *   - Hojas `••• Más`, `Pausar`, `Turno`, `Mis Horas` y formulario
 *     `Resolver Avería` `92dvh` con protección de borrador sucio (`Q4`,
 *     `QA-9`, `QA-14`), unicidad de `btn-pause-no-access` y
 *     `btn-resume-pending-info`.
 *   - `Preventivo`, `Furgoneta` montada bajo demanda con badge (`Q5`) y `Más`
 *     con `TechnicianMetricsView`.
 *   - Tira offline compacta de 44 px y copias `> 4 h` / `> 12 h` con cero
 *     emojis en `innerText` (`QA-8`).
 *   - Deep link `?tech=1&ticket=INC-2026-0103` sin autenticar, con filtro
 *     activo restablecido y `scroll-margin-top/bottom` (`QA-13`).
 *   - Cero errores JS, cero desbordamiento horizontal y cero emojis en
 *     `innerText` en todas las superficies.
 *   - `harness-queue-001` se limpia al iniciar cada superficie y al cerrar
 *     cada pestaña mediante `__harnessClearOfflineQueue`.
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
const HARNESS_PATH = join(PROJECT_ROOT, 'tests', 'frontend', 'technician_mobile_estudio_calido_layout_harness.html');

const VIEWPORTS = [
  { id: '360x800', width: 360, height: 800, mobile: true },
  { id: '768x1024', width: 768, height: 1024, mobile: false },
  { id: '1280x720', width: 1280, height: 720, mobile: false },
  { id: '1440x900', width: 1440, height: 900, mobile: false }
];

const TECHNICIAN_EMAIL = 'jordi.ruta@vendguard.internal';
const TECHNICIAN_PASSWORD = 'Password123!';
const DEEP_LINK_TICKET = 'INC-2026-0103';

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
  notExecutable('No se encontró Chrome, Edge ni Chromium. Define VENDGUARD_CHROME_PATH para certificar el layout M47.');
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
console.log(' VENDGUARD · Certificación visual M47 · Técnico «Estudio Cálido»');
console.log(` Navegador: ${browserPath}`);
console.log(' Categoría: new_engine (canal propio, fuera de la batería hermética)');
console.log('======================================================================\n');

// ─────────────────────────────────────────────────────────────────────────
// 3. Lanzar Chromium y conectar por DevTools
// ─────────────────────────────────────────────────────────────────────────

const profileDirectory = mkdtempSync(join(tmpdir(), 'vendguard-m47-layout-'));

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

async function openSurface(viewport, urlPath = '/harness.html?tech=1') {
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
    throw new Error(`El arnés M47 no terminó de cargar. Estado: ${JSON.stringify(state)}`);
  }

  const state = await evaluate('window.__harnessState ?? {}');
  if (state.initialized !== true || state.error !== null) {
    throw new Error(`El arnés M47 falló al montar la App: ${JSON.stringify(state)}`);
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
      position: style.position,
      display: style.display,
      visibility: style.visibility,
      scrollMarginTop: style.scrollMarginTop,
      scrollMarginBottom: style.scrollMarginBottom,
      text: (element.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 240)
    };
  })()`);
}

async function measureSheet(surface, contentSelector) {
  return surface.evaluate(`(() => {
    const content = document.querySelector(${JSON.stringify(contentSelector)});
    if (content === null) return { found: false };
    const modal = content.closest('.vg-modal');
    const backdrop = content.closest('.vg-modal-backdrop');
    if (modal === null) return { found: false };
    const rect = modal.getBoundingClientRect();
    const style = getComputedStyle(modal);
    const backdropStyle = backdrop ? getComputedStyle(backdrop) : null;
    return {
      found: true,
      left: Number(rect.left.toFixed(1)),
      top: Number(rect.top.toFixed(1)),
      right: Number(rect.right.toFixed(1)),
      bottom: Number(rect.bottom.toFixed(1)),
      width: Number(rect.width.toFixed(1)),
      height: Number(rect.height.toFixed(1)),
      inlineMaxHeight: modal.style.maxHeight,
      computedMaxHeight: style.maxHeight,
      backdropAlignItems: backdropStyle ? backdropStyle.alignItems : null,
      backdropPadding: backdropStyle ? backdropStyle.padding : null,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight
    };
  })()`);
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

async function countSelector(surface, selector) {
  return surface.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
}

async function fillTechnicianLogin(surface) {
  await setInput(surface, '#tech-email', TECHNICIAN_EMAIL);
  await setInput(surface, '#tech-password', TECHNICIAN_PASSWORD);
  return surface.evaluate(`(() => {
    const form = document.querySelector('#tech-email')?.closest('form');
    if (!form) return false;
    form.requestSubmit();
    return true;
  })()`);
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

async function clearHarnessOfflineQueue(surface) {
  try {
    return await surface.evaluate(`(async () => {
      if (typeof window.__harnessClearOfflineQueue !== 'function') return false;
      await window.__harnessClearOfflineQueue();
      return true;
    })()`);
  } catch {
    return false;
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 5. Superficie principal por viewport
// ─────────────────────────────────────────────────────────────────────────

async function runMainSurface(surface, viewport) {
  console.log(`\n--- Main · ${viewport.id} ---`);

  const loginReady = await waitFor(
    surface,
    `document.querySelector('[data-testid="technician-login-card"]') !== null`,
    `${viewport.id} · State A: tarjeta de acceso técnico visible`
  );

  if (loginReady) {
    const stateA = await surface.evaluate(`(() => {
      const bar = document.querySelector('.vg-profile-bar');
      const card = document.querySelector('[data-testid="technician-login-card"]');
      const email = document.querySelector('#tech-email');
      const password = document.querySelector('#tech-password');
      const submit = card ? card.querySelector('button[type="submit"]') : null;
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
    await assertSurfaceClean(surface, viewport, 'State A');
  }

  await fillTechnicianLogin(surface);

  const stateBReady = await waitForCondition(
    surface,
    `document.querySelector('#technician-stop-702') !== null
      && document.querySelector('[data-testid="offline-sync-tray"]') !== null
      && document.querySelector('[data-testid="tech-pending-critical-banner"]') !== null
      && document.querySelector('[data-testid="technician-route-name"]') !== null`,
    12000
  );
  assert(`${viewport.id} · State B: ruta, bandeja, banner y cabecera montados tras el acceso`, stateBReady);

  if (!stateBReady) {
    await assertNoJsErrors(surface, viewport, 'State B incompleto');
    return;
  }

  await sleep(200);

  const shell = await surface.evaluate(`(() => {
    const profileBar = document.querySelector('.vg-profile-bar');
    const navbar = document.querySelector('.vg-navbar');
    const header = document.querySelector('.vg-tech-route-header');
    const actions = document.querySelector('.vg-tech-route-actions');
    const roleGuide = document.querySelector('[data-testid="btn-role-guide-technician"]');
    const refresh = document.querySelector('[data-testid="btn-refresh-route"]');
    const headerRect = header ? header.getBoundingClientRect() : null;
    const navbarClass = navbar ? navbar.className : '';
    const actionsRect = actions ? actions.getBoundingClientRect() : null;
    return {
      profileBarPresent: profileBar !== null && getComputedStyle(profileBar).display !== 'none',
      navbarTechnician: navbar ? navbar.classList.contains('vg-navbar--technician-session') : false,
      navbarClass,
      headerHeight: headerRect ? Number(headerRect.height.toFixed(1)) : 0,
      headerMinHeight: header ? getComputedStyle(header).minHeight : '',
      actionsWidth: actionsRect ? Number(actionsRect.width.toFixed(1)) : 0,
      roleGuideVisible: Boolean(roleGuide) && getComputedStyle(roleGuide).display !== 'none',
      refreshAria: refresh ? refresh.getAttribute('aria-label') : null
    };
  })()`);

  assert(
    `${viewport.id} · State B oculta .vg-profile-bar y activa la cáscara técnica del navbar`,
    shell.profileBarPresent === false && shell.navbarTechnician === true,
    formatDetails(shell)
  );
  assert(
    `${viewport.id} · Cabecera compacta (~56-64 px) con Actualizar accesible`,
    shell.headerHeight >= 56
      && shell.headerHeight <= 64
      && shell.actionsWidth > 0
      && shell.refreshAria === 'Actualizar ruta'
      && (viewport.width > 700 || shell.roleGuideVisible === false),
    formatDetails(shell)
  );

  const resumeCount = await countSelector(surface, '[data-testid="btn-resume-pending-info"]');
  assert(
    `${viewport.id} · QA-14: un único btn-resume-pending-info en la parada PENDING_INFO`,
    resumeCount === 1,
    `count=${resumeCount}`
  );

  const routeOrder = await surface.evaluate(`(() => {
    const banner = document.querySelector('[data-testid="tech-pending-critical-banner"]');
    const active = document.querySelector('[data-testid="tech-active-stops-section"]');
    const firstCard = document.querySelector('#technician-stop-702');
    const secondCard = document.querySelector('#technician-stop-703');
    const rectOf = (el) => el ? el.getBoundingClientRect() : null;
    const b = rectOf(banner);
    const a = rectOf(active);
    const f = rectOf(firstCard);
    const s = rectOf(secondCard);
    return {
      bannerFound: Boolean(banner),
      amberFound: document.querySelector('[data-testid="tech-cold-chain-route-warning"]') !== null,
      criticalBannerCount: document.querySelectorAll('[data-testid="tech-cold-chain-route-warning"], [data-testid="tech-pending-critical-banner"]').length,
      bannerText: banner ? (banner.innerText || '').replace(/\\s+/g, ' ').trim() : '',
      activeFound: Boolean(active),
      activeText: active ? (active.innerText || '').replace(/\\s+/g, ' ').trim() : '',
      bannerRect: b ? { top: Number(b.top.toFixed(1)), bottom: Number(b.bottom.toFixed(1)) } : null,
      activeRect: a ? { top: Number(a.top.toFixed(1)), bottom: Number(a.bottom.toFixed(1)) } : null,
      firstCardRect: f ? {
        top: Number(f.top.toFixed(1)),
        bottom: Number(f.bottom.toFixed(1)),
        height: Number(f.height.toFixed(1)),
        left: Number(f.left.toFixed(1)),
        right: Number(f.right.toFixed(1))
      } : null,
      secondCardRect: s ? { top: Number(s.top.toFixed(1)) } : null,
      firstCardTicket: firstCard ? (firstCard.innerText || '').includes('INC-2026-0102') : false,
      criticalCard: secondCard ? secondCard.classList.contains('vg-route-card--critical') : false,
      viewportHeight: window.innerHeight,
      scrollY: window.scrollY
    };
  })()`);

  assert(
    `${viewport.id} · QA-10/K3: tech-pending-critical-banner va por encima de «En curso ahora» y de la primera parada`,
    routeOrder.bannerFound
      && routeOrder.bannerText.includes('crítica(s) pendiente(s)')
      && routeOrder.activeFound
      && routeOrder.activeText.includes('En curso ahora')
      && routeOrder.bannerRect.top < routeOrder.activeRect.top
      && routeOrder.activeRect.top < routeOrder.firstCardRect.top
      && routeOrder.firstCardTicket === true
      && routeOrder.criticalCard === true,
    formatDetails(routeOrder)
  );
  assert(
    `${viewport.id} · H-50-QA-05: una sola alerta crítica cuando la parada ya está en la ruta (sin banner ámbar duplicado)`,
    routeOrder.amberFound === false
      && routeOrder.criticalBannerCount === 1
      && routeOrder.bannerText.includes('en tu ruta')
      && !routeOrder.bannerText.includes('otra sede'),
    formatDetails(routeOrder)
  );

  const filterStrip = await surface.evaluate(`(() => {
    const strip = document.querySelector('.vg-tech-filter-strip');
    if (!strip) return { found: false };
    const stripRect = strip.getBoundingClientRect();
    const style = getComputedStyle(strip);
    const controls = [...strip.querySelectorAll('button, a')];
    const items = controls.map((control) => {
      const rect = control.getBoundingClientRect();
      return {
        text: (control.innerText || '').replace(/\\s+/g, ' ').trim(),
        left: Number(rect.left.toFixed(1)),
        right: Number(rect.right.toFixed(1)),
        top: Number(rect.top.toFixed(1)),
        bottom: Number(rect.bottom.toFixed(1)),
        width: Number(rect.width.toFixed(1)),
        height: Number(rect.height.toFixed(1)),
        clippedLeft: rect.left < stripRect.left - 0.5,
        clippedRight: rect.right > stripRect.right + 0.5
      };
    });
    return {
      found: true,
      overflowX: style.overflowX,
      flexWrap: style.flexWrap,
      whiteSpace: style.whiteSpace,
      scrollWidth: strip.scrollWidth,
      clientWidth: strip.clientWidth,
      scrollLeft: strip.scrollLeft,
      rect: {
        left: Number(stripRect.left.toFixed(1)),
        right: Number(stripRect.right.toFixed(1)),
        height: Number(stripRect.height.toFixed(1))
      },
      items
    };
  })()`);

  const filterLabels = filterStrip.found ? filterStrip.items.map((item) => item.text) : [];
  assert(
    `${viewport.id} · H-50-QA-06: tira de filtros con 7 controles (2 acciones y 5 filtros) de >= 44 px`,
    filterStrip.found
      && filterStrip.items.length === 7
      && filterStrip.items.every((item) => item.height >= 44 - 0.5 && item.width >= 44 - 0.5)
      && filterLabels.some((text) => text.includes('Ver Mapa de Ruta'))
      && filterLabels.some((text) => text.includes('Navegación GPS del día'))
      && ['Todas', 'En curso', 'Por iniciar', 'Repuestos', 'En espera']
        .every((label) => filterLabels.some((text) => text.includes(label))),
    formatDetails(filterStrip)
  );

  if (viewport.width >= 768) {
    assert(
      `${viewport.id} · H-50-QA-06: en escritorio los filtros envuelven sin scroll horizontal ni controles recortados`,
      filterStrip.flexWrap === 'wrap'
        && filterStrip.overflowX === 'visible'
        && filterStrip.scrollWidth <= filterStrip.clientWidth + 1
        && filterStrip.items.every((item) => !item.clippedLeft
          && !item.clippedRight
          && item.left >= filterStrip.rect.left - 0.5
          && item.right <= filterStrip.rect.right + 0.5
          && item.right <= viewport.width + 1),
      formatDetails(filterStrip)
    );
  } else {
    const scrolledFilterStrip = await surface.evaluate(`(() => {
      const strip = document.querySelector('.vg-tech-filter-strip');
      if (!strip) return { found: false };
      strip.scrollLeft = strip.scrollWidth;
      const stripRect = strip.getBoundingClientRect();
      const last = strip.querySelector('[data-testid="filter-pending-info"]');
      const lastRect = last ? last.getBoundingClientRect() : null;
      const state = {
        found: true,
        scrollLeft: Number(strip.scrollLeft.toFixed(1)),
        maxScrollLeft: Number((strip.scrollWidth - strip.clientWidth).toFixed(1)),
        lastLeft: lastRect ? Number(lastRect.left.toFixed(1)) : null,
        lastRight: lastRect ? Number(lastRect.right.toFixed(1)) : null,
        stripLeft: Number(stripRect.left.toFixed(1)),
        stripRight: Number(stripRect.right.toFixed(1)),
        lastClippedRight: lastRect ? lastRect.right > stripRect.right + 0.5 : true
      };
      strip.scrollLeft = 0;
      return state;
    })()`);
    assert(
      `${viewport.id} · H-50-QA-06: en móvil la tira conserva el desplazamiento horizontal y «En espera» es alcanzable`,
      filterStrip.overflowX === 'auto'
        && filterStrip.flexWrap === 'nowrap'
        && filterStrip.scrollWidth > filterStrip.clientWidth
        && scrolledFilterStrip.found
        && scrolledFilterStrip.scrollLeft > 0
        && scrolledFilterStrip.scrollLeft >= scrolledFilterStrip.maxScrollLeft - 1
        && scrolledFilterStrip.lastClippedRight === false
        && scrolledFilterStrip.lastRight <= viewport.width + 1,
      formatDetails({ filterStrip, scrolledFilterStrip })
    );
  }

  if (viewport.width === 360) {
    assert(
      '360x800 · Primera parada visible en el primer viewport',
      routeOrder.firstCardRect !== null
        && routeOrder.firstCardRect.top >= 0
        && routeOrder.firstCardRect.top < routeOrder.viewportHeight - 60,
      formatDetails(routeOrder.firstCardRect)
    );
  }

  const tray = await surface.evaluate(`(() => {
    const trayEl = document.querySelector('[data-testid="offline-sync-tray"]');
    if (!trayEl) return { found: false };
    const row = trayEl.firstElementChild;
    const rect = trayEl.getBoundingClientRect();
    const rowRect = row ? row.getBoundingClientRect() : null;
    return {
      found: true,
      compact: trayEl.classList.contains('vg-offline-tray--compact'),
      height: Number(rect.height.toFixed(1)),
      rowHeight: rowRect ? Number(rowRect.height.toFixed(1)) : 0,
      openTrayButton: document.querySelector('[data-testid="offline-open-tray"]') !== null,
      syncButton: document.querySelector('[data-testid="offline-sync-now"]') !== null,
      text: (trayEl.innerText || '').replace(/\\s+/g, ' ').trim()
    };
  })()`);

  assert(
    `${viewport.id} · Q3: tira offline compacta de una línea (44 px) sin botones expandidos`,
    tray.found
      && tray.compact === true
      && tray.rowHeight >= 44 - 0.5
      && tray.rowHeight <= 48
      && tray.height <= 70
      && tray.openTrayButton === false
      && tray.syncButton === false
      && tray.text.includes('En línea'),
    formatDetails(tray)
  );

  const nav = await surface.evaluate(`(() => {
    const navEl = document.querySelector('.vg-tech-bottom-nav');
    const header = document.querySelector('.vg-tech-route-header');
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
      itemHeights: items.map((item) => Number(item.getBoundingClientRect().height.toFixed(1))),
      headerTop: header ? Number(header.getBoundingClientRect().top.toFixed(1)) : null,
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
        && nav.headerTop !== null
        && nav.top < nav.headerTop,
      formatDetails(nav)
    );
  }

  const headerTargets = await measureTargets(surface, [
    '[data-testid="btn-shift-pill"]',
    '[data-testid="btn-open-offline-tray"]',
    '[data-testid="btn-refresh-route"]'
  ]);
  assertTargets(`${viewport.id} · Cabecera: controles táctiles >= 44×44 px`, headerTargets, 44, 44);

  const quickTargets = await measureTargets(surface, [
    '.vg-route-card__quick-bar button',
    '.vg-route-card__quick-bar a'
  ]);
  assertTargets(`${viewport.id} · Tarjeta: barra rápida GPS/Llamar/Chat/Más >= 44×44 px`, quickTargets, 44, 44);

  const ctaTargets = await measureTargets(surface, ['.vg-route-card__cta button']);
  assertTargets(`${viewport.id} · Tarjeta: CTA primaria (Iniciar/Resolver/Pausar) >= 48 px de alto`, ctaTargets, 48, 44);

  const navTargets = await measureTargets(surface, ['.vg-tech-bottom-nav__item']);
  assertTargets(`${viewport.id} · Barra de destinos: objetivos >= 44×44 px`, navTargets, 44, 44);

  const bannerTargets = await measureTargets(surface, ['[data-testid="tech-pending-critical-banner"] button']);
  assertTargets(`${viewport.id} · Banner crítico: «Ir a la parada» >= 44×44 px`, bannerTargets, 44, 44);

  await assertSurfaceClean(surface, viewport, 'State B ruta');

  // Q5 · Furgoneta debe montarse bajo demanda
  const vanBefore = await surface.evaluate(`(() => ({
    sectionMounted: document.querySelector('[data-testid="tech-van-stock-section"]') !== null,
    vanRequests: window.__requests.filter((request) => request.path === '/api/technician/van-stock').length
  }))()`);
  assert(
    `${viewport.id} · Q5: Furgoneta no se monta ni pide stock al arrancar Averías`,
    vanBefore.sectionMounted === false && vanBefore.vanRequests === 0,
    formatDetails(vanBefore)
  );

  // QA-14 · Hoja ••• Más de una parada ASSIGNED
  await clickSelector(surface, '#technician-stop-701 [data-testid="btn-stop-more"]');
  const moreReady = await waitFor(
    surface,
    `document.querySelector('[data-testid="tech-stop-more-sheet"]') !== null`,
    `${viewport.id} · Hoja «Más acciones de la parada» se abre`
  );

  if (moreReady) {
    const moreState = await surface.evaluate(`(() => ({
      pauseSheet: document.querySelector('[data-testid="tech-pause-choice-sheet"]') !== null,
      pauseNoAccess: document.querySelectorAll('[data-testid="btn-pause-no-access"]').length,
      title: (document.querySelector('.vg-modal__header')?.innerText || '').replace(/\\s+/g, ' ').trim()
    }))()`);
    assert(
      `${viewport.id} · QA-14: hoja Más con un único btn-pause-no-access y sin hoja Pausar simultánea`,
      moreState.pauseSheet === false
        && moreState.pauseNoAccess === 1
        && moreState.title.includes('Más acciones de la parada'),
      formatDetails(moreState)
    );

    const moreSheet = await measureSheet(surface, '[data-testid="tech-stop-more-sheet"]');
    assert(
      `${viewport.id} · Hoja Más: geometría <= 92dvh${viewport.width < 768 ? ' y anclada al borde inferior a ancho completo' : ''}`,
      moreSheet.found
        && moreSheet.inlineMaxHeight === '92dvh'
        && moreSheet.height <= viewport.height * 0.92 + 2
        && moreSheet.bottom <= viewport.height + 2
        && moreSheet.bottom >= viewport.height - 2
        && (viewport.width >= 768 || (moreSheet.width >= viewport.width - 2 && moreSheet.width <= viewport.width + 2)),
      formatDetails(moreSheet)
    );

    const moreTargets = await measureTargets(surface, ['.vg-modal-sheet-mobile .vg-btn']);
    assertTargets(`${viewport.id} · Hoja Más: botones >= 48 px de alto`, moreTargets, 48, 44);
    await assertSurfaceClean(surface, viewport, 'Hoja Más');

    await pressEscape(surface);
    const moreClosed = await waitForCondition(
      surface,
      `document.querySelector('[data-testid="tech-stop-more-sheet"]') === null`,
      3000
    );
    assert(`${viewport.id} · Q4: Escape cierra la hoja de consulta Más`, moreClosed);
  }

  // QA-14 · Hoja Pausar de parada IN_PROGRESS
  await clickSelector(surface, '#technician-stop-702 [data-testid="btn-stop-pause-menu"]');
  const pauseReady = await waitFor(
    surface,
    `document.querySelector('[data-testid="tech-pause-choice-sheet"]') !== null`,
    `${viewport.id} · Hoja «Pausar intervención» se abre`
  );

  if (pauseReady) {
    const pauseState = await surface.evaluate(`(() => ({
      moreSheet: document.querySelector('[data-testid="tech-stop-more-sheet"]') !== null,
      pauseNoAccess: document.querySelectorAll('[data-testid="btn-pause-no-access"]').length,
      partsButton: document.querySelector('[data-testid="btn-pause-parts"]') !== null
    }))()`);
    assert(
      `${viewport.id} · QA-14: hoja Pausar sustituye a Más y mantiene un único btn-pause-no-access`,
      pauseState.moreSheet === false
        && pauseState.pauseNoAccess === 1
        && pauseState.partsButton === true,
      formatDetails(pauseState)
    );
    const pauseSheet = await measureSheet(surface, '[data-testid="tech-pause-choice-sheet"]');
    assert(
      `${viewport.id} · Hoja Pausar: geometría <= 92dvh y anclaje inferior`,
      pauseSheet.found
        && pauseSheet.inlineMaxHeight === '92dvh'
        && pauseSheet.height <= viewport.height * 0.92 + 2
        && pauseSheet.bottom <= viewport.height + 2
        && pauseSheet.bottom >= viewport.height - 2,
      formatDetails(pauseSheet)
    );
    const pauseTargets = await measureTargets(surface, ['.vg-modal-sheet-mobile .vg-btn']);
    assertTargets(`${viewport.id} · Hoja Pausar: botones >= 48 px de alto`, pauseTargets, 48, 44);
    await assertSurfaceClean(surface, viewport, 'Hoja Pausar');

    await pressEscape(surface);
    const pauseClosed = await waitForCondition(
      surface,
      `document.querySelector('[data-testid="tech-pause-choice-sheet"]') === null`,
      3000
    );
    assert(`${viewport.id} · Q4: Escape cierra la hoja Pausar`, pauseClosed);
  }

  // Hoja Turno
  await clickSelector(surface, '[data-testid="btn-shift-pill"]');
  const shiftReady = await waitFor(
    surface,
    `document.querySelector('[data-testid="tech-shift-sheet"]') !== null`,
    `${viewport.id} · Hoja «Turno y jornada» se abre`
  );
  if (shiftReady) {
    const shiftSheet = await measureSheet(surface, '[data-testid="tech-shift-sheet"]');
    assert(
      `${viewport.id} · Hoja Turno: geometría <= 92dvh y anclaje inferior`,
      shiftSheet.found
        && shiftSheet.inlineMaxHeight === '92dvh'
        && shiftSheet.height <= viewport.height * 0.92 + 2
        && shiftSheet.bottom <= viewport.height + 2
        && shiftSheet.bottom >= viewport.height - 2,
      formatDetails(shiftSheet)
    );
    const shiftTargets = await measureTargets(surface, ['.vg-modal-sheet-mobile .vg-btn']);
    assertTargets(`${viewport.id} · Hoja Turno: botones >= 48 px de alto`, shiftTargets, 48, 44);
    await assertSurfaceClean(surface, viewport, 'Hoja Turno');
    await pressEscape(surface);
    const shiftClosed = await waitForCondition(
      surface,
      `document.querySelector('[data-testid="tech-shift-sheet"]') === null`,
      3000
    );
    assert(`${viewport.id} · Q4: Escape cierra la hoja Turno`, shiftClosed);
  }

  // Preventivo
  await clickSelector(surface, '[data-testid="tech-tab-preventive"]');
  const preventiveReady = await waitFor(
    surface,
    `document.querySelector('[data-testid="assigned-order-card"]') !== null
      && (document.querySelector('[data-testid="assigned-order-card"]').innerText || '').includes('PREV-2026-0010')`,
    `${viewport.id} · Pestaña Preventivo carga la orden asignada`
  );
  if (preventiveReady) {
    await assertSurfaceClean(surface, viewport, 'Preventivo');
  }

  // Furgoneta bajo demanda
  await clickSelector(surface, '[data-testid="tech-tab-van"]');
  const vanReady = await waitFor(
    surface,
    `document.querySelector('[data-testid="tech-van-stock-panel"]') !== null
      && document.querySelector('[data-testid="tech-van-stock-active-order"]') !== null`,
    `${viewport.id} · Q5: Furgoneta monta el panel y la carga expedida al abrir la pestaña`
  );
  if (vanReady) {
    const vanState = await surface.evaluate(`(() => ({
      section: document.querySelector('[data-testid="tech-van-stock-section"]') !== null,
      badge: (document.querySelector('[data-testid="tech-van-stock-badge"]')?.innerText || '').trim(),
      activeOrderText: (document.querySelector('[data-testid="tech-van-stock-active-order"]')?.innerText || '').replace(/\\s+/g, ' ').trim(),
      vanRequests: window.__requests.filter((request) => request.path === '/api/technician/van-stock').length
    }))()`);
    assert(
      `${viewport.id} · Q5/QA-7: badge de Furgoneta suma carga activa y entregas de taller (3)`,
      vanState.section === true
        && vanState.badge === '3'
        && vanState.activeOrderText.includes('CARGA-2026-0088')
        && vanState.activeOrderText.includes('Unidades: 2')
        && vanState.vanRequests === 1,
      formatDetails(vanState)
    );
    await assertSurfaceClean(surface, viewport, 'Furgoneta');
  }

  // Más (métricas, horas, accesos)
  await clickSelector(surface, '[data-testid="tech-tab-more"]');
  const moreTabReady = await waitFor(
    surface,
    `document.querySelector('[data-testid="tech-tab-metrics"]') !== null
      && document.querySelector('[data-testid="btn-open-my-hours"]') !== null
      && document.querySelector('[data-testid="btn-sanitary-quarantines"]') !== null
      && document.querySelector('[data-testid="btn-spoilage-acts-lookup"]') !== null`,
    `${viewport.id} · Pestaña Más aloja métricas, horas, cuarentenas y actas`
  );
  if (moreTabReady) {
    const moreTabAccess = await surface.evaluate(`(() => ({
      quickGuide: document.querySelector('[data-testid="btn-quick-guide"]') !== null
    }))()`);
    assert(
      `${viewport.id} · Más conserva la guía rápida A4`,
      moreTabAccess.quickGuide === true,
      formatDetails(moreTabAccess)
    );
    await clickSelector(surface, '[data-testid="tech-tab-metrics"]');
    const metricsReady = await waitFor(
      surface,
      `(document.querySelector('.vg-technician-metrics-view')?.innerText || '').includes('Mis Métricas de Rendimiento')
        && (document.querySelector('.vg-technician-metrics-view')?.innerText || '').includes('02h 15m')`,
      `${viewport.id} · Más muestra TechnicianMetricsView con métricas propias`
    );
    if (metricsReady) {
      await assertSurfaceClean(surface, viewport, 'Más · Métricas');
    }

    const hoursButton = await clickSelector(surface, '[data-testid="btn-open-my-hours"]');
    const hoursReady = hoursButton
      ? await waitFor(
        surface,
        `document.querySelector('[data-testid="modal-my-hours"]') !== null
          && document.querySelector('[data-testid="my-hours-sessions"]') !== null`,
        `${viewport.id} · «Mis Horas» abre y lista sesiones propias`
      )
      : false;
    if (hoursReady) {
      const hoursSheet = await measureSheet(surface, '[data-testid="modal-my-hours"]');
      assert(
        `${viewport.id} · Hoja Mis Horas: geometría <= 92dvh y anclaje inferior`,
        hoursSheet.found
          && hoursSheet.inlineMaxHeight === '92dvh'
          && hoursSheet.height <= viewport.height * 0.92 + 2
          && hoursSheet.bottom <= viewport.height + 2
          && hoursSheet.bottom >= viewport.height - 2,
        formatDetails(hoursSheet)
      );
      await assertSurfaceClean(surface, viewport, 'Hoja Mis Horas');
      await pressEscape(surface);
      const hoursClosed = await waitForCondition(
        surface,
        `document.querySelector('[data-testid="modal-my-hours"]') === null`,
        3000
      );
      assert(`${viewport.id} · Q4: Escape cierra la hoja Mis Horas`, hoursClosed);
    }
  }

  // Volver a Averías y probar hoja de formulario Resolver Avería (Q4/QA-9)
  await clickSelector(surface, '[data-testid="tech-tab-route"]');
  await waitForCondition(surface, `document.querySelector('#technician-stop-702') !== null`, 3000);

  const resolveClicked = await clickByText(surface, '#technician-stop-702', 'Resolver avería');
  const resolveReady = resolveClicked
    ? await waitFor(
      surface,
      `document.querySelector('#resolve-diagnosis-text') !== null
        && (document.querySelector('.vg-modal__header')?.innerText || '').includes('Documentar Resolución Técnica')`,
      `${viewport.id} · Hoja de formulario «Resolver Avería» se abre`
    )
    : false;

  if (resolveReady) {
    const resolveSheet = await measureSheet(surface, '#resolve-diagnosis-text');
    assert(
      `${viewport.id} · QA-9: hoja de formulario con max-height 92dvh y cabecera/cuerpo/pie`,
      resolveSheet.found
        && resolveSheet.inlineMaxHeight === '92dvh'
        && resolveSheet.height <= viewport.height * 0.92 + 2
        && resolveSheet.top >= 0
        && resolveSheet.bottom <= viewport.height + 2
        && resolveSheet.bottom >= viewport.height - 2
        && (viewport.width >= 768 || (resolveSheet.width >= viewport.width - 2 && resolveSheet.width <= viewport.width + 2)),
      formatDetails(resolveSheet)
    );

    const resolveUi = await surface.evaluate(`(() => {
      const diagnosis = document.querySelector('#resolve-diagnosis-text');
      const action = document.querySelector('#resolve-action-text');
      const footer = document.querySelector('.vg-modal-sheet-mobile .vg-modal__footer');
      const buttons = [...document.querySelectorAll('.vg-modal-sheet-mobile button')]
        .filter((button) => {
          const style = getComputedStyle(button);
          const rect = button.getBoundingClientRect();
          return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
        })
        .map((button) => ({
          text: (button.innerText || '').trim().slice(0, 30),
          width: Number(button.getBoundingClientRect().width.toFixed(1)),
          height: Number(button.getBoundingClientRect().height.toFixed(1))
        }));
      return {
        diagnosisFontSize: diagnosis ? parseFloat(getComputedStyle(diagnosis).fontSize) : 0,
        actionFontSize: action ? parseFloat(getComputedStyle(action).fontSize) : 0,
        footerPosition: footer ? getComputedStyle(footer).flexShrink : '',
        buttons
      };
    })()`);
    assert(
      `${viewport.id} · QA-9/C7: inputs >= 16 px en móvil y botones de hoja >= 48 px de alto y 44 px de ancho`,
      (viewport.width >= 768 || (resolveUi.diagnosisFontSize >= 16 && resolveUi.actionFontSize >= 16))
        && resolveUi.buttons.length > 0
        && resolveUi.buttons.every((button) => button.height >= 48 - 0.5 && button.width >= 44 - 0.5),
      formatDetails(resolveUi)
    );

    await assertSurfaceClean(surface, viewport, 'Hoja Resolver Avería');

    await setInput(surface, '#resolve-diagnosis-text', 'Diagnóstico en redacción con más de veinte caracteres.');
    await sleep(80);
    await pressEscape(surface);
    await sleep(200);
    const dirtyAfterEscape = await countSelector(surface, '#resolve-diagnosis-text');
    assert(
      `${viewport.id} · Q4/QA-9: borrador sucio bloquea cierre por Escape`,
      dirtyAfterEscape === 1,
      `stillOpen=${dirtyAfterEscape}`
    );

    await surface.evaluate(`document.querySelector('.vg-modal-backdrop')?.click()`);
    await sleep(200);
    const dirtyAfterBackdrop = await countSelector(surface, '#resolve-diagnosis-text');
    assert(
      `${viewport.id} · Q4/QA-9: borrador sucio bloquea cierre por backdrop`,
      dirtyAfterBackdrop === 1,
      `stillOpen=${dirtyAfterBackdrop}`
    );

    const cancelClicked = await clickByText(surface, '.vg-modal-sheet-mobile', 'Cancelar');
    const dirtyClosedByCancel = cancelClicked
      ? await waitForCondition(surface, `document.querySelector('#resolve-diagnosis-text') === null`, 3000)
      : false;
    assert(
      `${viewport.id} · Q4/QA-9: botón explícito Cancelar cierra la hoja con borrador sucio`,
      dirtyClosedByCancel
    );

    await clickByText(surface, '#technician-stop-702', 'Resolver avería');
    await waitForCondition(surface, `document.querySelector('#resolve-diagnosis-text') !== null`, 3000);
    await pressEscape(surface);
    const cleanClosedByEscape = await waitForCondition(
      surface,
      `document.querySelector('#resolve-diagnosis-text') === null`,
      3000
    );
    assert(
      `${viewport.id} · Q4: hoja de formulario limpia cierra con Escape`,
      cleanClosedByEscape
    );
  }

  // QA-15 · Badge de cola offline visible en navbar a 360 px sin overflow
  const seeded = await surface.evaluate(`window.__harnessSeedOfflineQueue().then((items) => items.length)`);
  const badgeReady = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="navbar-offline-queue-badge"]') !== null`,
    5000
  );
  assert(
    `${viewport.id} · QA-15: cola offline viva pinta navbar-offline-queue-badge`,
    seeded >= 1 && badgeReady === true,
    `seeded=${seeded}`
  );

  if (badgeReady) {
    const badgeState = await surface.evaluate(`(() => {
      const badge = document.querySelector('[data-testid="navbar-offline-queue-badge"]');
      const navbar = document.querySelector('.vg-navbar');
      const select = document.querySelector('[data-testid="profile-view-select"]');
      const guide = document.querySelector('[data-testid="navbar-btn-role-guide"]');
      const creds = document.querySelector('[data-testid="profile-credentials-toggle"]');
      const logout = document.querySelector('[data-testid="navbar-logout"]');
      const rectOf = (el) => el ? el.getBoundingClientRect() : null;
      const sizes = (el) => {
        const rect = rectOf(el);
        return rect ? { width: Number(rect.width.toFixed(1)), height: Number(rect.height.toFixed(1)) } : null;
      };
      return {
        badgeText: (badge?.innerText || '').trim(),
        navbarWidth: navbar ? Number(navbar.getBoundingClientRect().width.toFixed(1)) : 0,
        select: sizes(select),
        guide: sizes(guide),
        creds: sizes(creds),
        logout: sizes(logout),
        guideLabelHidden: guide ? getComputedStyle(guide.querySelector('.vg-navbar__compact-label')).position === 'absolute' : false,
        viewportWidth: window.innerWidth
      };
    })()`);
    assert(
      `${viewport.id} · QA-15: navbar con badge en cola visible sin overflow y controles >= 44 px en móvil`,
      badgeState.badgeText.includes('1')
        && badgeState.select !== null
        && badgeState.logout !== null
        && (viewport.width > 640 || (
          badgeState.guide && badgeState.guide.width >= 44 && badgeState.guide.height >= 44
          && badgeState.creds && badgeState.creds.width >= 44 && badgeState.creds.height >= 44
          && badgeState.logout.height >= 44
          && badgeState.select.width > 40
        )),
      formatDetails(badgeState)
    );
    await assertSurfaceClean(surface, viewport, 'State B con badge offline');
  }

  await assertNoJsErrors(surface, viewport, 'Main');
}

// ─────────────────────────────────────────────────────────────────────────
// 6. Copias > 4 h y > 12 h (QA-8) por viewport
// ─────────────────────────────────────────────────────────────────────────

async function runSnapshotAgeSurface(viewport, minutes, kind) {
  const surface = await openSurface(viewport, `/harness.html?tech=1&snapshot_age_minutes=${minutes}`);
  try {
    const loginReady = await waitForCondition(
      surface,
      `document.querySelector('[data-testid="technician-login-card"]') !== null`,
      10000
    );
    if (!loginReady) {
      assert(`${viewport.id} · QA-8 ${kind}: State A disponible`, false);
      return;
    }
    await fillTechnicianLogin(surface);
    const warningSelector = kind === 'stale' ? '[data-testid="offline-stale-warning"]' : '[data-testid="offline-readonly-warning"]';
    const warningReady = await waitFor(
      surface,
      `document.querySelector(${JSON.stringify(warningSelector)}) !== null`,
      `${viewport.id} · QA-8 ${kind}: aviso de vigencia visible`,
      12000
    );
    if (!warningReady) {
      return;
    }

    const state = await surface.evaluate(`(() => {
      const warning = document.querySelector(${JSON.stringify(warningSelector)});
      const tray = document.querySelector('[data-testid="offline-sync-tray"]');
      return {
        warningText: (warning?.innerText || '').replace(/\\s+/g, ' ').trim(),
        stalePresent: document.querySelector('[data-testid="offline-stale-warning"]') !== null,
        readonlyPresent: document.querySelector('[data-testid="offline-readonly-warning"]') !== null,
        compact: tray ? tray.classList.contains('vg-offline-tray--compact') : null,
        trayText: (tray?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 320)
      };
    })()`);
    if (kind === 'stale') {
      assert(
        `${viewport.id} · QA-8 > 4 h: aviso ámbar sin emoji y sin bloqueo de 12 h`,
        state.warningText.includes('4 horas')
          && state.readonlyPresent === false
          && state.compact === false
          && state.trayText.includes('En línea'),
        formatDetails(state)
      );
    } else {
      assert(
        `${viewport.id} · QA-8 > 12 h: aviso de solo lectura sin emoji`,
        state.warningText.includes('12 h')
          && state.warningText.includes('caducada')
          && state.compact === false,
        formatDetails(state)
      );
    }

    const targets = await measureTargets(surface, [
      '[data-testid="offline-open-tray"]',
      '[data-testid="offline-sync-now"]'
    ]);
    assertTargets(`${viewport.id} · QA-8 ${kind}: acciones de bandeja >= 44 px`, targets, 44, 44);
    await assertSurfaceClean(surface, viewport, `QA-8 ${kind}`);
    await assertNoJsErrors(surface, viewport, `QA-8 ${kind}`);
  } finally {
    await clearHarnessOfflineQueue(surface);
    await surface.close();
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 7. Deep link ?tech=1&ticket=... (QA-13) por viewport
// ─────────────────────────────────────────────────────────────────────────

async function runDeepLinkSurface(viewport) {
  const surface = await openSurface(
    viewport,
    `/harness.html?tech=1&ticket=${encodeURIComponent(DEEP_LINK_TICKET)}&route_delay_ms=1500`
  );
  try {
    const loginReady = await waitFor(
      surface,
      `document.querySelector('[data-testid="technician-login-card"]') !== null`,
      `${viewport.id} · QA-13: el deep link técnico no autentica y muestra State A`
    );
    if (!loginReady) {
      return;
    }

    await fillTechnicianLogin(surface);

    const filterReady = await waitForCondition(
      surface,
      `document.querySelector('[data-testid="filter-pending-info"]') !== null`,
      4000
    );
    let filterClicked = false;
    if (filterReady) {
      filterClicked = await clickSelector(surface, '[data-testid="filter-pending-info"]');
    }
    assert(
      `${viewport.id} · QA-13: se activa el filtro En espera mientras carga la ruta`,
      filterClicked === true
    );

    const targetReady = await waitFor(
      surface,
      `document.querySelector('#technician-stop-703') !== null`,
      `${viewport.id} · QA-13: la parada enlazada INC-2026-0103 aparece en la ruta`,
      12000
    );
    if (!targetReady) {
      await assertNoJsErrors(surface, viewport, 'QA-13 sin parada');
      return;
    }

    await sleep(900);

    const state = await surface.evaluate(`(() => {
      const target = document.querySelector('#technician-stop-703');
      const filter = document.querySelector('[data-testid="filter-pending-info"]');
      const routeTab = document.querySelector('[data-testid="tech-tab-route"]');
      const rect = target ? target.getBoundingClientRect() : null;
      const style = target ? getComputedStyle(target) : null;
      return {
        activeTabRoute: routeTab ? routeTab.classList.contains('vg-tech-bottom-nav__item--active') : false,
        filterReset: filter ? !filter.classList.contains('vg-btn-primary') : false,
        targetVisible: Boolean(rect) && rect.top < window.innerHeight - 40 && rect.bottom > 40,
        targetRect: rect ? { top: Number(rect.top.toFixed(1)), bottom: Number(rect.bottom.toFixed(1)) } : null,
        scrollMarginTop: style ? style.scrollMarginTop : '',
        scrollMarginBottom: style ? style.scrollMarginBottom : '',
        inlineStyle: target ? target.getAttribute('style') || '' : '',
        scrollY: window.scrollY
      };
    })()`);

    assert(
      `${viewport.id} · QA-13: deep link fuerza Ruta, limpia filtro, resalta la parada y respeta scroll-margin`,
      state.activeTabRoute === true
        && state.filterReset === true
        && state.targetVisible === true
        && state.scrollMarginTop === '84px'
        && state.scrollMarginBottom === '92px'
        && state.inlineStyle.includes('var(--color-primary)'),
      formatDetails(state)
    );

    await assertSurfaceClean(surface, viewport, 'QA-13 deep link');
    await assertNoJsErrors(surface, viewport, 'QA-13 deep link');
  } finally {
    await clearHarnessOfflineQueue(surface);
    await surface.close();
  }
}

async function runGuideHeadingCheck(viewport) {
  const surface = await openSurface(viewport, '/harness.html?tech=1&guides=1');
  try {
    await fillTechnicianLogin(surface);
    const ready = await waitForCondition(
      surface,
      `document.querySelector('details.vg-guide-accordion__disclosure .vg-guide-accordion__title') !== null`,
      12000
    );
    assert(`${viewport.id} · H-50-QA-04 técnico: guía de máquina montada`, ready);
    if (!ready) {
      await assertNoJsErrors(surface, viewport, 'Técnico con guía');
      return;
    }
    await surface.evaluate(`(() => {
      const details = document.querySelector('details.vg-guide-accordion__disclosure');
      if (details) details.open = true;
    })()`);
    await sleep(150);
    const hierarchy = await measureHeadingHierarchy(surface);
    assert(
      `${viewport.id} · H-50-QA-04 técnico: <h1> → <h2> máquina → <h3> guía → <h4> secciones sin saltos`,
      hierarchy.h1Count >= 1
        && hierarchy.skipped.length === 0
        && hierarchy.entries.some((entry) => entry.level === 2 && entry.text.includes('Sanden Vendo G-Drink'))
        && hierarchy.entries.some((entry) => entry.level === 3 && entry.text.includes('Guía rápida: atasco en carril'))
        && hierarchy.entries.some((entry) => entry.level === 4 && entry.text.includes('Códigos de display')),
      formatDetails(hierarchy)
    );
    await assertSurfaceClean(surface, viewport, 'Técnico con guía');
    await assertNoJsErrors(surface, viewport, 'Técnico con guía');
  } finally {
    await clearHarnessOfflineQueue(surface);
    await surface.close();
  }
}

async function runExternalCriticalBannerCheck(viewport) {
  const surface = await openSurface(viewport, '/harness.html?tech=1&external_critical=1');
  try {
    await fillTechnicianLogin(surface);
    const ready = await waitForCondition(
      surface,
      `document.querySelector('[data-testid="tech-cold-chain-route-warning"]') !== null
        && document.querySelector('[data-testid="tech-pending-critical-banner"]') !== null`,
      12000
    );
    assert(
      `${viewport.id} · H-50-QA-05: con una crítica externa y una en ruta se muestran ambos avisos`,
      ready
    );
    if (!ready) {
      await assertNoJsErrors(surface, viewport, 'H-50-QA-05 aviso externo');
      return;
    }

    const state = await surface.evaluate(`(() => {
      const amber = document.querySelector('[data-testid="tech-cold-chain-route-warning"]');
      const red = document.querySelector('[data-testid="tech-pending-critical-banner"]');
      const clean = (el) => el ? (el.innerText || '').replace(/\\s+/g, ' ').trim() : '';
      return {
        amberText: clean(amber),
        redText: clean(red),
        amberTop: amber ? Number(amber.getBoundingClientRect().top.toFixed(1)) : 0,
        redTop: red ? Number(red.getBoundingClientRect().top.toFixed(1)) : 0
      };
    })()`);

    assert(
      `${viewport.id} · H-50-QA-05: el resumen «en otra sede» cuenta solo la parada externa (1, no 2)`,
      state.amberText.includes('Prioridad sanitaria en otra sede')
        && state.amberText.includes('Tienes 1 parada(s) crítica(s) esperando')
        && state.amberText.includes('(1 de comida perecedera)'),
      formatDetails(state)
    );
    assert(
      `${viewport.id} · H-50-QA-05: el banner de ruta cuenta la parada propia y queda debajo del ámbar`,
      state.redText.includes('1 parada(s) crítica(s) pendiente(s) en tu ruta')
        && state.amberTop < state.redTop,
      formatDetails(state)
    );
    await assertSurfaceClean(surface, viewport, 'H-50-QA-05 aviso externo');
    await assertNoJsErrors(surface, viewport, 'H-50-QA-05 aviso externo');
  } finally {
    await clearHarnessOfflineQueue(surface);
    await surface.close();
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 8. Ejecutar la matriz de viewports
// ─────────────────────────────────────────────────────────────────────────

try {
  for (const viewport of VIEWPORTS) {
    const mainSurface = await openSurface(viewport, '/harness.html?tech=1');
    try {
      await runMainSurface(mainSurface, viewport);
    } catch (error) {
      failures++;
      assert(`${viewport.id} · La certificación principal se interrumpió`, false, `${error?.message ?? error}`);
    } finally {
      await clearHarnessOfflineQueue(mainSurface);
      await mainSurface.close();
    }

    await runGuideHeadingCheck(viewport);
    await runExternalCriticalBannerCheck(viewport);
    await runSnapshotAgeSurface(viewport, 300, 'stale');
    await runSnapshotAgeSurface(viewport, 780, 'expired');
    await runDeepLinkSurface(viewport);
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
  console.log(' RESULTADO: 100% EN VERDE. TÉCNICO M47 CERTIFICADO EN 4 VIEWPORTS.');
  console.log('======================================================================\n');
  process.exit(0);
}

console.log(' RESULTADO: FALLO EN LA CERTIFICACIÓN VISUAL DEL TÉCNICO M47.');
console.log('======================================================================\n');
process.exit(1);
