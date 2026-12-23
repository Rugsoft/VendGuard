/**
 * VendGuard - Certificación visual y responsiva M49 · Vistas Públicas «Estudio Cálido»
 * (T-M49-07)
 *
 * Monta la aplicación real (`App` -> `QrReportView` / `PublicRefundTrackingView`)
 * con los estilos de producción y una API simulada en `window.fetch` dentro de
 * Chromium headless, y certifica las 6 superficies públicas en los cuatro
 * viewports objetivo:
 *
 *   - 360 x 800
 *   - 768 x 1024
 *   - 1280 x 720
 *   - 1440 x 900
 *
 * Cobertura funcional y visual:
 *   - Cáscara `.vg-public-shell` de 560 px, cabecera sticky de 52 px con
 *     `<VgIcon name="shield-check" />`, marca e insignia contextual, y pie `©`.
 *   - `QrReportView` `CAN_REPORT` perecedera: ficha bloqueada (`QA-4`),
 *     radiogroup táctil de 5 categorías con «Prioridad sanitaria» (`QA-13`,
 *     `A3`), detalles de contacto plegados, devolución con `role="radiogroup"`
 *     (`QA-13`), precedencia de contacto visible (`Q1`/`QA-14`) y confirmación
 *     con resguardo, PIN `tabular-nums` y «Copiar PIN» única (`Q5`, `QA-17`).
 *   - Estados bloqueantes/auxiliares: cuarentena Art. II con carmesí de tokens y
 *     salida `vg-btn-secondary` (`K3`), pausa estacional, máquina inactiva con
 *     `tel:` primario, avería activa con «Aportar observación adicional» (`Q4`),
 *     garantía con `vg-btn-warning` (`A2`), `LOAD_ERROR` con `Reintentar` (`Q2`)
 *     y `NOT_FOUND`.
 *   - `PublicRefundTrackingView`: «Acción Primero» (PIN o rectificación antes
 *     del resumen), recarga no destructiva tras rectificación (`Q3`), estado
 *     `REJECTED` con `skipped` + `rejected` (`A1`), 8 badges pastel, ausencia de
 *     `✓` literal y blindaje Art. V.4.
 *   - `prefers-reduced-motion: reduce` anula animaciones de skeletons/spinners.
 *   - `0` errores JS, `0` desbordamiento horizontal, `0` emojis visibles en DOM,
 *     objetivos táctiles `>= 44 px` e inputs `>= 16 px` en `360×800`.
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
const HARNESS_PATH = join(PROJECT_ROOT, 'tests', 'frontend', 'public_views_estudio_calido_layout_harness.html');

const VIEWPORTS = [
  { id: '360x800', width: 360, height: 800, mobile: true },
  { id: '768x1024', width: 768, height: 1024, mobile: false },
  { id: '1280x720', width: 1280, height: 720, mobile: false },
  { id: '1440x900', width: 1440, height: 900, mobile: false }
];

const EMOJI_PATTERN_SOURCE = '[\\p{Extended_Pictographic}★✕✓✗✘]';

const COLOR_TOKENS = [
  '--color-canvas',
  '--color-ink',
  '--color-ink-muted',
  '--color-surface-card',
  '--color-surface-1',
  '--color-hairline',
  '--color-primary-subtle',
  '--color-primary-dark',
  '--color-error-bg',
  '--color-error-border',
  '--color-error-text',
  '--color-info-bg',
  '--color-info-border',
  '--color-info-text',
  '--color-warning-bg',
  '--color-warning-border',
  '--color-warning-text',
  '--color-success-bg',
  '--color-success-border',
  '--color-success-text',
  '--color-pastel-lavender-bg',
  '--color-pastel-lavender-border',
  '--color-pastel-lavender-text'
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
  notExecutable('No se encontró Chrome, Edge ni Chromium. Define VENDGUARD_CHROME_PATH para certificar el layout M49.');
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
console.log(' VENDGUARD · Certificación visual M49 · Vistas Públicas «Estudio Cálido»');
console.log(` Navegador: ${browserPath}`);
console.log(' Categoría: new_engine (canal propio, fuera de la batería hermética)');
console.log('======================================================================\n');

// ─────────────────────────────────────────────────────────────────────────
// 3. Lanzar Chromium y conectar por DevTools
// ─────────────────────────────────────────────────────────────────────────

const profileDirectory = mkdtempSync(join(tmpdir(), 'vendguard-m49-public-'));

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
    throw new Error(`El arnés M49 no terminó de cargar. Estado: ${JSON.stringify(state)}`);
  }

  const state = await evaluate('window.__harnessState ?? {}');
  if (state.initialized !== true || state.error !== null) {
    throw new Error(`El arnés M49 falló al montar la App: ${JSON.stringify(state)}`);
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

async function measureDocument(surface) {
  return surface.evaluate(`(() => {
    const viewportWidth = document.documentElement.clientWidth;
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
        return outside && !insideClippedContainer(element);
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
    const pattern = new RegExp(${JSON.stringify(EMOJI_PATTERN_SOURCE)}, 'gu');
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
    `${viewport.id} · ${label}: cero emojis visibles en DOM (salvo © legal)`,
    emoji.count === 0,
    emoji.count === 0 ? '' : formatDetails(emoji)
  );
}

async function assertNoJsErrors(surface, viewport, label) {
  const clean = surface.consoleErrors.length === 0
    && surface.exceptions.length === 0
    && surface.logErrors.length === 0;
  assert(
    `${viewport.id} · ${label}: cero errores JS, excepciones y logs de error`,
    clean,
    clean ? '' : formatDetails({
      consoleErrors: surface.consoleErrors.slice(0, 5),
      exceptions: surface.exceptions.slice(0, 5),
      logErrors: surface.logErrors.slice(0, 5)
    })
  );
}

async function measureTokens(surface, names = COLOR_TOKENS) {
  return surface.evaluate(`(() => {
    const names = ${JSON.stringify(names)};
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;';
    document.body.appendChild(probe);
    const values = {};
    for (const name of names) {
      probe.style.backgroundColor = 'var(' + name + ')';
      values[name] = getComputedStyle(probe).backgroundColor;
    }
    probe.remove();
    return values;
  })()`);
}

async function measureElement(surface, selector) {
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
      position: style.position,
      backgroundColor: style.backgroundColor,
      borderTopColor: style.borderTopColor,
      borderTopStyle: style.borderTopStyle,
      borderTopWidth: style.borderTopWidth,
      color: style.color,
      borderRadius: style.borderRadius,
      maxWidth: style.maxWidth,
      fontVariantNumeric: style.fontVariantNumeric,
      fontSize: parseFloat(style.fontSize),
      className: typeof element.className === 'string' ? element.className : '',
      role: element.getAttribute('role') || '',
      text: (element.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 2000)
    };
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

async function countSelector(surface, selector) {
  return surface.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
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
          tag: element.tagName,
          testid: element.getAttribute('data-testid') || '',
          text: (element.innerText || element.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 50),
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

async function measureVisibleInputs(surface) {
  return surface.evaluate(`(() => {
    const items = [];
    const selector = '.vg-public-shell input:not([type="checkbox"]):not([type="radio"]), .vg-public-shell textarea, .vg-public-shell select';
    for (const element of document.querySelectorAll(selector)) {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      if (style.display === 'none' || style.visibility === 'hidden' || rect.width <= 2 || rect.height <= 2) {
        continue;
      }
      items.push({
        id: element.id || '',
        type: element.getAttribute('type') || element.tagName.toLowerCase(),
        fontSize: Number(parseFloat(style.fontSize).toFixed(2)),
        height: Number(rect.height.toFixed(1)),
        width: Number(rect.width.toFixed(1)),
        borderTopColor: style.borderTopColor
      });
    }
    return items;
  })()`);
}

function assertInputs(description, items, requireFont16) {
  const offenders = items.filter((item) => item.height < 43.5 || (requireFont16 && item.fontSize < 15.99));
  assert(
    description,
    items.length > 0 && offenders.length === 0,
    formatDetails({ count: items.length, requireFont16, offenders })
  );
}

/**
 * Mide si el placeholder de un input o textarea cabe en su caja visible sin recortes
 * (H-49-UI-06/07). Usa canvas para medir el texto con la fuente computada real.
 */
