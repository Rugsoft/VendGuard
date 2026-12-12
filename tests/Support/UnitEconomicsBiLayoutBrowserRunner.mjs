/**
 * VendGuard - Verificación real de la sub-pestaña M42 (T-UEB-07)
 *
 * Monta `CoordinatorMetricsView` con sus estilos de producción y la API
 * simulada en `fetch`, y mide en un Chromium real la sub-pestaña «💹
 * Rentabilidad y Explotación»:
 *
 *  1. Documento a 360 x 800 sin desbordamiento horizontal, con la barra global
 *     de SAT oculta y un único botón CSV.
 *  2. Filtros propios contenidos y cascada zona/sede que limpia `location_id`.
 *  3. Tres avisos territoriales, diez tarjetas KPI y cuatro fugas informativas.
 *  4. Dos `<canvas>` Chart.js reales: P&L con eje negativo y Top 10 horizontal
 *     solo con máquinas auditadas.
 *  5. Estado vacío del Top 10 al filtrar un periodo sin arqueos (`QA-4`).
 *  6. Cuatro tablas (Máquina, Modelo, Sede, Zona) con insignias sanitarias,
 *     de baja y aviso `.dex`.
 *  7. Descarga CSV por `fetch` autenticado con Bearer.
 *  8. Consola sin errores ni excepciones no capturadas.
 *  9. Ida y vuelta de la sub-pestaña con la barra global.
 * 10. Escritorio real a 1440 x 900 sin desbordamiento y con gráficos anchos.
 *
 * La suite no usa dobles de layout: sirve el documento real, intercepta las
 * tipografías externas y mide rectángulos. Si no hay navegador o Node 22+,
 * sale con código 2 para que el canal la declare no ejecutable.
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
const HARNESS = join(PROJECT_ROOT, 'tests', 'frontend', 'unit_economics_bi_layout_harness.html');
const MOBILE = { width: 360, height: 800 };
const DESKTOP = { width: 1440, height: 900 };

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
  notExecutable('No se encontró Chrome, Edge ni Chromium. Define VENDGUARD_CHROME_PATH para certificar el layout del M42.');
}

if (typeof WebSocket !== 'function') {
  notExecutable('Este Node no expone `WebSocket` global (requiere Node 22+), necesario para hablar con DevTools.');
}

// ─────────────────────────────────────────────────────────────────────────
// 2. Servidor local: arnés real y estilos de producción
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

  if (url.pathname === '/harness.html') {
    serveFile(response, HARNESS);
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    serveAsset(response, url.pathname);
    return;
  }

  if (url.pathname === '/favicon.ico') {
    response.writeHead(204);
    response.end();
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
console.log(' VENDGUARD · Layout real de la sub-pestaña M42 (T-UEB-07)');
console.log(` Navegador: ${browserPath}`);
console.log(' Categoría: new_engine (canal propio, fuera de la batería hermética)');
console.log('======================================================================\n');

// ─────────────────────────────────────────────────────────────────────────
// 3. Lanzar Chromium y conectar por DevTools
// ─────────────────────────────────────────────────────────────────────────

const profileDirectory = mkdtempSync(join(tmpdir(), 'vendguard-unit-economics-layout-'));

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

/** Cliente mínimo del protocolo DevTools: sesiones planas y eventos. */
async function connectDevTools(url) {
  const socket = new WebSocket(url);
  const pending = new Map();
  const eventHandlers = new Set();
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

    if (payload.id === undefined) {
      for (const handler of eventHandlers) {
        handler(payload);
      }
      return;
    }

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
    onEvent(handler) {
      eventHandlers.add(handler);
      return () => eventHandlers.delete(handler);
    },
    close() {
      socket.close();
    }
  };
}