async function measurePlaceholderFits(surface, selector) {
  return surface.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return { found: false };
    const style = getComputedStyle(el);
    const placeholder = el.getAttribute('placeholder') || '';
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    ctx.font = style.font;
    const innerWidth = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const innerHeight = el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
    if (el.tagName === 'TEXTAREA') {
      const words = placeholder.split(/\s+/).filter(Boolean);
      let lines = 1;
      let line = '';
      for (const word of words) {
        const candidate = line ? line + ' ' + word : word;
        if (ctx.measureText(candidate).width > innerWidth && line) {
          lines++;
          line = word;
        } else {
          line = candidate;
        }
      }
      const needed = lines * lineHeight;
      return { found: true, placeholder, lines, needed: Number(needed.toFixed(1)), innerHeight: Number(innerHeight.toFixed(1)), fits: needed <= innerHeight + 1.5 };
    }
    const textWidth = ctx.measureText(placeholder).width;
    return { found: true, placeholder, textWidth: Number(textWidth.toFixed(1)), innerWidth: Number(innerWidth.toFixed(1)), fits: textWidth <= innerWidth };
  })()`);
}

async function assertTabular(surface, viewport, selectors, label) {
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
    `${viewport.id} · ${label}: font-variant-numeric tabular-nums`,
    state.missing.length === 0 && state.rows.length > 0 && offenders.length === 0,
    formatDetails({ missing: state.missing, total: state.rows.length, offenders: offenders.slice(0, 12) })
  );
}

async function assertShell(surface, viewport, expectedBadge, tokens) {
  const shell = await surface.evaluate(`(() => {
    const shell = document.querySelector('.vg-public-shell');
    const header = document.querySelector('.vg-public-header');
    const main = document.querySelector('.vg-public-main');
    const footer = document.querySelector('.vg-public-footer');
    const badge = header ? header.querySelector('.vg-badge') : null;
    const headerStyle = header ? getComputedStyle(header) : null;
    const mainRect = main ? main.getBoundingClientRect() : null;
    return {
      shell: shell !== null,
      headerSticky: headerStyle ? headerStyle.position : '',
      headerTop: header ? Number(header.getBoundingClientRect().top.toFixed(1)) : -1,
      headerHeight: header ? Number(header.getBoundingClientRect().height.toFixed(1)) : 0,
      headerIcon: header ? header.querySelector('svg') !== null : false,
      headerBrand: header ? (header.innerText || '').includes('VendGuard') : false,
      badgeText: badge ? (badge.innerText || '').replace(/\\s+/g, ' ').trim() : '',
      mainWidth: mainRect ? Number(mainRect.width.toFixed(1)) : 0,
      mainMaxWidth: main ? getComputedStyle(main).maxWidth : '',
      footerText: footer ? (footer.innerText || '').replace(/\\s+/g, ' ').trim() : '',
      background: shell ? getComputedStyle(shell).backgroundColor : ''
    };
  })()`);
  assert(
    `${viewport.id} · D1 cáscara .vg-public-shell: cabecera sticky 52 px con VgIcon/VendGuard/«${expectedBadge}», main 560 px y pie ©`,
    shell.shell
      && shell.headerSticky === 'sticky'
      && shell.headerHeight >= 52
      && shell.headerHeight <= 64
      && shell.headerIcon
      && shell.headerBrand
      && shell.badgeText.includes(expectedBadge)
      && shell.mainMaxWidth === '560px'
      && shell.mainWidth <= 560.5
      && shell.footerText.includes('©')
      && shell.background === tokens['--color-canvas'],
    formatDetails(shell)
  );
}

async function runLoadingAndMotion(surface, viewport, label) {
  const normal = await surface.evaluate(`(() => {
    const line = document.querySelector('.vg-public-skeleton-line');
    const spinner = document.querySelector('.vg-public-spinner');
    if (line === null || spinner === null) return { found: false };
    return {
      found: true,
      lineAnimation: getComputedStyle(line).animationName,
      spinnerAnimation: getComputedStyle(spinner).animationName
    };
  })()`);
  assert(
    `${viewport.id} · ${label}: skeleton y spinner animados durante la carga inicial`,
    normal.found && normal.lineAnimation !== 'none' && normal.spinnerAnimation !== 'none',
    formatDetails(normal)
  );

  let reduced = { found: false };
  try {
    await surface.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
    });
    await sleep(40);
    reduced = await surface.evaluate(`(() => {
      const line = document.querySelector('.vg-public-skeleton-line');
      const spinner = document.querySelector('.vg-public-spinner');
      if (line === null || spinner === null) return { found: false };
      return {
        found: true,
        matchReduce: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        lineAnimation: getComputedStyle(line).animationName,
        spinnerAnimation: getComputedStyle(spinner).animationName
      };
    })()`);
  } finally {
    await surface.send('Emulation.setEmulatedMedia', { features: [] });
  }

  assert(
    `${viewport.id} · ${label}: prefers-reduced-motion reduce anula animaciones de skeleton y spinner (RNF-04)`,
    reduced.found
      && reduced.matchReduce === true
      && reduced.lineAnimation === 'none'
      && reduced.spinnerAnimation === 'none',
    formatDetails(reduced)
  );
}

async function assertPinCopyFeedback(surface, viewport, buttonSelector, feedbackSelector, label) {
  const clicked = await clickSelector(surface, buttonSelector);
  const shown = await waitForCondition(
    surface,
    `(() => { const el = document.querySelector(${JSON.stringify(feedbackSelector)}); return el !== null && (el.innerText || '').trim().length > 0; })()`,
    4000
  );
  const feedback = shown
    ? await surface.evaluate(`(document.querySelector(${JSON.stringify(feedbackSelector)})?.innerText || '').trim()`)
    : '';
  assert(
    `${viewport.id} · ${label}: «Copiar PIN» responde con aviso inline accesible (Q5)`,
    clicked && shown && ['Copiado', 'No se pudo copiar; anota el PIN mostrado arriba'].includes(feedback),
    formatDetails({ clicked, shown, feedback })
  );
}

// ─────────────────────────────────────────────────────────────────────────
// 5. QrReportView · CAN_REPORT + confirmación con devolución
// ─────────────────────────────────────────────────────────────────────────

async function runCanReportViewport(viewport) {
  console.log(`\n── ${viewport.id} · QrReportView · CAN_REPORT + confirmación ──`);
  const surface = await openSurface(viewport, '/harness.html?qr=VEND-PERISH&site=SEDE-BCN-01&delay=1100');
  try {
    await runLoadingAndMotion(surface, viewport, 'QR carga inicial');
    const loaded = await waitForCondition(
      surface,
      `document.querySelector('[data-testid="machine-locked-chip"]') !== null
        && document.querySelector('[data-testid="report-form-card"]') !== null
        && document.querySelector('[data-testid="loading-state"]') === null`,
      6000
    );
    assert(`${viewport.id} · QR CAN_REPORT: el skeleton cede a la ficha y al formulario`, loaded);
    if (!loaded) {
      await assertNoJsErrors(surface, viewport, 'QR CAN_REPORT incompleto');
      return;
    }

    const tokens = await measureTokens(surface);
    await assertShell(surface, viewport, 'Asistencia QR', tokens);

    const chip = await surface.evaluate(`(() => {
      const chip = document.querySelector('[data-testid="machine-locked-chip"]');
      if (!chip) return { found: false };
      const codeSpan = [...chip.querySelectorAll('.vg-badge span')]
        .find((el) => (el.innerText || '').includes('VEND-0101')) || null;
      return {
        found: true,
        text: (chip.innerText || '').replace(/\\s+/g, ' ').trim(),
        svgCount: chip.querySelectorAll('svg').length,
        codeTabular: codeSpan ? getComputedStyle(codeSpan).fontVariantNumeric : ''
      };
    })()`);
    assert(
      `${viewport.id} · QA-4 ficha bloqueada con VgIcon lock/ubicación, «Bloqueada en selección» y código tabular`,
      chip.found
        && chip.text.includes('[VEND-0101]')
        && chip.text.includes('Bloqueada en selección')
        && chip.svgCount >= 3
        && chip.codeTabular === 'tabular-nums',
      formatDetails(chip)
    );

    const banner = await measureElement(surface, '[data-testid="perishable-health-banner"]');
    assert(
      `${viewport.id} · Art. II banner de alimentos perecederos en carmesí de tokens`,
      banner.found
        && banner.text.includes('Máquina de alimentos frescos')
        && banner.backgroundColor === tokens['--color-error-bg']
        && banner.borderTopColor === tokens['--color-error-border'],
      formatDetails(banner)
    );

    const categories = await surface.evaluate(`(() => {
      const fieldset = document.querySelector('[data-testid="category-select"]');
      if (!fieldset) return { found: false };
      const labels = [...fieldset.querySelectorAll('.vg-public-radio-option')];
      const radios = [...fieldset.querySelectorAll('input[type="radio"]')];
      const checked = radios.find((radio) => radio.checked);
      const cold = labels.find((label) => label.querySelector('input[type="radio"][value="TEMPERATURE_COLD"]') !== null);
      return {
        found: true,
        role: fieldset.getAttribute('role'),
        id: fieldset.id,
        legend: fieldset.querySelector('legend') ? (fieldset.querySelector('legend').innerText || '').trim() : '',
        labels: labels.map((label) => ({
          text: (label.innerText || '').replace(/\\s+/g, ' ').trim(),
          height: Number(label.getBoundingClientRect().height.toFixed(1))
        })),
        radioCount: radios.length,
        checkedValue: checked ? checked.value : '',
        coldHasPriority: cold ? (cold.innerText || '').includes('Prioridad sanitaria') && cold.querySelector('.vg-badge') !== null : false,
        svgCount: fieldset.querySelectorAll('svg').length
      };
    })()`);
    assert(
      `${viewport.id} · QA-13/A3 radiogroup táctil de 5 categorías con «Prioridad sanitaria» en TEMPERATURE_COLD`,
      categories.found
        && categories.role === 'radiogroup'
        && categories.id === 'category-select'
        && categories.legend.includes('Tipo de problema')
        && categories.labels.length === 5
        && categories.radioCount === 5
        && categories.checkedValue === 'TEMPERATURE_COLD'
        && categories.labels.every((label) => label.height >= 44)
        && categories.coldHasPriority
        && categories.svgCount >= 5,
      formatDetails(categories)
    );

    const details = await surface.evaluate(`(() => {
      const details = document.querySelector('.vg-public-details');
      const summary = details ? details.querySelector('summary') : null;
      return {
        found: details !== null,
        open: details ? details.open : null,
        summaryHeight: summary ? Number(summary.getBoundingClientRect().height.toFixed(1)) : 0,
        hasReporterInputs: details
          ? details.querySelector('[data-testid="reporter-name-input"]') !== null
            && details.querySelector('[data-testid="reporter-phone-input"]') !== null
            && details.querySelector('[data-testid="reporter-email-input"]') !== null
          : false
      };
    })()`);
    assert(
      `${viewport.id} · Q1 detalles de contacto plegados por defecto con summary táctil ≥ 44 px`,
      details.found && details.open === false && details.summaryHeight >= 44 && details.hasReporterInputs,
      formatDetails(details)
    );

    const initialTargets = await measureTargets(surface, [
      '[data-testid="report-form-card"] .vg-btn',
      '.vg-public-radio-option',
      '.vg-public-details summary',
      'label[for="refund-request-toggle"]'
    ]);
    assertTargets(`${viewport.id} · RNF-03 formulario QR: controles táctiles ≥ 44 px`, initialTargets, 44, 44);

    await assertTabular(surface, viewport, [
      '[data-testid="machine-locked-chip"] .vg-badge'
    ], 'RNF-01 código de máquina');

    const initialInputs = await measureVisibleInputs(surface);
    assertInputs(
      `${viewport.id} · RNF-03 formulario QR: inputs visibles ≥ 44 px${viewport.width < 768 ? ' y ≥ 16 px de fuente' : ''}`,
      initialInputs,
      viewport.width < 768
    );

    const photoPicker = await surface.evaluate(`(() => {
      const button = document.querySelector('[data-testid="photo-picker-btn"]');
      const input = document.querySelector('#photo-input');
      if (!button || !input) return { found: false };
      const rect = button.getBoundingClientRect();
      const label = button.querySelector('span');
      return {
        found: true,
        height: Number(rect.height.toFixed(1)),
        width: Number(rect.width.toFixed(1)),
        scrollWidth: button.scrollWidth,
        clientWidth: button.clientWidth,
        inputHidden: input.hidden === true && input.getClientRects().length === 0,
        text: label ? (label.innerText || '').trim() : ''
      };
    })()`);
    const descriptionPlaceholder = await measurePlaceholderFits(surface, '#description-input');
    const disclosureClosed = await surface.evaluate(`(() => {
      const details = document.querySelector('.vg-public-details');
      const summary = details ? details.querySelector('summary') : null;
      if (!details || !summary) return { found: false };
      const style = getComputedStyle(summary, '::after');
      return {
        found: true,
        open: details.open,
        content: style.content,
        width: parseFloat(style.width) || 0,
        borderRightWidth: parseFloat(style.borderRightWidth) || 0,
        transform: style.transform
      };
    })()`);
    const detailsOpened = await clickSelector(surface, '.vg-public-details summary');
    const detailsOpen = await waitForCondition(surface, `document.querySelector('.vg-public-details')?.open === true`, 3000);
    await sleep(250);
    const disclosureOpened = await surface.evaluate(`(() => {
      const details = document.querySelector('.vg-public-details');
      const summary = details ? details.querySelector('summary') : null;
      if (!details || !summary) return { found: false };
      const style = getComputedStyle(summary, '::after');
      return { found: true, open: details.open, transform: style.transform, summaryHeight: Number(summary.getBoundingClientRect().height.toFixed(1)) };
    })()`);
    const namePlaceholder = await measurePlaceholderFits(surface, '[data-testid="reporter-name-input"]');
    assert(
      `${viewport.id} · H-49-UI-04/05/06/07 formulario: selector de foto táctil, placeholders que caben y chevron visible en el resumen`,
      photoPicker.found
        && photoPicker.height >= 44
        && photoPicker.scrollWidth <= photoPicker.clientWidth + 1
        && photoPicker.inputHidden
        && photoPicker.text.includes('Seleccionar foto')
        && descriptionPlaceholder.found
        && descriptionPlaceholder.fits
        && disclosureClosed.found
        && !disclosureClosed.open
        && disclosureClosed.content !== 'none'
        && disclosureClosed.width > 0
        && disclosureClosed.borderRightWidth > 0
        && detailsOpened
        && detailsOpen
        && disclosureOpened.found
        && disclosureOpened.open
        && disclosureOpened.transform !== disclosureClosed.transform
        && disclosureOpened.summaryHeight >= 44
        && namePlaceholder.found
        && namePlaceholder.fits,
      formatDetails({ photoPicker, descriptionPlaceholder, disclosureClosed, disclosureOpened, namePlaceholder })
    );
    await assertSurfaceClean(surface, viewport, 'QR CAN_REPORT inicial');
    await assertNoJsErrors(surface, viewport, 'QR CAN_REPORT inicial');

    // Activar devolución (Q1 / QA-13 / QA-14)
    const toggled = await clickSelector(surface, '#refund-request-toggle');
    const refundOpen = await waitForCondition(surface, `document.querySelector('[data-testid="refund-request-fields"]') !== null`, 4000);
    assert(`${viewport.id} · RF-02.3 el toggle de devolución despliega los campos`, toggled && refundOpen);

    const refundFields = await surface.evaluate(`(() => {
      const method = document.querySelector('[data-testid="refund-compensation-method"]');
      const methodLabels = method ? [...method.querySelectorAll('.vg-public-method-option')] : [];
      const amount = document.querySelector('[data-testid="refund-claimed-amount"]');
      const emailHint = document.querySelector('#reporter-email-hint');
      return {
        hasRefundName: document.querySelector('#refund-claimant-name') !== null,
        hasRefundContact: document.querySelector('#refund-claimant-contact') !== null,
        hasReporterName: document.querySelector('[data-testid="reporter-name-input"]') !== null,
        hasReporterPhone: document.querySelector('[data-testid="reporter-phone-input"]') !== null,
        hasReporterEmail: document.querySelector('[data-testid="reporter-email-input"]') !== null,
        emailHint: (emailHint?.innerText || '').includes('Tu correo no se publica'),
        methodRole: method ? method.getAttribute('role') : '',
        methodId: method ? method.id : '',
        methodCount: methodLabels.length,
        methodHeights: methodLabels.map((label) => Number(label.getBoundingClientRect().height.toFixed(1))),
        radiosChecked: method ? [...method.querySelectorAll('input[type="radio"]')].filter((radio) => radio.checked).map((radio) => radio.value) : [],
        amountDescribedBy: amount ? amount.getAttribute('aria-describedby') : ''
      };
    })()`);
    assert(
      `${viewport.id} · Q1/QA-14 devolución oculta los campos duplicados y conserva el correo opt-in`,
      refundFields.hasRefundName
        && refundFields.hasRefundContact
        && !refundFields.hasReporterName
        && !refundFields.hasReporterPhone
        && refundFields.hasReporterEmail
        && refundFields.emailHint,
      formatDetails(refundFields)
    );
    assert(
      `${viewport.id} · QA-13 selector de método táctil role=radiogroup con 3 opciones ≥ 44 px y EN_MANO_SEDE seleccionado`,
      refundFields.methodRole === 'radiogroup'
        && refundFields.methodId === 'refund-compensation-method'
        && refundFields.methodCount === 3
        && refundFields.methodHeights.every((height) => height >= 44)
        && refundFields.radiosChecked.join('|') === 'EN_MANO_SEDE'
        && refundFields.amountDescribedBy.includes('refund-claimed-amount-hint'),
      formatDetails(refundFields)
    );

    const refundTargets = await measureTargets(surface, [
      '[data-testid="refund-request-fields"] .vg-public-method-option',
      '.vg-public-radio-option',
      '[data-testid="report-form-card"] .vg-btn',
      '.vg-public-details summary'
    ]);
    assertTargets(`${viewport.id} · RNF-03 formulario con devolución: controles táctiles ≥ 44 px`, refundTargets, 44, 44);

    const refundInputs = await measureVisibleInputs(surface);
    assertInputs(
      `${viewport.id} · RNF-03 formulario con devolución: inputs visibles ≥ 44 px${viewport.width < 768 ? ' y ≥ 16 px de fuente' : ''}`,
      refundInputs,
      viewport.width < 768
    );

    await setInput(surface, '#refund-claimant-name', 'Laura Ciudadana');
    await setInput(surface, '#refund-claimant-contact', '600111222');
    await setInput(surface, '#refund-claimed-amount', '2.50');
    await setInput(surface, '#description-input', 'La máquina retuvo mi moneda sin entregar el café.');
    await sleep(80);

    const submitReady = await surface.evaluate(`(() => {
      const submit = document.querySelector('[data-testid="submit-report-btn"]');
      return submit ? { found: true, disabled: submit.disabled } : { found: false };
    })()`);
    assert(`${viewport.id} · el formulario QR completo habilita el envío`, submitReady.found && submitReady.disabled === false, formatDetails(submitReady));

    await surface.evaluate(`document.querySelector('[data-testid="report-form-card"] form').requestSubmit()`);
    const confirmed = await waitForCondition(
      surface,
      `document.querySelector('[data-testid="confirmation-card"]') !== null
        && document.querySelector('[data-testid="refund-receipt-card"]') !== null`,
      6000
    );
    assert(`${viewport.id} · confirmación con resguardo de devolución visible tras enviar`, confirmed);
    if (!confirmed) {
      await assertNoJsErrors(surface, viewport, 'QR confirmación incompleta');
      return;
    }

    const confirmation = await surface.evaluate(`(() => {
      const card = document.querySelector('[data-testid="confirmation-card"]');
      if (!card) return { found: false };
      const ticket = document.querySelector('[data-testid="ticket-code-badge"]');
      const pin = document.querySelector('[data-testid="refund-pickup-pin"]');
      const pinStrong = pin ? pin.querySelector('.vg-public-pin-display') : null;
      const copyButtons = [...card.querySelectorAll('button')].filter((button) => (button.innerText || '').includes('Copiar'));
      const tracking = document.querySelector('[data-testid="refund-tracking-link"]');
      const homeButtons = [...card.querySelectorAll('button')].filter((button) => (button.innerText || '').includes('Ir a la portada de VendGuard'));
      const receipt = document.querySelector('[data-testid="refund-receipt-card"]');
      if (tracking) {
        tracking.addEventListener('click', (event) => event.preventDefault(), { once: true });
      }
      return {
        found: true,
        ticketText: ticket ? (ticket.innerText || '').replace(/\\s+/g, ' ').trim() : '',
        ticketTabular: ticket ? getComputedStyle(ticket).fontVariantNumeric : '',
        pinText: pinStrong ? (pinStrong.innerText || '').trim() : '',
        pinTabular: pinStrong ? getComputedStyle(pinStrong).fontVariantNumeric : '',
        copyCount: copyButtons.length,
        copyText: copyButtons[0] ? (copyButtons[0].innerText || '').replace(/\\s+/g, ' ').trim() : '',
        copyTestid: copyButtons[0] ? copyButtons[0].getAttribute('data-testid') : '',
        copyHeight: copyButtons[0] ? Number(copyButtons[0].getBoundingClientRect().height.toFixed(1)) : 0,
        trackingHref: tracking ? tracking.getAttribute('href') : '',
        trackingPrimary: tracking ? tracking.classList.contains('vg-btn-primary') : false,
        homeCount: homeButtons.length,
        homeSecondary: homeButtons[0] ? homeButtons[0].classList.contains('vg-btn-secondary') && !homeButtons[0].classList.contains('vg-btn-primary') : false,
        receiptBackground: receipt ? getComputedStyle(receipt).backgroundColor : '',
        receiptBorder: receipt ? getComputedStyle(receipt).borderTopColor : '',
        receiptText: receipt ? (receipt.innerText || '').replace(/\\s+/g, ' ').trim() : '',
        text: (card.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 700)
      };
    })()`);
    assert(
      `${viewport.id} · EARS-03.5 resguardo con ticket/PIN tabulares y botón único «Copiar PIN» (Q5, QA-17)`,
      confirmation.found
        && confirmation.ticketText.includes('INC-2026-01')
        && confirmation.ticketTabular === 'tabular-nums'
        && confirmation.pinText === '4821'
        && confirmation.pinTabular === 'tabular-nums'
        && confirmation.copyCount === 1
        && confirmation.copyText.includes('Copiar PIN')
        && confirmation.copyTestid === 'copy-pickup-pin-btn'
        && confirmation.copyHeight >= 44
        && /2,50\s?€/.test(confirmation.receiptText),
      formatDetails(confirmation)
    );
    assert(
      `${viewport.id} · Opción 1 CTA primario «Seguir mi devolución» (?track=) y salida goHome() secundaria`,
      confirmation.trackingHref.includes('?track=token-pin')
        && confirmation.trackingPrimary
        && confirmation.homeCount === 1
        && confirmation.homeSecondary
        && confirmation.text.includes('Ir a la portada de VendGuard')
        && confirmation.text.includes('¡Aviso Registrado con Éxito!')
        && !confirmation.text.includes('Cerrar ventana'),
      formatDetails(confirmation)
    );

    const confirmationHierarchy = await measureHeadingHierarchy(surface);
    assert(
      `${viewport.id} · H-50-QA-04 confirmación con resguardo: <h1> → <h2> sin saltos`,
      confirmationHierarchy.h1Count >= 1
        && confirmationHierarchy.skipped.length === 0
        && confirmationHierarchy.entries.some((entry) => entry.level === 1 && entry.text.includes('¡Aviso Registrado con Éxito!'))
        && confirmationHierarchy.entries.some((entry) => entry.level === 2 && entry.text.includes('Resguardo de tu solicitud de devolución')),
      formatDetails(confirmationHierarchy)
    );

    await assertPinCopyFeedback(surface, viewport, '[data-testid="copy-pickup-pin-btn"]', '[data-testid="pin-copy-feedback"]', 'Confirmación QR');

    const confirmTargets = await measureTargets(surface, [
      '[data-testid="confirmation-card"] .vg-btn',
      '[data-testid="confirmation-card"] a.vg-btn'
    ]);
    assertTargets(`${viewport.id} · RNF-03 confirmación: controles táctiles ≥ 44 px`, confirmTargets, 44, 44);

    const reportRequest = await surface.evaluate(`(() => {
      const request = window.__requests.find((entry) => entry.path === '/api/qr/report' && entry.method === 'POST');
      return request || null;
    })()`);
    assert(
      `${viewport.id} · payload del reporte con devolución reutiliza nombre y teléfono visibles (Q1/QA-14)`,
      reportRequest !== null
        && reportRequest.body?.reporter_name === 'Laura Ciudadana'
        && reportRequest.body?.reporter_phone === '600111222'
        && reportRequest.body?.refund_requested === true
        && reportRequest.body?.contact_name === 'Laura Ciudadana'
        && reportRequest.body?.contact_phone === '600111222',
      formatDetails(reportRequest)
    );

    await assertSurfaceClean(surface, viewport, 'QR confirmación con resguardo');
    await assertNoJsErrors(surface, viewport, 'QR CAN_REPORT + confirmación');
  } finally {
    await surface.close();
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 6. QrReportView · estados bloqueantes y auxiliares
// ─────────────────────────────────────────────────────────────────────────

async function runQuarantineViewport(viewport) {
  const surface = await openSurface(viewport, '/harness.html?qr=VEND-QUARANTINE&site=SEDE-BCN-01');
  try {
    const ready = await waitForCondition(surface, `document.querySelector('[data-testid="quarantine-card"]') !== null`, 6000);
    if (!ready) {
      assert(`${viewport.id} · cuarentena sanitaria montada`, false);
      await assertNoJsErrors(surface, viewport, 'cuarentena no montada');
      return;
    }
    const tokens = await measureTokens(surface);
    await assertShell(surface, viewport, 'Asistencia QR', tokens);

    const card = await measureElement(surface, '[data-testid="quarantine-card"]');
    const title = await measureElement(surface, '.qr-quarantine-title');
    const badge = await measureElement(surface, '.qr-quarantine-badge');
    const thermal = await measureElement(surface, '[data-testid="quarantine-thermal-risk-badge"]');
    const exit = await measureElement(surface, '[data-testid="quarantine-card"] button.vg-btn');
    const svgCount = await countSelector(surface, '[data-testid="quarantine-card"] svg');
    const noWrap = await surface.evaluate(`(() => {
      const ticket = document.querySelector('[data-testid="quarantine-ticket-code"]');
      const title = document.querySelector('.qr-quarantine-title');
      const lines = (el) => el ? el.getClientRects().length : 0;
      const model = document.querySelector('[data-testid="quarantine-machine-model"]');
      return {
        ticketLines: lines(ticket),
        modelLines: lines(model),
        modelText: model ? (model.innerText || '').trim() : '',
        title: title ? (title.textContent || '') : ''
      };
    })()`);

    assert(
      `${viewport.id} · Art. II cuarentena: carmesí de tokens en tarjeta, borde y título (contraste)`,
      card.found
        && card.backgroundColor === tokens['--color-error-bg']
        && card.borderTopColor === tokens['--color-error-border']
        && title.found
        && title.color === tokens['--color-error-text']
        && badge.found
        && badge.backgroundColor === tokens['--color-error-text']
        && badge.borderRadius === '6px',
      formatDetails({ card, title, badge })
    );
    assert(
      `${viewport.id} · Art. II cuarentena: ALERTA SANITARIA, riesgo térmico, prohibición e iconos visibles`,
      card.found
        && card.text.includes('ALERTA SANITARIA · ARTÍCULO II')
        && thermal.found
        && thermal.text.includes('Riesgo térmico: máquina en cuarentena preventiva')
        && card.text.includes('Dispensación de productos y cobros bloqueados')
        && card.text.includes('No es necesario remitir un nuevo aviso')
        && card.text.includes('#INC-2026-0091')
        && svgCount >= 4,
      formatDetails({ thermal, svgCount, text: card.text })
    );
    assert(
      `${viewport.id} · H-49-UI-11 cuarentena: ticket y ficha en una línea y «HIGIÉNICO‑SANITARIO» sin partir`,
      noWrap.ticketLines === 1
        && noWrap.modelLines === 1
        && noWrap.modelText.includes('Sanden Vendo G-Drink')
        && noWrap.title.includes('HIGIÉNICO\u2011SANITARIO')
        && !noWrap.title.includes('HIGIÉNICO-'),
      formatDetails(noWrap)
    );
    assert(
      `${viewport.id} · K3 salida de cuarentena en vg-btn-secondary ≥ 44 px (no primaria ni carmesí)`,
      exit.found
        && exit.height >= 44
        && exit.text.includes('Ir a la portada de VendGuard')
        && exit.className.includes('vg-btn-secondary')
        && !exit.className.includes('vg-btn-primary')
        && !exit.className.includes('vg-btn-danger'),
      formatDetails(exit)
    );

    await assertSurfaceClean(surface, viewport, 'cuarentena sanitaria');
    await assertNoJsErrors(surface, viewport, 'cuarentena sanitaria');
  } finally {
    await surface.close();
  }
}

async function runAuxStatesViewport(viewport) {
  // Pausa estacional
  {
    const surface = await openSurface(viewport, '/harness.html?qr=VEND-PAUSE&site=SEDE-BCN-01');
    try {
      await waitFor(surface, `document.querySelector('[data-testid="seasonal-pause-card"]') !== null`, `${viewport.id} · pausa estacional montada`, 6000);
      const tokens = await measureTokens(surface);
      const card = await measureElement(surface, '[data-testid="seasonal-pause-card"]');
      const exit = await measureElement(surface, '[data-testid="seasonal-pause-card"] button.vg-btn');
      const svgCount = await countSelector(surface, '[data-testid="seasonal-pause-card"] svg');
      const pauseModel = await surface.evaluate(`(() => {
        const code = document.querySelector('[data-testid="pause-machine-code"]');
        const modelEl = document.querySelector('[data-testid="pause-machine-model"]');
        if (!code || !modelEl) return { found: false };
        return {
          found: true,
          codeLines: code.getClientRects().length,
          lines: modelEl.getClientRects().length,
          text: (modelEl.innerText || '').trim(),
          boxHeight: Number(modelEl.getBoundingClientRect().height.toFixed(1))
        };
      })()`);
      assert(
        `${viewport.id} · H-49-UI-11 pausa: código y «Sanden Vendo G-Drink» completos, cada uno en una línea`,
        pauseModel.found && pauseModel.codeLines === 1 && pauseModel.lines === 1 && pauseModel.text.includes('Sanden Vendo G-Drink'),
        formatDetails(pauseModel)
      );
      assert(
        `${viewport.id} · RF-03.3 pausa estacional en Azul Niebla de tokens y copy preservado`,
        card.found
          && card.backgroundColor === tokens['--color-info-bg']
          && card.borderTopColor === tokens['--color-info-border']
          && card.text.includes('PAUSA ESTACIONAL VACACIONAL')
          && card.text.includes('No es necesario registrar avisos de avería')
          && svgCount >= 2,
        formatDetails({ card, svgCount })
      );
      assert(
        `${viewport.id} · pausa estacional: salida vg-btn-secondary ≥ 44 px`,
        exit.found && exit.height >= 44 && exit.className.includes('vg-btn-secondary') && exit.text.includes('Ir a la portada de VendGuard'),
        formatDetails(exit)
      );
      await assertSurfaceClean(surface, viewport, 'pausa estacional');
      await assertNoJsErrors(surface, viewport, 'pausa estacional');
    } finally {
      await surface.close();
    }
  }

  // Máquina inactiva
  {
    const surface = await openSurface(viewport, '/harness.html?qr=VEND-INACTIVE&site=SEDE-BCN-01');
    try {
      await waitFor(surface, `document.querySelector('[data-testid="inactive-machine-card"]') !== null`, `${viewport.id} · máquina inactiva montada`, 6000);
      const tokens = await measureTokens(surface);
      const card = await measureElement(surface, '[data-testid="inactive-machine-card"]');
      const tel = await measureElement(surface, '[data-testid="inactive-machine-card"] a[href^="tel:"]');
      const home = await measureElement(surface, '[data-testid="btn-inactive-home"]');
      const legacyCount = await countSelector(surface, '[data-testid="inactive-machine-card"] .fw-bold, [data-testid="inactive-machine-card"] .d-flex, [data-testid="inactive-machine-card"] .bg-light, [data-testid="inactive-machine-card"] .alert, [data-testid="inactive-machine-card"] .badge');
      const badge = await measureElement(surface, '[data-testid="inactive-machine-card"] .vg-badge--warning');
      const chipParts = await surface.evaluate(`(() => {
        const code = document.querySelector('[data-testid="inactive-machine-code"]');
        const model = document.querySelector('[data-testid="inactive-machine-model"]');
        if (!code || !model) return { found: false };
        return {
          found: true,
          codeLines: code.getClientRects().length,
          lines: model.getClientRects().length,
          modelText: (model.innerText || '').trim()
        };
      })()`);
      assert(
        `${viewport.id} · RF-03.3 máquina inactiva con .vg-badge--warning, sin Bootstrap muerta y tel: primario`,
        card.found
          && card.text.includes('Máquina fuera de servicio')
          && card.text.includes('Inactiva')
          && card.text.includes('El formulario de averías está deshabilitado para esta máquina.')
          && badge.found
          && badge.text === 'Inactiva'
          && badge.backgroundColor === tokens['--color-warning-bg']
          && legacyCount === 0
          && tel.found
          && tel.className.includes('vg-btn-primary')
          && tel.text.includes('Llamar a asistencia (600111222)')
          && tel.height >= 44
          && chipParts.found
          && chipParts.codeLines === 1
          && chipParts.lines === 1
          && chipParts.modelText.includes('Fas Fast 1050'),
        formatDetails({ card, badge, tel, legacyCount, chipParts })
      );
      assert(
        `${viewport.id} · máquina inactiva: salida goHome() vg-btn-secondary ≥ 44 px`,
        home.found
          && home.height >= 44
          && home.className.includes('vg-btn-secondary')
          && !home.className.includes('vg-btn-primary')
          && home.text.includes('Ir a la portada de VendGuard'),
        formatDetails(home)
      );
      await assertSurfaceClean(surface, viewport, 'máquina inactiva');
      await assertNoJsErrors(surface, viewport, 'máquina inactiva');
    } finally {
      await surface.close();
    }
  }

  // Avería activa
  {
    const surface = await openSurface(viewport, '/harness.html?qr=VEND-ACTIVE&site=SEDE-BCN-01');
    try {
      await waitFor(surface, `document.querySelector('[data-testid="active-incident-panel"]') !== null`, `${viewport.id} · avería activa montada`, 6000);
      const tokens = await measureTokens(surface);
      const panel = await measureElement(surface, '[data-testid="active-incident-panel"]');
      const activeChip = await surface.evaluate(`(() => {
        const chip = document.querySelector('[data-testid="machine-locked-chip"]');
        const items = [...document.querySelectorAll('[data-testid="active-incident-panel"] .qr-detail-item')];
        const gaps = items.map((item) => {
          const k = item.querySelector('.qr-detail-k');
          const v = item.querySelector('.qr-detail-v');
          if (!k || !v) return null;
          return Number((v.getBoundingClientRect().left - k.getBoundingClientRect().right).toFixed(1));
        });
        return {
          chipText: chip ? (chip.innerText || '').replace(/\\s+/g, ' ').trim() : '',
          gaps
        };
      })()`);
      assert(
        `${viewport.id} · H-49-UI-02/13 avería activa: ficha con «Aviso abierto» y filas de detalle separadas ≥ 8 px`,
        activeChip.chipText.includes('Aviso abierto')
          && !activeChip.chipText.includes('Bloqueada en selección')
          && activeChip.gaps.length >= 2
          && activeChip.gaps.every((gap) => gap !== null && gap >= 8),
        formatDetails(activeChip)
      );
      const addButton = await measureElement(surface, '[data-testid="btn-add-comment"]');
      assert(
        `${viewport.id} · Q4 avería activa con «Aportar observación adicional» y sin datos técnicos privados`,
        panel.found
          && panel.text.includes('Esta máquina ya tiene un aviso abierto')
          && panel.text.includes('#INC-2026-0042')
          && panel.text.includes('Técnico interviniendo en la máquina')
          && !/assigned_technician|technician_phone|Jordi/i.test(panel.text)
          && addButton.found
          && addButton.height >= 44
          && addButton.text.includes('Aportar observación adicional'),
        formatDetails({ panel, addButton })
      );
      await assertSurfaceClean(surface, viewport, 'avería activa');

      const opened = await clickSelector(surface, '[data-testid="btn-add-comment"]');
      const formVisible = await waitForCondition(
        surface,
        `document.querySelector('[data-testid="additional-comment-form"]') !== null
          && document.querySelector('[data-testid="comment-reporter-email-input"]') !== null`,
        4000
      );
      assert(`${viewport.id} · Q4 el formulario de observación adicional se despliega inline`, opened && formVisible);
      if (formVisible) {
        const formInputs = await measureVisibleInputs(surface);
        assertInputs(
          `${viewport.id} · RNF-03 observación adicional: inputs ≥ 44 px${viewport.width < 768 ? ' y ≥ 16 px de fuente' : ''}`,
          formInputs,
          viewport.width < 768
        );
        const formTargets = await measureTargets(surface, [
          '[data-testid="additional-comment-form"] .vg-btn'
        ]);
        assertTargets(`${viewport.id} · RNF-03 observación adicional: botones táctiles ≥ 44 px`, formTargets, 44, 44);
        await assertSurfaceClean(surface, viewport, 'avería activa con formulario');
        const activeHierarchy = await measureHeadingHierarchy(surface);
        assert(
          `${viewport.id} · H-50-QA-04 avería activa con formulario: <h1> → <h2> sin saltos`,
          activeHierarchy.h1Count >= 1
            && activeHierarchy.skipped.length === 0
            && activeHierarchy.entries.some((entry) => entry.level === 1 && entry.text.includes('Esta máquina ya tiene un aviso abierto'))
            && activeHierarchy.entries.some((entry) => entry.level === 2 && entry.text.includes('Añadir detalles sobre la avería')),
          formatDetails(activeHierarchy)
        );
      }
      await assertNoJsErrors(surface, viewport, 'avería activa');
    } finally {
      await surface.close();
    }
  }

  // Garantía 48 h
  {
    const surface = await openSurface(viewport, '/harness.html?qr=VEND-WARRANTY&site=SEDE-BCN-01');
    try {
      await waitFor(surface, `document.querySelector('[data-testid="warranty-panel"]') !== null`, `${viewport.id} · garantía 48 h montada`, 6000);
      const panel = await measureElement(surface, '[data-testid="warranty-panel"]');
      const action = await measureElement(surface, '[data-testid="warranty-panel"] button.vg-btn-warning');
      const warrantyChip = await surface.evaluate(`(() => {
        const chip = document.querySelector('[data-testid="machine-locked-chip"]');
        return chip ? (chip.innerText || '').replace(/\\s+/g, ' ').trim() : '';
      })()`);
      assert(
        `${viewport.id} · H-49-UI-13 garantía: la ficha indica «En garantía» y no «Bloqueada en selección»`,
        warrantyChip.includes('En garantía') && !warrantyChip.includes('Bloqueada en selección'),
        formatDetails({ warrantyChip })
      );
      assert(
        `${viewport.id} · A2 garantía 48 h conserva vg-btn-warning como paso cauteloso`,
        panel.found
          && panel.text.includes('Garantía de Reparación')
          && action.found
          && action.height >= 44
          && action.className.includes('vg-btn-warning')
          && action.text.includes('Solicitar reapertura'),
        formatDetails({ panel, action })
      );
      await assertSurfaceClean(surface, viewport, 'garantía 48 h');
      const warrantyHierarchy = await measureHeadingHierarchy(surface);
      assert(
        `${viewport.id} · H-50-QA-04 garantía 48 h: <h1> y jerarquía sin saltos`,
        warrantyHierarchy.h1Count >= 1
          && warrantyHierarchy.skipped.length === 0
          && warrantyHierarchy.entries.some((entry) => entry.level === 1 && entry.text.includes('Máquina reparada recientemente')),
        formatDetails(warrantyHierarchy)
      );
      await assertNoJsErrors(surface, viewport, 'garantía 48 h');
    } finally {
      await surface.close();
    }
  }

  // Error transitorio de conexión (Q2)
  {
    const surface = await openSurface(viewport, '/harness.html?qr=VEND-ERROR&site=SEDE-BCN-01');
    try {
      await waitFor(surface, `document.querySelector('[data-testid="load-error-card"]') !== null`, `${viewport.id} · LOAD_ERROR montado`, 6000);
      const tokens = await measureTokens(surface);
      const card = await measureElement(surface, '[data-testid="load-error-card"]');
      const retry = await measureElement(surface, '[data-testid="load-error-card"] button.vg-btn-primary');
      const home = await measureElement(surface, '[data-testid="load-error-card"] button.vg-btn-secondary');
      const desc = await measureElement(surface, '[data-testid="load-error-card"] .qr-error-desc');
      assert(
        `${viewport.id} · Q2 LOAD_ERROR muestra «No pudimos conectar con el servicio» con «Reintentar» primario y salida secundaria`,
        card.found
          && card.text.split('No pudimos conectar con el servicio').length === 2
          && desc.found
          && desc.text === 'Revisa tu conexión e inténtalo de nuevo.'
          && retry.top - desc.bottom >= 12
          && retry.found
          && retry.height >= 44
          && retry.text.includes('Reintentar')
          && retry.className.includes('vg-btn-primary')
          && home.found
          && home.height >= 44
          && home.className.includes('vg-btn-secondary')
          && home.text.includes('Ir a la portada de VendGuard')
          && card.borderTopColor === tokens['--color-hairline'],
        formatDetails({ card, retry, home })
      );
      await assertSurfaceClean(surface, viewport, 'LOAD_ERROR');
      await assertNoJsErrors(surface, viewport, 'LOAD_ERROR');
    } finally {
      await surface.close();
    }
  }

  // Máquina no encontrada (404)
  {
    const surface = await openSurface(viewport, '/harness.html?qr=VEND-NOTFOUND&site=SEDE-BCN-01');
    try {
      await waitFor(surface, `document.querySelector('[data-testid="not-found-card"]') !== null`, `${viewport.id} · NOT_FOUND montado`, 6000);
      const card = await measureElement(surface, '[data-testid="not-found-card"]');
      const home = await measureElement(surface, '[data-testid="not-found-card"] button.vg-btn-secondary');
      const tel = await measureElement(surface, '[data-testid="not-found-card"] a[href^="tel:"]');
      const detail = await measureElement(surface, '[data-testid="not-found-message"]');
      const telHref = await surface.evaluate(`(() => document.querySelector('[data-testid="not-found-card"] a[href^="tel:"]')?.getAttribute('href') || '')()`);
      assert(
        `${viewport.id} · RF-03.4 NOT_FOUND: título sin repetir, tel: de la sede (H-49-UI-01), mensaje de cortesía y salida secundaria ≥ 44 px`,
        card.found
          && card.text.includes('Máquina no identificada')
          && !card.text.includes('Máquina No Identificada')
          && detail.found
          && detail.text.startsWith('Temporalmente fuera de servicio.')
          && !detail.text.includes('Máquina no identificada')
          && tel.found
          && tel.height >= 44
          && tel.className.includes('vg-btn-primary')
          && tel.text.includes('600111222')
          && telHref === 'tel:600111222'
          && home.found
          && home.height >= 44
          && home.className.includes('vg-btn-secondary')
          && home.text.includes('Ir a la portada de VendGuard'),
        formatDetails({ card, detail, tel, telHref, home })
      );
      await assertSurfaceClean(surface, viewport, 'NOT_FOUND');
      await assertNoJsErrors(surface, viewport, 'NOT_FOUND');
    } finally {
      await surface.close();
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────
// 7. PublicRefundTrackingView · «Acción Primero», Q3, A1 y privacidad
// ─────────────────────────────────────────────────────────────────────────

async function runTrackingPinViewport(viewport) {
  console.log(`\n── ${viewport.id} · Tracking · PIN + Acción Primero ──`);
  const surface = await openSurface(viewport, '/harness.html?track=token-pin&delay=1100');
  try {
    await runLoadingAndMotion(surface, viewport, 'Tracking carga inicial');
    const loaded = await waitForCondition(
      surface,
      `document.querySelector('[data-testid="pickup-pin-card"]') !== null
        && document.querySelector('[data-testid="tracking-summary-card"]') !== null
        && document.querySelector('[data-testid="tracking-loading"]') === null`,
      6000
    );
    assert(`${viewport.id} · Tracking PIN: el skeleton cede a la tarjeta de acción y al resumen`, loaded);
    if (!loaded) {
      await assertNoJsErrors(surface, viewport, 'Tracking PIN incompleto');
      return;
    }

    const tokens = await measureTokens(surface);
    await assertShell(surface, viewport, 'Seguimiento', tokens);

    const order = await surface.evaluate(`(() => {
      const pickup = document.querySelector('[data-testid="pickup-pin-card"]');
      const summary = document.querySelector('[data-testid="tracking-summary-card"]');
      const timeline = document.querySelector('.tracking-timeline');
      const rect = (el) => el ? el.getBoundingClientRect() : null;
      const p = rect(pickup);
      const s = rect(summary);
      const t = rect(timeline);
      return {
        pickupTop: p ? Number(p.top.toFixed(1)) : null,
        summaryTop: s ? Number(s.top.toFixed(1)) : null,
        timelineTop: t ? Number(t.top.toFixed(1)) : null
      };
    })()`);
    assert(
      `${viewport.id} · D4 «Acción Primero»: pickup-pin-card aparece antes del resumen y de la línea temporal`,
      order.pickupTop !== null
        && order.summaryTop !== null
        && order.timelineTop !== null
        && order.pickupTop < order.summaryTop
        && order.pickupTop < order.timelineTop
        && order.summaryTop < order.timelineTop,
      formatDetails(order)
    );

    const pin = await surface.evaluate(`(() => {
      const card = document.querySelector('[data-testid="pickup-pin-card"]');
      const pinEl = document.querySelector('[data-testid="tracking-pickup-pin"]');
      const copy = document.querySelector('[data-testid="copy-pickup-pin"]');
      const badge = document.querySelector('[data-testid="tracking-status-badge"]');
      const summary = document.querySelector('[data-testid="tracking-summary-card"]');
      const amount = summary ? summary.querySelector('strong') : null;
      return {
        cardFound: card !== null,
        cardBackground: card ? getComputedStyle(card).backgroundColor : '',
        cardBorder: card ? getComputedStyle(card).borderTopColor : '',
        pinText: pinEl ? (pinEl.innerText || '').trim() : '',
        pinTabular: pinEl ? getComputedStyle(pinEl).fontVariantNumeric : '',
        copyFound: copy !== null,
        copyText: copy ? (copy.innerText || '').replace(/\\s+/g, ' ').trim() : '',
        copyHeight: copy ? Number(copy.getBoundingClientRect().height.toFixed(1)) : 0,
        badgeText: badge ? (badge.innerText || '').trim() : '',
        badgeBackground: badge ? getComputedStyle(badge).backgroundColor : '',
        badgeBorder: badge ? getComputedStyle(badge).borderTopColor : '',
        badgeColor: badge ? getComputedStyle(badge).color : '',
        amountText: amount ? (amount.innerText || '').replace(/\\s+/g, ' ').trim() : '',
        amountTabular: amount ? getComputedStyle(amount).fontVariantNumeric : '',
        summaryText: summary ? (summary.innerText || '').replace(/\\s+/g, ' ').trim() : ''
      };
    })()`);
    assert(
      `${viewport.id} · Q5 tarjeta Salvia con PIN 4821 tabular, «Copiar PIN» ≥ 44 px e importe tabular`,
      pin.cardFound
        && pin.cardBackground === tokens['--color-success-bg']
        && pin.cardBorder === tokens['--color-success-border']
        && pin.pinText === '4821'
        && pin.pinTabular === 'tabular-nums'
        && pin.copyFound
        && pin.copyText.includes('Copiar PIN')
        && pin.copyHeight >= 44
        && pin.amountText.includes('2,50')
        && pin.amountTabular === 'tabular-nums'
        && pin.badgeText === 'Completado'
        && pin.badgeBackground === tokens['--color-success-bg']
        && pin.badgeBorder === tokens['--color-success-border']
        && pin.badgeColor === tokens['--color-success-text']
        && pin.summaryText.includes('VEND-0101')
        && pin.summaryText.includes('Hospital del Mar - Edificio Central'),
      formatDetails(pin)
    );

    const timeline = await surface.evaluate(`(() => {
      const steps = [...document.querySelectorAll('.tracking-timeline .vg-public-timeline__step')];
      const pendingNode = steps[3] ? steps[3].querySelector('.vg-public-timeline__node') : null;
      const text = document.body.innerText || '';
      return {
        count: steps.length,
        states: steps.map((step) => step.getAttribute('data-state')),
        labels: steps.map((step) => (step.innerText || '').replace(/\\s+/g, ' ').trim()),
        pendingBorderColor: pendingNode ? getComputedStyle(pendingNode).borderTopColor : '',
        pendingBorderStyle: pendingNode ? getComputedStyle(pendingNode).borderTopStyle : '',
        hasCheckGlyph: text.includes('\\u2713'),
        hasIban: /\\bES\\d{2}[\\s0-9]{20,}\\b/.test(text),
        privacyNote: text.includes('Tu enlace es personal. No compartas este localizador con otras personas.')
      };
    })()`);
    assert(
      `${viewport.id} · A1/QA-16/A1 línea temporal de 4 pasos sin ✓ literal, paso pendiente con borde --color-ink-muted sólido y nota de privacidad`,
      timeline.count === 4
        && timeline.states.join('|') === 'complete|complete|current|pending'
        && timeline.pendingBorderColor === tokens['--color-ink-muted']
        && timeline.pendingBorderStyle === 'solid'
        && timeline.hasCheckGlyph === false
        && timeline.hasIban === false
        && timeline.privacyNote,
      formatDetails(timeline)
    );

    await assertPinCopyFeedback(surface, viewport, '[data-testid="copy-pickup-pin"]', '[data-testid="pickup-pin-card"] [role="status"]', 'Tracking PIN');

    const summaryLayout = await surface.evaluate(`(() => {
      const card = document.querySelector('[data-testid="tracking-summary-card"]');
      const badge = document.querySelector('[data-testid="tracking-status-badge"]');
      const amount = card ? card.querySelector('strong') : null;
      if (!card || !badge || !amount) return { found: false };
      const cardRect = card.getBoundingClientRect();
      const badgeRect = badge.getBoundingClientRect();
      const amountRect = amount.getBoundingClientRect();
      const productSpans = [...card.querySelectorAll('span')].filter((el) => (el.innerText || '').includes('Producto:'));
      const product = productSpans.find((el) => el.querySelector('svg')) || null;
      return {
        found: true,
        cardWidth: Number(cardRect.width.toFixed(1)),
        badgeWidth: Number(badgeRect.width.toFixed(1)),
        amountBelow: amountRect.top >= badgeRect.bottom,
        productIcon: product ? product.querySelectorAll('svg').length : 0
      };
    })()`);
    assert(
      `${viewport.id} · H-49-UI-12 resumen apilado (chip compacto, importe bajo el título) y «Producto:» con VgIcon`,
      summaryLayout.found
        && summaryLayout.badgeWidth < summaryLayout.cardWidth - 60
        && summaryLayout.amountBelow
        && summaryLayout.productIcon >= 1,
      formatDetails(summaryLayout)
    );
    await assertTabular(surface, viewport, [
      '[data-testid="tracking-pickup-pin"]',
      '[data-testid="tracking-summary-card"] > div:first-child > strong'
    ], 'RNF-01 PIN e importe');

    const trackingTargets = await measureTargets(surface, [
      '[data-testid="public-refund-tracking-view"] .vg-btn',
      '[data-testid="public-refund-tracking-view"] a.vg-btn'
    ]);
    assertTargets(`${viewport.id} · RNF-03 Tracking: controles táctiles ≥ 44 px`, trackingTargets, 44, 44);

    await assertSurfaceClean(surface, viewport, 'Tracking PIN');
    await assertNoJsErrors(surface, viewport, 'Tracking PIN');
  } finally {
    await surface.close();
  }
}

async function runTrackingRectifyViewport(viewport) {
  const surface = await openSurface(viewport, '/harness.html?track=token-rectify');
  try {
    const loaded = await waitForCondition(
      surface,
      `document.querySelector('[data-testid="rectification-card"]') !== null
        && document.querySelector('[data-testid="tracking-summary-card"]') !== null`,
      6000
    );
    assert(`${viewport.id} · Tracking rectificación: tarjeta de acción y resumen montados`, loaded);
    if (!loaded) {
      await assertNoJsErrors(surface, viewport, 'Tracking rectificación incompleto');
      return;
    }

    const tokens = await measureTokens(surface);
    const order = await surface.evaluate(`(() => {
      const rectification = document.querySelector('[data-testid="rectification-card"]').getBoundingClientRect();
      const summary = document.querySelector('[data-testid="tracking-summary-card"]').getBoundingClientRect();
      return {
        rectificationTop: Number(rectification.top.toFixed(1)),
        summaryTop: Number(summary.top.toFixed(1))
      };
    })()`);
    assert(
      `${viewport.id} · D4 «Acción Primero»: rectificación antes que el resumen`,
      order.rectificationTop < order.summaryTop,
      formatDetails(order)
    );

    const rectify = await surface.evaluate(`(() => {
      const card = document.querySelector('[data-testid="rectification-card"]');
      const input = document.querySelector('#tracking-bizum-phone');
      const submit = card ? card.querySelector('button[type="submit"]') : null;
      const badge = document.querySelector('[data-testid="tracking-status-badge"]');
      const label = document.querySelector('label[for="tracking-bizum-phone"]');
      return {
        cardBackground: card ? getComputedStyle(card).backgroundColor : '',
        cardBorder: card ? getComputedStyle(card).borderTopColor : '',
        labelledBy: card ? card.getAttribute('aria-labelledby') : '',
        title: document.querySelector('#rectification-title') ? (document.querySelector('#rectification-title').innerText || '').trim() : '',
        inputClass: input ? input.className : '',
        inputBorder: input ? getComputedStyle(input).borderTopColor : '',
        inputDescribedBy: input ? input.getAttribute('aria-describedby') : '',
        inputAriaInvalid: input ? input.getAttribute('aria-invalid') : null,
        labelText: label ? (label.innerText || '').trim() : '',
        submitText: submit ? (submit.innerText || '').trim() : '',
        submitDisabled: submit ? submit.disabled : null,
        submitHeight: submit ? Number(submit.getBoundingClientRect().height.toFixed(1)) : 0,
        submitPrimary: submit ? submit.classList.contains('vg-btn-primary') : false,
        badgeBackground: badge ? getComputedStyle(badge).backgroundColor : '',
        badgeText: badge ? (badge.innerText || '').trim() : ''
      };
    })()`);
    assert(
      `${viewport.id} · RF-04.2 rectificación Arena con borde --color-ink-muted, aria-describedby y campos .vg-input`,
      rectify.cardBackground === tokens['--color-warning-bg']
        && rectify.cardBorder === tokens['--color-warning-text']
        && rectify.labelledBy === 'rectification-title'
        && rectify.title.includes('Corrige tus datos de pago')
        && rectify.inputClass.includes('vg-input')
        && rectify.inputBorder === tokens['--color-ink-muted']
        && rectify.inputDescribedBy.includes('tracking-bizum-help')
        && rectify.inputDescribedBy.includes('tracking-bizum-error')
        && rectify.inputAriaInvalid === 'false'
        && rectify.labelText.includes('Nuevo móvil de Bizum')
        && rectify.submitText === 'Actualizar datos'
        && rectify.submitDisabled === true
        && rectify.submitHeight >= 44
        && rectify.submitPrimary
        && rectify.badgeText === 'Requiere tu acción'
        && rectify.badgeBackground === tokens['--color-warning-bg'],
      formatDetails(rectify)
    );

    const rectifyInputs = await measureVisibleInputs(surface);
    assertInputs(
      `${viewport.id} · RNF-03 rectificación: inputs ≥ 44 px${viewport.width < 768 ? ' y ≥ 16 px de fuente' : ''}`,
      rectifyInputs,
      viewport.width < 768
    );
    const rectifyTargets = await measureTargets(surface, [
      '[data-testid="rectification-card"] .vg-btn'
    ]);
    assertTargets(`${viewport.id} · RNF-03 rectificación: controles táctiles ≥ 44 px`, rectifyTargets, 44, 44);
    await assertSurfaceClean(surface, viewport, 'Tracking rectificación');
    await assertNoJsErrors(surface, viewport, 'Tracking rectificación');

    // Recarga no destructiva (Q3, QA-17)
    await surface.evaluate('window.__harnessFlags.failTrackReload = true; true');
    await setInput(surface, '#tracking-bizum-phone', '600111222');
    await sleep(80);
    const enabled = await surface.evaluate(`(() => {
      const submit = document.querySelector('[data-testid="rectification-card"] button[type="submit"]');
      return submit ? submit.disabled === false : false;
    })()`);
    assert(`${viewport.id} · Q3 rectificación válida habilita «Actualizar datos»`, enabled === true);

    await surface.evaluate(`document.querySelector('[data-testid="rectification-card"] form').requestSubmit()`);
    const reloadFailed = await waitForCondition(
      surface,
      `document.querySelector('[data-testid="tracking-reload-error"]') !== null
        && document.querySelector('[data-testid="rectification-card"]') === null
        && document.querySelector('[data-testid="tracking-summary-card"]') !== null`,
      6000
    );
    const reloadState = await surface.evaluate(`(() => {
      const retry = document.querySelector('[data-testid="retry-update-button"]');
      const error = document.querySelector('[data-testid="tracking-reload-error"]');
      const patch = window.__requests.find((entry) => entry.path === '/api/public/refunds/track' && entry.method === 'PATCH');
      return {
        retryText: retry ? (retry.innerText || '').trim() : '',
        retryHeight: retry ? Number(retry.getBoundingClientRect().height.toFixed(1)) : 0,
        errorText: error ? (error.innerText || '').replace(/\\s+/g, ' ').trim() : '',
        successVisible: (document.body.innerText || '').includes('Hemos actualizado tus datos'),
        patchBody: patch ? patch.body : null
      };
    })()`);
    assert(
      `${viewport.id} · Q3 recarga fallida no destructiva: conserva resumen y éxito, oculta el formulario y ofrece «Reintentar actualización» ≥ 44 px`,
      reloadFailed
        && reloadState.retryText.includes('Reintentar actualización')
        && reloadState.retryHeight >= 44
        && reloadState.errorText.includes('No hemos podido actualizar el seguimiento')
        && reloadState.successVisible
        && reloadState.patchBody?.bizum_phone === '600111222',
      formatDetails(reloadState)
    );
    await assertSurfaceClean(surface, viewport, 'Tracking recarga fallida');
    await assertNoJsErrors(surface, viewport, 'Tracking recarga fallida');

    await surface.evaluate('window.__harnessFlags.failTrackReload = false; true');
    await clickSelector(surface, '[data-testid="retry-update-button"]');
    const recovered = await waitForCondition(
      surface,
      `document.querySelector('[data-testid="tracking-reload-error"]') === null
        && (document.querySelector('[data-testid="tracking-status-badge"]')?.innerText || '').trim() === 'En seguimiento'`,
      6000
    );
    const recoveredBadge = await measureElement(surface, '[data-testid="tracking-status-badge"]');
    assert(
      `${viewport.id} · Q3 «Reintentar actualización» recarga el estado VERIFIED_PENDING_PAYMENT en Azul Niebla`,
      recovered && recoveredBadge.found && recoveredBadge.text === 'En seguimiento' && recoveredBadge.backgroundColor === tokens['--color-info-bg'],
      formatDetails(recoveredBadge)
    );
    await assertSurfaceClean(surface, viewport, 'Tracking tras reintento');
    await assertNoJsErrors(surface, viewport, 'Tracking tras reintento');
  } finally {
    await surface.close();
  }
}

async function runTrackingRejectedViewport(viewport) {
  const surface = await openSurface(viewport, '/harness.html?track=token-rejected');
  try {
    const loaded = await waitForCondition(surface, `document.querySelector('[data-testid="tracking-summary-card"]') !== null`, 6000);
    assert(`${viewport.id} · Tracking REJECTED montado`, loaded);
    if (!loaded) {
      await assertNoJsErrors(surface, viewport, 'Tracking REJECTED incompleto');
      return;
    }
    const tokens = await measureTokens(surface);
    const rejected = await surface.evaluate(`(() => {
      const badge = document.querySelector('[data-testid="tracking-status-badge"]');
      const steps = [...document.querySelectorAll('.tracking-timeline .vg-public-timeline__step')];
      const skippedStep = steps[2] || null;
      const rejectedStep = steps[3] || null;
      const skippedNode = skippedStep ? skippedStep.querySelector('.vg-public-timeline__node') : null;
      const rejectedNode = rejectedStep ? rejectedStep.querySelector('.vg-public-timeline__node') : null;
      const text = document.body.innerText || '';
      return {
        badgeText: badge ? (badge.innerText || '').trim() : '',
        badgeBackground: badge ? getComputedStyle(badge).backgroundColor : '',
        badgeBorder: badge ? getComputedStyle(badge).borderTopColor : '',
        badgeColor: badge ? getComputedStyle(badge).color : '',
        count: steps.length,
        states: steps.map((step) => step.getAttribute('data-state')),
        skippedText: skippedStep ? (skippedStep.innerText || '').replace(/\\s+/g, ' ').trim() : '',
        rejectedText: rejectedStep ? (rejectedStep.innerText || '').replace(/\\s+/g, ' ').trim() : '',
        skippedBorderColor: skippedNode ? getComputedStyle(skippedNode).borderTopColor : '',
        skippedBorderStyle: skippedNode ? getComputedStyle(skippedNode).borderTopStyle : '',
        skippedHasIcon: skippedNode ? skippedNode.querySelector('svg') !== null : true,
        rejectedColor: rejectedNode ? getComputedStyle(rejectedNode).color : '',
        rejectedBackground: rejectedNode ? getComputedStyle(rejectedNode).backgroundColor : '',
        rejectedBorder: rejectedNode ? getComputedStyle(rejectedNode).borderTopColor : '',
        rejectedHasIcon: rejectedNode ? rejectedNode.querySelector('svg') !== null : false,
        hasCheckGlyph: text.includes('\\u2713')
      };
    })()`);
    assert(
      `${viewport.id} · A1 REJECTED: 4 pasos con Tramitación no aplicable (skipped, borde --color-ink-muted discontinuo) y Solicitud desestimada (rejected, x-circle carmesí)`,
      rejected.badgeText === 'Desestimada'
        && rejected.badgeBackground === tokens['--color-error-bg']
        && rejected.badgeBorder === tokens['--color-error-border']
        && rejected.badgeColor === tokens['--color-error-text']
        && rejected.count === 4
        && rejected.states.join('|') === 'complete|complete|skipped|rejected'
        && rejected.skippedText.includes('Tramitación no aplicable')
        && rejected.rejectedText.includes('Solicitud desestimada')
        && rejected.skippedBorderColor === tokens['--color-ink-muted']
        && rejected.skippedBorderStyle === 'dashed'
        && rejected.skippedHasIcon === false
        && rejected.rejectedColor === tokens['--color-error-text']
        && rejected.rejectedBackground === tokens['--color-error-bg']
        && rejected.rejectedBorder === tokens['--color-error-border']
        && rejected.rejectedHasIcon === true
        && rejected.hasCheckGlyph === false,
      formatDetails(rejected)
    );
    await assertSurfaceClean(surface, viewport, 'Tracking REJECTED');
    await assertNoJsErrors(surface, viewport, 'Tracking REJECTED');
  } finally {
    await surface.close();
  }
}

async function runTrackingPendingAndErrorViewport(viewport) {
  // PENDING_INSPECTION: paso actual + pendientes con borde sólido --color-ink-muted
  {
    const surface = await openSurface(viewport, '/harness.html?track=token-pending');
    try {
      await waitFor(surface, `document.querySelector('[data-testid="tracking-summary-card"]') !== null`, `${viewport.id} · Tracking PENDING_INSPECTION montado`, 6000);
      const tokens = await measureTokens(surface);
      const pending = await surface.evaluate(`(() => {
        const badge = document.querySelector('[data-testid="tracking-status-badge"]');
        const steps = [...document.querySelectorAll('.tracking-timeline .vg-public-timeline__step')];
        const pendingNode = steps[2] ? steps[2].querySelector('.vg-public-timeline__node') : null;
        return {
          badgeText: badge ? (badge.innerText || '').trim() : '',
          badgeBackground: badge ? getComputedStyle(badge).backgroundColor : '',
          states: steps.map((step) => step.getAttribute('data-state')),
          pendingBorderColor: pendingNode ? getComputedStyle(pendingNode).borderTopColor : '',
          pendingBorderStyle: pendingNode ? getComputedStyle(pendingNode).borderTopStyle : ''
        };
      })()`);
      assert(
        `${viewport.id} · RF-04.4 estado inicial: badge Azul Niebla, paso en curso y pasos pendientes con borde --color-ink-muted sólido (QA-16)`,
        pending.badgeText === 'En seguimiento'
          && pending.badgeBackground === tokens['--color-info-bg']
          && pending.states.join('|') === 'complete|current|pending|pending'
          && pending.pendingBorderColor === tokens['--color-ink-muted']
          && pending.pendingBorderStyle === 'solid',
        formatDetails(pending)
      );
      await assertSurfaceClean(surface, viewport, 'Tracking PENDING_INSPECTION');
      await assertNoJsErrors(surface, viewport, 'Tracking PENDING_INSPECTION');
    } finally {
      await surface.close();
    }
  }

  // Error definitivo de enlace (404): sin refund, salida única a portada
  {
    const surface = await openSurface(viewport, '/harness.html?track=token-error');
    try {
      await waitFor(surface, `document.querySelector('[data-testid="tracking-error-card"]') !== null`, `${viewport.id} · Tracking error definitivo montado`, 6000);
      const card = await measureElement(surface, '[data-testid="tracking-error-card"]');
      const home = await measureElement(surface, '[data-testid="tracking-error-card"] a.vg-btn-primary');
      const retryCount = await countSelector(surface, '[data-testid="tracking-error-card"] button');
      assert(
        `${viewport.id} · Tracking enlace inválido (404): tarjeta con salida primaria a portada ≥ 44 px y sin reintento (H-49-UI-10)`,
        card.found
          && card.text.includes('No se ha podido cargar el seguimiento')
          && card.text.includes('No hemos encontrado ninguna solicitud con este enlace')
          && home.found
          && home.height >= 44
          && home.className.includes('vg-btn-primary')
          && home.text.includes('Ir a la portada de VendGuard')
          && retryCount === 0,
        formatDetails({ card, home, retryCount })
      );
      await assertSurfaceClean(surface, viewport, 'Tracking error definitivo');
      await assertNoJsErrors(surface, viewport, 'Tracking error definitivo');
    } finally {
      await surface.close();
    }
  }

  // Error transitorio de enlace (503): reintento primario y salida secundaria
  {
    const surface = await openSurface(viewport, '/harness.html?track=token-error-transient');
    try {
      await waitFor(surface, `document.querySelector('[data-testid="tracking-error-card"]') !== null`, `${viewport.id} · Tracking error transitorio montado`, 6000);
      const card = await measureElement(surface, '[data-testid="tracking-error-card"]');
      const retry = await measureElement(surface, '[data-testid="tracking-error-card"] button.vg-btn-primary');
      const home = await measureElement(surface, '[data-testid="tracking-error-card"] a.vg-btn-secondary');
      assert(
        `${viewport.id} · Tracking error transitorio (503): «Volver a intentar» primario y salida secundaria (H-49-UI-10)`,
        card.found
          && retry.found
          && retry.height >= 44
          && retry.text.includes('Volver a intentar')
          && retry.className.includes('vg-btn-primary')
          && home.found
          && home.height >= 44
          && home.className.includes('vg-btn-secondary')
          && home.text.includes('Ir a la portada de VendGuard'),
        formatDetails({ card, retry, home })
      );
      await assertSurfaceClean(surface, viewport, 'Tracking error transitorio');
      await assertNoJsErrors(surface, viewport, 'Tracking error transitorio');
    } finally {
      await surface.close();
    }
  }
}

async function runTrackingLavenderViewport(viewport) {
  const surface = await openSurface(viewport, '/harness.html?track=token-approval');
  try {
    await waitFor(surface, `document.querySelector('[data-testid="tracking-summary-card"]') !== null`, `${viewport.id} · Tracking REQUIRES_COORDINATOR_APPROVAL montado`, 6000);
    const tokens = await measureTokens(surface);
    const badge = await measureElement(surface, '[data-testid="tracking-status-badge"]');
    assert(
      `${viewport.id} · RF-04.3 badge Lavanda semántico para REQUIRES_COORDINATOR_APPROVAL`,
      badge.found
        && badge.text === 'En revisión'
        && badge.backgroundColor === tokens['--color-pastel-lavender-bg']
        && badge.borderTopColor === tokens['--color-pastel-lavender-border']
        && badge.color === tokens['--color-pastel-lavender-text'],
      formatDetails(badge)
    );
    await assertSurfaceClean(surface, viewport, 'Tracking REQUIRES_COORDINATOR_APPROVAL');
    await assertNoJsErrors(surface, viewport, 'Tracking REQUIRES_COORDINATOR_APPROVAL');
  } finally {
    await surface.close();
  }
}

async function runBadgeMatrixViewport(viewport) {
  console.log(`\n── ${viewport.id} · Matriz de 8 badges pastel semánticos ──`);
  const expectations = [
    { token: 'token-pending', status: 'PENDING_INSPECTION', label: 'En seguimiento', bg: '--color-info-bg', border: '--color-info-border', color: '--color-info-text' },
    { token: 'token-pin', status: 'DEPOSITED_AT_RECEPTION', label: 'Completado', bg: '--color-success-bg', border: '--color-success-border', color: '--color-success-text' },
    { token: 'token-pending-payment', status: 'VERIFIED_PENDING_PAYMENT', label: 'En seguimiento', bg: '--color-info-bg', border: '--color-info-border', color: '--color-info-text' },
    { token: 'token-approval', status: 'REQUIRES_COORDINATOR_APPROVAL', label: 'En revisión', bg: '--color-pastel-lavender-bg', border: '--color-pastel-lavender-border', color: '--color-pastel-lavender-text' },
    { token: 'token-rectify', status: 'PENDING_CONTACT', label: 'Requiere tu acción', bg: '--color-warning-bg', border: '--color-warning-border', color: '--color-warning-text' },
    { token: 'token-paid', status: 'PAID_DIGITAL', label: 'Completado', bg: '--color-success-bg', border: '--color-success-border', color: '--color-success-text' },
    { token: 'token-inhand', status: 'REFUNDED_IN_HAND', label: 'Completado', bg: '--color-success-bg', border: '--color-success-border', color: '--color-success-text' },
    { token: 'token-rejected', status: 'REJECTED', label: 'Desestimada', bg: '--color-error-bg', border: '--color-error-border', color: '--color-error-text' }
  ];

  const observed = [];
  for (const expectation of expectations) {
    const surface = await openSurface(viewport, `/harness.html?track=${expectation.token}`);
    try {
      await waitForCondition(surface, `document.querySelector('[data-testid="tracking-status-badge"]') !== null`, 6000);
      const tokens = await measureTokens(surface);
      const badge = await measureElement(surface, '[data-testid="tracking-status-badge"]');
      observed.push({
        status: expectation.status,
        ok: badge.found
          && badge.text === expectation.label
          && badge.backgroundColor === tokens[expectation.bg]
          && badge.borderTopColor === tokens[expectation.border]
          && badge.color === tokens[expectation.color]
      });
    } finally {
      await surface.close();
    }
  }
  const unmet = observed.filter((item) => !item.ok).map((item) => item.status);
  assert(
    `${viewport.id} · RF-04.3/D4 matriz completa de 8 estados RefundStatus con sus 5 familias pastel`,
    observed.length === 8 && unmet.length === 0,
    formatDetails({ observed, unmet })
  );
}

// ─────────────────────────────────────────────────────────────────────────
// 8. Ejecutar la matriz de viewports
// ─────────────────────────────────────────────────────────────────────────

try {
  for (const viewport of VIEWPORTS) {
    await runCanReportViewport(viewport);
    await runQuarantineViewport(viewport);
    await runAuxStatesViewport(viewport);
    await runTrackingPinViewport(viewport);
    await runTrackingRectifyViewport(viewport);
    await runTrackingRejectedViewport(viewport);
    await runTrackingPendingAndErrorViewport(viewport);
    await runTrackingLavenderViewport(viewport);
  }

  await runBadgeMatrixViewport(VIEWPORTS[0]);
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
  console.log(`  [FAIL] ${failures} fallo(s) en la certificación M49 de Vistas Públicas.`);
  process.exit(1);
}

console.log('  [PASS] Certificación M49 de Vistas Públicas «Estudio Cálido» completa (4 viewports).');
process.exit(0);