async function openSurface(cdp, viewport) {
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

  await send('Page.enable');
  await send('Runtime.enable');

  const consoleErrors = [];
  const unsubscribe = cdp.onEvent((payload) => {
    if (payload.sessionId !== sessionId) {
      return;
    }

    if (payload.method === 'Runtime.consoleAPICalled' && payload.params.type === 'error') {
      consoleErrors.push(payload.params.args
        .map((argument) => argument.value ?? argument.description ?? '')
        .join(' '));
    }

    if (payload.method === 'Runtime.exceptionThrown') {
      const details = payload.params.exceptionDetails;
      consoleErrors.push(details.exception?.description ?? details.text ?? 'Excepción no capturada');
    }

    if (payload.method === 'Log.entryAdded' && payload.params.entry.level === 'error') {
      consoleErrors.push(payload.params.entry.text ?? 'Entrada de error');
    }
  });

  try {
    await send('Log.enable');
  } catch {
    // La captura por Runtime sigue disponible.
  }

  // Las tipografías externas se sirven vacías: la medición no depende de la red.
  try {
    await send('Fetch.enable', {
      patterns: [
        { urlPattern: '*fonts.googleapis.com*' },
        { urlPattern: '*fonts.gstatic.com*' }
      ]
    });
    cdp.onEvent((payload) => {
      if (payload.sessionId !== sessionId || payload.method !== 'Fetch.requestPaused') {
        return;
      }

      const url = payload.params.request.url;
      const contentType = url.includes('fonts.googleapis.com')
        ? 'text/css; charset=utf-8'
        : 'font/woff2';

      send('Fetch.fulfillRequest', {
        requestId: payload.params.requestId,
        responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: contentType }],
        body: ''
      }).catch(() => {});
    });
  } catch {
    // Sin intercepción la suite sigue midiendo.
  }

  await send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: viewport.width <= 480,
    screenWidth: viewport.width,
    screenHeight: viewport.height
  });

  try {
    await send('Emulation.setScrollbarsHidden', { hidden: true });
  } catch {
    // La barra también se oculta por CSS en el arnés.
  }

  await send('Page.navigate', { url: `${origin}/harness.html` });

  const deadline = Date.now() + 20000;
  let ready = false;
  while (Date.now() < deadline) {
    ready = await evaluate('window.__harnessReady === true');
    if (ready === true) {
      break;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }

  if (ready !== true) {
    const state = await evaluate('window.__harnessState ?? null');
    throw new Error(`El arnés no terminó de cargar. Estado: ${JSON.stringify(state)}`);
  }

  return {
    targetId,
    sessionId,
    evaluate,
    consoleErrors,
    async close() {
      unsubscribe();
      try {
        await cdp.send('Target.closeTarget', { targetId });
      } catch {
        // La pestaña ya no existe.
      }
    }
  };
}

// ─────────────────────────────────────────────────────────────────────────
// 4. Mediciones
// ─────────────────────────────────────────────────────────────────────────

async function measureDocument(surface) {
  return surface.evaluate(`(() => {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const elementIsInsideHorizontalScroller = (element) => {
      let parent = element.parentElement;
      while (parent !== null && parent !== document.body) {
        const style = getComputedStyle(parent);
        if ((style.overflowX === 'auto' || style.overflowX === 'scroll') && parent.scrollWidth > parent.clientWidth + 1) {
          return true;
        }
        parent = parent.parentElement;
      }
      return false;
    };

    const elementIsVisuallyHidden = (element) => {
      let current = element;
      while (current !== null && current !== document.body) {
        const style = getComputedStyle(current);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
          return true;
        }
        const hasClip = style.clip !== 'auto' && style.clip !== '' && style.clip !== 'rect(auto, auto, auto, auto)';
        const hasClipPath = style.clipPath !== 'none' && style.clipPath !== '';
        if (hasClip || hasClipPath) {
          return true;
        }
        current = current.parentElement;
      }
      return false;
    };

    const offenders = [...document.body.querySelectorAll('*')]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0.5 || rect.height <= 0.5) {
          return false;
        }
        return rect.right > viewportWidth + 0.5 || rect.left < -0.5;
      })
      .filter((element) => !elementIsVisuallyHidden(element))
      .filter((element) => !elementIsInsideHorizontalScroller(element))
      .slice(0, 12)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName,
          testid: element.getAttribute('data-testid'),
          className: typeof element.className === 'string' ? element.className : '',
          left: Number(rect.left.toFixed(1)),
          right: Number(rect.right.toFixed(1)),
          width: Number(rect.width.toFixed(1))
        };
      });

    return {
      viewportWidth,
      viewportHeight,
      clientWidth: document.documentElement.clientWidth,
      documentScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      bodyScrollHeight: document.body.scrollHeight,
      fontsStatus: document.fonts?.status ?? 'unknown',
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
      overflowX: getComputedStyle(element).overflowX,
      text: (element.textContent ?? '').trim().slice(0, 200)
    };
  })()`);
}

async function measureTable(surface, selector) {
  return surface.evaluate(`(() => {
    const table = document.querySelector(${JSON.stringify(selector)});
    if (table === null) {
      return { found: false };
    }

    const wrapper = table.parentElement;
    if (wrapper === null) {
      return { found: true, wrapper: null };
    }

    const tableRect = table.getBoundingClientRect();
    const wrapperRect = wrapper.getBoundingClientRect();
    return {
      found: true,
      rows: table.querySelectorAll('tbody tr').length,
      headers: [...table.querySelectorAll('thead th')]
        .map((header) => (header.textContent ?? '').trim()),
      table: {
        left: Number(tableRect.left.toFixed(1)),
        right: Number(tableRect.right.toFixed(1)),
        width: Number(tableRect.width.toFixed(1)),
        scrollWidth: table.scrollWidth
      },
      wrapper: {
        left: Number(wrapperRect.left.toFixed(1)),
        right: Number(wrapperRect.right.toFixed(1)),
        width: Number(wrapperRect.width.toFixed(1)),
        clientWidth: wrapper.clientWidth,
        scrollWidth: wrapper.scrollWidth,
        overflowX: getComputedStyle(wrapper).overflowX
      }
    };
  })()`);
}

async function waitForCondition(surface, expression, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await surface.evaluate(expression);
    if (value === true) {
      return true;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  return false;
}

async function click(surface, selector) {
  return surface.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (element === null) {
      return false;
    }
    element.click();
    return true;
  })()`);
}

async function clickByText(surface, text) {
  return surface.evaluate(`(() => {
    const button = [...document.querySelectorAll('button')]
      .find((candidate) => (candidate.textContent ?? '').includes(${JSON.stringify(text)}));
    if (button === undefined) {
      return false;
    }
    button.click();
    return true;
  })()`);
}

async function writeSelect(surface, testId, value) {
  return surface.evaluate(`(() => {
    const select = document.querySelector('[data-testid="${testId}"]');
    if (select === null) {
      return null;
    }
    select.value = ${JSON.stringify(String(value))};
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return select.value;
  })()`);
}

function chartStateExpression() {
  return `(() => {
    const pnlCanvas = document.querySelector('[data-testid="ueb-pnl-chart"] canvas');
    const topCanvas = document.querySelector('[data-testid="ueb-top-chart"] canvas');
    const pnlChart = pnlCanvas !== null && typeof window.Chart === 'function'
      ? (window.Chart.getChart(pnlCanvas) ?? null)
      : null;
    const topChart = topCanvas !== null && typeof window.Chart === 'function'
      ? (window.Chart.getChart(topCanvas) ?? null)
      : null;
    const rectOf = (canvas) => {
      if (canvas === null) return null;
      const rect = canvas.getBoundingClientRect();
      return {
        left: Number(rect.left.toFixed(1)),
        right: Number(rect.right.toFixed(1)),
        width: Number(rect.width.toFixed(1)),
        height: Number(rect.height.toFixed(1))
      };
    };

    return {
      hasEngine: typeof window.Chart === 'function',
      pnl: pnlChart === null ? null : {
        labels: Array.from(pnlChart.data.labels ?? []),
        values: Array.from(pnlChart.data.datasets?.[0]?.data ?? []),
        yMin: pnlChart.scales?.y?.min ?? null,
        animation: pnlChart.options?.animation ?? null,
        rect: rectOf(pnlCanvas)
      },
      top: topChart === null ? null : {
        labels: Array.from(topChart.data.labels ?? []),
        values: Array.from(topChart.data.datasets?.[0]?.data ?? []),
        indexAxis: topChart.options?.indexAxis ?? 'x',
        xMin: topChart.scales?.x?.min ?? null,
        animation: topChart.options?.animation ?? null,
        rect: rectOf(topCanvas)
      }
    };
  })()`;
}

let cdp = null;

try {
  cdp = await connectDevTools(devToolsUrl);

  const surface = await openSurface(cdp, MOBILE);
  const initialDocument = await measureDocument(surface);

  // ───────────────────────────────────────────────────────────────────────
  // 1. Documento móvil y barra global oculta
  // ───────────────────────────────────────────────────────────────────────

  console.log('--- 1. Documento 360 x 800 y barra global de SAT oculta ---');
  assert(
    '1.1 El viewport real es 360 x 800 y el documento no se ensancha',
    initialDocument.viewportWidth === 360
      && initialDocument.viewportHeight === 800
      && initialDocument.clientWidth === 360
      && initialDocument.documentScrollWidth <= 360
      && initialDocument.bodyScrollWidth <= 360,
    formatDetails(initialDocument)
  );
  assert(
    '1.2 Ningún elemento visible se sale del viewport sin un contenedor con scroll propio',
    initialDocument.offenders.length === 0,
    formatDetails(initialDocument.offenders)
  );

  const tabBlock = await measureElement(surface, '[data-testid="unit-economics-bi-tab"]');
  assert(
    '1.3 La sub-pestaña está montada y cabe entre 0 y 360 px',
    tabBlock.found === true
      && tabBlock.left >= 0
      && tabBlock.right <= 360
      && tabBlock.width > 0,
    formatDetails(tabBlock)
  );

  const globalBarState = await surface.evaluate(`(() => ({
    hasGlobalPeriod: document.querySelector('select option[value="last_30_days"]') !== null,
    exportButtons: [...document.querySelectorAll('button')]
      .filter((button) => (button.textContent ?? '').includes('Exportar CSV')).length,
    metricsTabs: document.querySelectorAll('[data-testid="tab-unit-economics-bi"]').length
  }))()`);
  assert(
    '1.4 La barra global de periodo no se duplica y solo hay un botón CSV',
    globalBarState.hasGlobalPeriod === false
      && globalBarState.exportButtons === 1
      && globalBarState.metricsTabs === 1,
    formatDetails(globalBarState)
  );

  const touchIds = [
    'ueb-filter-from',
    'ueb-filter-to',
    'ueb-filter-zone',
    'ueb-filter-location',
    'ueb-filter-machine-type',
    'ueb-filter-profitability',
    'ueb-apply-filters',
    'ueb-export-csv',
    'ueb-top-worst',
    'ueb-top-best',
    'ueb-view-machine',
    'ueb-view-model',
    'ueb-view-location',
    'ueb-view-zone'
  ];
  const touchTargets = await surface.evaluate(`(() => ${JSON.stringify(touchIds)}.map((testid) => {
    const element = document.querySelector('[data-testid="' + testid + '"]');
    if (element === null) return { testid, found: false };
    const rect = element.getBoundingClientRect();
    return {
      testid,
      found: true,
      left: Number(rect.left.toFixed(1)),
      right: Number(rect.right.toFixed(1)),
      width: Number(rect.width.toFixed(1)),
      height: Number(rect.height.toFixed(1))
    };
  }))()`);
  assert(
    '1.5 Los seis filtros y los ocho botones de la pestaña son táctiles y caben a 360 px (EARS 05.1.5)',
    touchTargets.length === 14
      && touchTargets.every((target) => target.found === true
        && target.left >= 0
        && target.right <= 360
        && target.width > 0
        && target.height >= 44),
    formatDetails(touchTargets)
  );

  // ───────────────────────────────────────────────────────────────────────
  // 2. Cascada territorial
  // ───────────────────────────────────────────────────────────────────────

  console.log('\n--- 2. Filtros en cascada zona / sede ---');
  const locationBefore = await writeSelect(surface, 'ueb-filter-location', 9);
  assert('2.1 La sede histórica se selecciona sin zona activa', locationBefore === '9', `value=${locationBefore}`);

  await writeSelect(surface, 'ueb-filter-zone', 1);
  const cascadeApplied = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="ueb-filter-location"]').value === ''
      && window.__requests.some((entry) => entry.url.includes('/coordinator/metrics/unit-economics')
        && !entry.url.includes('/export')
        && entry.url.includes('zone_id=1')
        && !entry.url.includes('location_id=9'))`
  );

  const cascadeState = await surface.evaluate(`(() => ({
    locationValue: document.querySelector('[data-testid="ueb-filter-location"]').value,
    zoneValue: document.querySelector('[data-testid="ueb-filter-zone"]').value,
    lastRequest: [...window.__requests].reverse()
      .find((entry) => entry.url.includes('/coordinator/metrics/unit-economics') && !entry.url.includes('/export'))?.url ?? null
  }))()`);
  assert(
    '2.2 Cambiar de zona limpia la sede fuera de la demarcación antes de recargar',
    cascadeApplied === true
      && cascadeState.locationValue === ''
      && cascadeState.zoneValue === '1'
      && cascadeState.lastRequest !== null
      && cascadeState.lastRequest.includes('zone_id=1')
      && !cascadeState.lastRequest.includes('location_id='),
    formatDetails(cascadeState)
  );

  // ───────────────────────────────────────────────────────────────────────
  // 3. Avisos, KPI y fugas
  // ───────────────────────────────────────────────────────────────────────

  console.log('\n--- 3. Avisos territoriales, KPI y fugas ---');
  const warnings = await surface.evaluate(`(() => ({
    sanitary: document.querySelector('[data-testid="ueb-sanitary-banner"]')?.textContent?.trim() ?? null,
    pending: document.querySelector('[data-testid="ueb-pending-banner"]')?.textContent?.trim() ?? null,
    silent: document.querySelector('[data-testid="ueb-silent-banner"]')?.textContent?.trim() ?? null
  }))()`);
  assert(
    '3.1 Los tres avisos territoriales se pintan con sus contadores (QA-1, Q2, Q3)',
    warnings.sanitary?.includes('2 máquinas') === true
      && warnings.pending?.includes('3 bolsas') === true
      && warnings.silent?.includes('4 máquinas') === true,
    formatDetails(warnings)
  );

  await surface.evaluate(`window.__harnessScenario = 'qa1-quarantine'`);
  const reportRequestsBeforeZoneChange = await surface.evaluate(`window.__requests.filter((entry) => entry.url.includes('/coordinator/metrics/unit-economics') && !entry.url.includes('/export')).length`);
  const zoneChanged = await writeSelect(surface, 'ueb-filter-zone', 2);
  const quarantineApplied = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="ueb-sanitary-banner"]')?.textContent?.includes('3 máquinas') === true`
  );
  const reportRequestsAfterAutoReload = await surface.evaluate(`window.__requests.filter((entry) => entry.url.includes('/coordinator/metrics/unit-economics') && !entry.url.includes('/export')).length`);
  const applyReady = await waitForCondition(
    surface,
    `(() => {
      const button = document.querySelector('[data-testid="ueb-apply-filters"]');
      return button !== null && button.disabled === false;
    })()`
  );
  await surface.evaluate(`document.querySelector('[data-testid="ueb-apply-filters"]').click()`);
  await new Promise((resolve) => setTimeout(resolve, 150));
  const reportRequestsAfterApply = await surface.evaluate(`window.__requests.filter((entry) => entry.url.includes('/coordinator/metrics/unit-economics') && !entry.url.includes('/export')).length`);
  const quarantineState = await surface.evaluate(`(() => ({
    sanitary: document.querySelector('[data-testid="ueb-sanitary-banner"]')?.textContent?.trim() ?? null,
    rows: document.querySelectorAll('[data-testid="ueb-machines-table"] tbody tr').length
  }))()`);
  assert(
    '3.1b Una cuarentena sin actividad sube el banner y Aplicar no repite la recarga automática (QA-1, Q3)',
    warnings.sanitary?.includes('2 máquinas') === true
      && zoneChanged === '2'
      && quarantineApplied === true
      && applyReady === true
      && reportRequestsAfterAutoReload === reportRequestsBeforeZoneChange + 1
      && reportRequestsAfterApply === reportRequestsAfterAutoReload
      && quarantineState.sanitary?.includes('3 máquinas') === true
      && quarantineState.rows === 4,
    formatDetails({ zoneChanged, applyReady, reportRequestsBeforeZoneChange, reportRequestsAfterAutoReload, reportRequestsAfterApply, ...quarantineState })
  );

  const kpis = await surface.evaluate(`(() => {
    const container = document.querySelector('[data-testid="ueb-summary-cards"]');
    if (container === null) return { count: 0, bad: [], margin: null, pct: null };
    const cards = [...container.children];
    return {
      count: cards.length,
      bad: cards.map((card) => {
        const rect = card.getBoundingClientRect();
        return { left: Number(rect.left.toFixed(1)), right: Number(rect.right.toFixed(1)) };
      }).filter((card) => card.left < -0.5 || card.right > 360.5),
      margin: document.querySelector('[data-testid="ueb-kpi-net-margin"] strong')?.textContent?.trim().replace(/\\u00a0/g, ' ') ?? null,
      pct: document.querySelector('[data-testid="ueb-kpi-net-margin-pct"] strong')?.textContent?.trim() ?? null
    };
  })()`);
  assert(
    '3.2 Las diez tarjetas KPI caben en la columna móvil',
    kpis.count === 10 && kpis.bad.length === 0,
    formatDetails(kpis)
  );
  assert(
    '3.3 El margen y su porcentaje se publican en formato español',
    kpis.margin === '135,00 €' && kpis.pct === '45,00 %',
    formatDetails({ margin: kpis.margin, pct: kpis.pct })
  );

  const leakage = await surface.evaluate(`(() => ({
    count: document.querySelector('[data-testid="ueb-leakage-grid"]')?.children.length ?? 0,
    total: document.querySelector('[data-testid="ueb-leakage-spoilage"] strong')?.textContent?.trim().replace(/\\u00a0/g, ' ') ?? null
  }))()`);
  assert(
    '3.4 Las cuatro fugas informativas se publican sin restarse del margen',
    leakage.count === 4 && leakage.total === '22,00 €',
    formatDetails(leakage)
  );

  // ───────────────────────────────────────────────────────────────────────
  // 4. Chart.js real: P&L negativo y Top 10
  // ───────────────────────────────────────────────────────────────────────

  console.log('\n--- 4. Chart.js real y eje negativo ---');
  const initialCharts = await surface.evaluate(chartStateExpression());
  assert(
    '4.1 Ambos canvas existen y Chart.js ha creado sus dos instancias',
    initialCharts.hasEngine === true && initialCharts.pnl !== null && initialCharts.top !== null,
    formatDetails(initialCharts)
  );
  assert(
    '4.2 El Gráfico 1 pinta los cinco conceptos y conserva valores negativos (Q1)',
    initialCharts.pnl?.labels.length === 5
      && initialCharts.pnl.values.join(',') === '300,120,-10,5,-25'
      && Number(initialCharts.pnl.yMin) < 0
      && initialCharts.pnl.animation === false
      && initialCharts.pnl.rect.left >= 0
      && initialCharts.pnl.rect.right <= 360,
    formatDetails(initialCharts.pnl)
  );
  assert(
    '4.3 El Top 10 es horizontal, auditado y arranca por el peor margen',
    initialCharts.top?.indexAxis === 'y'
      && initialCharts.top.labels[0] === 'MAQ-DIAG-17'
      && initialCharts.top.values[0] === -25
      && initialCharts.top.animation === false
      && initialCharts.top.rect.left >= 0
      && initialCharts.top.rect.right <= 360,
    formatDetails(initialCharts.top)
  );

  await click(surface, '[data-testid="ueb-top-best"]');
  const bestApplied = await waitForCondition(
    surface,
    `(() => {
      const canvas = document.querySelector('[data-testid="ueb-top-chart"] canvas');
      const chart = canvas === null ? null : window.Chart.getChart(canvas);
      return chart !== null && chart.data.labels[0] === 'MAQ-HOSP-02';
    })()`
  );
  const bestState = await surface.evaluate(chartStateExpression());
  assert(
    '4.4 El conmutador «Mejores» repinta el Top 10 desde cero con las máquinas rentables',
    bestApplied === true
      && bestState.top?.labels[0] === 'MAQ-HOSP-02'
      && bestState.top.values[0] === 80
      && bestState.top?.xMin === 0,
    formatDetails(bestState.top)
  );

  await click(surface, '[data-testid="ueb-top-worst"]');
  await waitForCondition(
    surface,
    `(() => {
      const canvas = document.querySelector('[data-testid="ueb-top-chart"] canvas');
      const chart = canvas === null ? null : window.Chart.getChart(canvas);
      return chart !== null && chart.data.labels[0] === 'MAQ-DIAG-17';
    })()`
  );

  const chartDocument = await measureDocument(surface);
  assert(
    '4.5 Con ambos gráficos el documento sigue midiendo 360 px o menos',
    chartDocument.documentScrollWidth <= 360
      && chartDocument.bodyScrollWidth <= 360
      && chartDocument.offenders.length === 0,
    formatDetails(chartDocument)
  );

  // ───────────────────────────────────────────────────────────────────────
  // 5. Estado vacío del Top 10 sin arqueos
  // ───────────────────────────────────────────────────────────────────────

  console.log('\n--- 5. Top 10 vacío con NO_AUDIT (QA-4) ---');
  await surface.evaluate(`window.__harnessScenario = 'no-audit'`);
  await click(surface, '[data-testid="ueb-apply-filters"]');
  const emptyApplied = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="ueb-top-chart"]') === null
      && document.querySelector('[data-testid="ueb-top-empty"]') !== null`
  );
  const emptyState = await surface.evaluate(`(() => ({
    message: document.querySelector('[data-testid="ueb-top-empty"]')?.textContent?.trim() ?? null,
    topCanvas: document.querySelector('[data-testid="ueb-top-chart"]') !== null,
    pnlCanvas: document.querySelector('[data-testid="ueb-pnl-chart"]') !== null
  }))()`);
  assert(
    '5.1 Sin máquinas auditadas el Top 10 se declara vacío y no se instancia',
    emptyApplied === true
      && emptyState.message === 'Sin máquinas con arqueo cerrado en el filtro activo'
      && emptyState.topCanvas === false,
    formatDetails(emptyState)
  );

  await surface.evaluate(`window.__harnessScenario = null`);
  await click(surface, '[data-testid="ueb-apply-filters"]');
  const restoredCharts = await waitForCondition(
    surface,
    `document.querySelectorAll('[data-testid="unit-economics-bi-tab"] canvas').length === 2`
  );
  assert('5.2 Al volver el filtro con arqueos reaparecen los dos gráficos', restoredCharts === true);

  // ───────────────────────────────────────────────────────────────────────
  // 6. Cuatro tablas e insignias
  // ───────────────────────────────────────────────────────────────────────

  console.log('\n--- 6. Cuatro tablas e insignias ---');
  const tableSpecs = [
    ['machine', 'ueb-machines-table', 4, 'máquinas'],
    ['model', 'ueb-models-table', 3, 'modelos'],
    ['location', 'ueb-locations-table', 3, 'sedes'],
    ['zone', 'ueb-zones-table', 3, 'zonas']
  ];

  const statusHeaders = ['Vampiros', 'Vigilancia', 'Rentables', 'Sin arqueo'];

  for (const [view, testId, expectedRows, label] of tableSpecs) {
    await click(surface, `[data-testid="ueb-view-${view}"]`);
    const tableVisible = await waitForCondition(
      surface,
      `document.querySelector('[data-testid="${testId}"]') !== null`
    );
    const table = await measureTable(surface, `[data-testid="${testId}"]`);
    assert(
      `6.1 La tabla de ${label} se monta con ${expectedRows} filas, sus contadores y cabe en su wrapper`,
      tableVisible === true
        && table.found === true
        && table.rows === expectedRows
        && table.headers.length === (view === 'machine' ? 8 : (view === 'model' ? 9 : 10))
        && (view === 'machine' || statusHeaders.every((header) => table.headers.includes(header)))
        && table.wrapper !== null
        && table.wrapper.left >= 0
        && table.wrapper.right <= 360
        && table.wrapper.overflowX === 'auto',
      formatDetails(table)
    );
  }

  await click(surface, '[data-testid="ueb-view-machine"]');
  const badges = await surface.evaluate(`(() => {
    const text = (selector) => document.querySelector(selector)?.textContent?.trim() ?? '';
    const all = [...document.querySelectorAll('[data-testid="unit-economics-bi-tab"] span')]
      .map((span) => (span.textContent ?? '').trim());
    return {
      baja: all.filter((label) => label === 'Baja').length,
      quarantine: all.filter((label) => label === 'Cuarentena').length,
      appcc: all.filter((label) => label === 'Merma APPCC').length,
      recall: all.filter((label) => label === 'Recall').length,
      dex: document.querySelector('[data-testid="ueb-dex-warning"]') !== null,
      suggestion: text('[data-testid="ueb-machines-table"] tbody tr:nth-child(2) td:last-child')
    };
  })()`);
  assert(
    '6.2 Las insignias «Baja», sanitarias y el aviso `.dex` se pintan en la tabla de máquinas',
    badges.baja >= 1
      && badges.quarantine === 1
      && badges.appcc >= 1
      && badges.recall === 1
      && badges.dex === true,
    formatDetails(badges)
  );
  assert(
    '6.3 La sugerencia determinista se publica junto a la máquina deficitaria',
    badges.suggestion.includes('Revisar coste técnico'),
    badges.suggestion
  );

  const tableDocument = await measureDocument(surface);
  assert(
    '6.4 Tras recorrer las cuatro tablas el documento sigue sin desbordarse',
    tableDocument.documentScrollWidth <= 360
      && tableDocument.bodyScrollWidth <= 360
      && tableDocument.offenders.length === 0,
    formatDetails(tableDocument)
  );

  // ───────────────────────────────────────────────────────────────────────
  // 7. Descarga CSV autenticada
  // ───────────────────────────────────────────────────────────────────────

  console.log('\n--- 7. Descarga CSV autenticada ---');
  await click(surface, '[data-testid="ueb-export-csv"]');
  const downloadApplied = await waitForCondition(
    surface,
    `window.__requests.some((entry) => entry.url.includes('/coordinator/metrics/unit-economics/export'))
      && window.__downloads.length > 0
      && document.querySelector('[data-testid="ueb-export-csv"]').disabled === false`
  );
  const downloadState = await surface.evaluate(`(() => {
    const request = [...window.__requests].reverse()
      .find((entry) => entry.url.includes('/coordinator/metrics/unit-economics/export'));
    if (request === undefined) return { request: null, download: null };
    const authorization = Object.entries(request.headers)
      .find(([name]) => name.toLowerCase() === 'authorization');
    return {
      method: request.method,
      url: request.url,
      authorization: authorization === undefined ? null : authorization[1],
      download: window.__downloads[window.__downloads.length - 1] ?? null
    };
  })()`);
  assert(
    '7.1 La descarga sale por fetch autenticado con Bearer y dispara el archivo',
    downloadApplied === true
      && downloadState.request !== null
      && downloadState.method === 'GET'
      && downloadState.authorization === 'Bearer harness-coordinator-token'
      && downloadState.download !== null
      && String(downloadState.download.download).endsWith('.csv'),
    formatDetails(downloadState)
  );

  // ───────────────────────────────────────────────────────────────────────
  // 8. Consola y barra global al volver
  // ───────────────────────────────────────────────────────────────────────

  console.log('\n--- 8. Consola e ida y vuelta de la pestaña ---');
  await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  assert(
    '8.1 No hay errores de consola ni excepciones no capturadas',
    surface.consoleErrors.length === 0,
    formatDetails(surface.consoleErrors)
  );

  await clickByText(surface, 'Cuadro de Mandos');
  const returnedToKpis = await waitForCondition(
    surface,
    `document.querySelector('select option[value="last_30_days"]') !== null
      && document.querySelector('[data-testid="unit-economics-bi-tab"]') === null`
  );
  assert(
    '8.2 Al volver a KPIs reaparece la barra global y desaparece la pestaña',
    returnedToKpis === true
  );

  await click(surface, '[data-testid="tab-unit-economics-bi"]');
  const returnedToTab = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="unit-economics-bi-tab"]') !== null
      && document.querySelector('select option[value="last_30_days"]') === null
      && document.querySelectorAll('[data-testid="unit-economics-bi-tab"] canvas').length === 2`
  );
  assert(
    '8.3 Al volver a rentabilidad se oculta la barra global y se remontan los gráficos',
    returnedToTab === true
  );

  await surface.close();

  // ───────────────────────────────────────────────────────────────────────
  // 9. Escritorio 1440 x 900
  // ───────────────────────────────────────────────────────────────────────

  console.log('\n--- 9. Escritorio 1440 x 900 ---');
  const desktopSurface = await openSurface(cdp, DESKTOP);
  const desktopDocument = await measureDocument(desktopSurface);
  assert(
    '9.1 En escritorio el documento mide 1440 px y no se ensancha',
    desktopDocument.viewportWidth === 1440
      && desktopDocument.clientWidth === 1440
      && desktopDocument.documentScrollWidth <= 1440
      && desktopDocument.bodyScrollWidth <= 1440,
    formatDetails(desktopDocument)
  );
  assert(
    '9.2 Ningún elemento visible se sale del viewport de escritorio',
    desktopDocument.offenders.length === 0,
    formatDetails(desktopDocument.offenders)
  );

  const desktopCharts = await desktopSurface.evaluate(chartStateExpression());
  assert(
    '9.3 Los dos gráficos se redimensionan al ancho de escritorio',
    desktopCharts.pnl !== null
      && desktopCharts.top !== null
      && desktopCharts.pnl.rect.width > 1000
      && desktopCharts.top.rect.width > 1000
      && desktopCharts.pnl.rect.right <= 1440
      && desktopCharts.top.rect.right <= 1440,
    formatDetails(desktopCharts)
  );

  const desktopKpis = await desktopSurface.evaluate(`(() => {
    const container = document.querySelector('[data-testid="ueb-summary-cards"]');
    if (container === null) return { count: 0, bad: [] };
    const cards = [...container.children];
    return {
      count: cards.length,
      bad: cards.map((card) => {
        const rect = card.getBoundingClientRect();
        return { left: Number(rect.left.toFixed(1)), right: Number(rect.right.toFixed(1)) };
      }).filter((card) => card.left < -0.5 || card.right > 1440.5)
    };
  })()`);
  assert(
    '9.4 Las diez tarjetas KPI se reorganizan en rejilla de escritorio sin desbordarse',
    desktopKpis.count === 10 && desktopKpis.bad.length === 0,
    formatDetails(desktopKpis)
  );

  for (const [view, testId, expectedRows, label] of tableSpecs) {
    await click(desktopSurface, `[data-testid="ueb-view-${view}"]`);
    await waitForCondition(
      desktopSurface,
      `document.querySelector('[data-testid="${testId}"]') !== null`
    );
    const table = await measureTable(desktopSurface, `[data-testid="${testId}"]`);
    assert(
      `9.5 La tabla de ${label} conserva ${expectedRows} filas y su wrapper en escritorio`,
      table.found === true
        && table.rows === expectedRows
        && table.wrapper !== null
        && table.wrapper.left >= 0
        && table.wrapper.right <= 1440,
      formatDetails(table)
    );
  }

  await new Promise((resolveWait) => setTimeout(resolveWait, 250));
  assert(
    '9.6 La carga de escritorio no emite errores de consola',
    desktopSurface.consoleErrors.length === 0,
    formatDetails(desktopSurface.consoleErrors)
  );

  await desktopSurface.close();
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
  console.log(' RESULTADO: 100% EN VERDE. LAYOUT M42 CERTIFICADO A 360 X 800 Y 1440 X 900.');
  console.log('======================================================================\n');
  process.exit(0);
}

console.log(' RESULTADO: FALLO EN EL LAYOUT DE LA SUB-PESTAÑA M42.');
console.log('======================================================================\n');
process.exit(1);
