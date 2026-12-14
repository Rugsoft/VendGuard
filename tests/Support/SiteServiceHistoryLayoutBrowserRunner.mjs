/**
 * VendGuard - Verificación real del histórico de sede (T-SHV-07, Módulo 43)
 *
 * Monta `LocationPortalView` con estilos de producción y una API simulada en
 * `fetch`, y mide en Chromium real:
 *
 *  1. Documento a 360 x 800 sin desbordamiento y controles táctiles de 44 px.
 *  2. Pestaña 1 con «📄 Albarán anterior» para una reapertura (`QA-1`).
 *  3. Pestaña 4 con 5 KPI, alerta sanitaria y un único selector de mes.
 *  4. Filtros, conmutador `month=all` sin perder el resumen y paginación.
 *  5. Albarán de sede con técnico y DNI enmascarados y selector de visitas.
 *  6. Informe A4 con avisos de perfiles mixtos y truncado a 200.
 *  7. `emulateMedia('print')` real: papel visible, interfaz oculta y sin página
 *     en blanco, tanto para el informe como para el albarán.
 *  8. Escritorio 1440 x 900 sin desbordamiento.
 *  9. Consola sin errores ni excepciones.
 *
 * Sin navegador o sin Node 22+ sale con código 2, nunca con un verde falso.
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
const HARNESS = join(PROJECT_ROOT, 'tests', 'frontend', 'site_service_history_layout_harness.html');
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
  notExecutable('No se encontró Chrome, Edge ni Chromium. Define VENDGUARD_CHROME_PATH para certificar el layout del M43.');
}

if (typeof WebSocket !== 'function') {
  notExecutable('Este Node no expone `WebSocket` global (requiere Node 22+), necesario para DevTools.');
}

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
console.log(' VENDGUARD · Layout real del histórico de sede (T-SHV-07)');
console.log(` Navegador: ${browserPath}`);
console.log(' Categoría: new_engine (canal propio, fuera de la batería hermética)');
console.log('======================================================================\n');

const profileDirectory = mkdtempSync(join(tmpdir(), 'vendguard-site-history-layout-'));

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
  cdp.onEvent((payload) => {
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

      send('Fetch.fulfillRequest', {
        requestId: payload.params.requestId,
        responseCode: 200,
        responseHeaders: [{
          name: 'Content-Type',
          value: payload.params.request.url.includes('fonts.googleapis.com')
            ? 'text/css; charset=utf-8'
            : 'font/woff2'
        }],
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
    // La barra también se oculta por CSS.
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
    evaluate,
    send,
    consoleErrors,
    async close() {
      try {
        await cdp.send('Target.closeTarget', { targetId });
      } catch {
        // La pestaña ya no existe.
      }
    }
  };
}

async function measureDocument(surface) {
  return surface.evaluate(`(() => {
    const viewportWidth = window.innerWidth;
    return {
      viewportWidth,
      viewportHeight: window.innerHeight,
      clientWidth: document.documentElement.clientWidth,
      documentScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth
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
      right: Number(rect.right.toFixed(1)),
      width: Number(rect.width.toFixed(1)),
      height: Number(rect.height.toFixed(1)),
      visibility: getComputedStyle(element).visibility,
      display: getComputedStyle(element).display,
      text: (element.textContent ?? '').trim().slice(0, 300)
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

async function measureTouchTargets(surface, selectors) {
  return surface.evaluate(`(() => ${JSON.stringify(selectors)}.map((selector) => {
    let element = document.querySelector(selector);
    if (element !== null && selector === '[data-testid="history-all-months"]') {
      element = element.closest('label') ?? element;
    }
    if (element === null) return { selector, found: false };
    const rect = element.getBoundingClientRect();
    return {
      selector,
      found: true,
      width: Number(rect.width.toFixed(1)),
      height: Number(rect.height.toFixed(1)),
      left: Number(rect.left.toFixed(1)),
      right: Number(rect.right.toFixed(1))
    };
  }))()`);
}

async function measurePrintPaper(surface, selector, hiddenSelector) {
  return surface.evaluate(`(() => {
    const paper = document.querySelector(${JSON.stringify(selector)});
    if (paper === null) {
      return { found: false };
    }
    const rect = paper.getBoundingClientRect();
    const style = getComputedStyle(paper);
    const hidden = document.querySelector(${JSON.stringify(hiddenSelector)});
    return {
      found: true,
      width: Number(rect.width.toFixed(1)),
      height: Number(rect.height.toFixed(1)),
      visibility: style.visibility,
      display: style.display,
      clientRects: paper.getClientRects().length,
      text: (paper.textContent ?? '').trim().slice(0, 200),
      hiddenDisplay: hidden === null ? null : getComputedStyle(hidden).display,
      hiddenVisibility: hidden === null ? null : getComputedStyle(hidden).visibility
    };
  })()`);
}

let cdp = null;

try {
  cdp = await connectDevTools(devToolsUrl);

  const surface = await openSurface(cdp, MOBILE);
  const initialDocument = await measureDocument(surface);

  // ───────────────────────────────────────────────────────────────────────
  // 1. Documento móvil, pestaña 1 y objetivos táctiles
  // ───────────────────────────────────────────────────────────────────────
  console.log('--- 1. Documento 360 x 800 y pestaña 1 ---');

  assert(
    '1.1 El viewport real es 360 x 800 y el documento no se ensancha',
    initialDocument.viewportWidth === 360
      && initialDocument.viewportHeight === 800
      && initialDocument.documentScrollWidth <= 360
      && initialDocument.bodyScrollWidth <= 360,
    formatDetails(initialDocument)
  );

  const previousSheet = await measureElement(surface, '[data-testid="btn-machine-previous-sheet"]');
  assert(
    '1.2 La reapertura ofrece «Albarán anterior» y el botón es táctil (QA-1)',
    previousSheet.found === true
      && previousSheet.text.includes('Albarán anterior')
      && previousSheet.height >= 44,
    formatDetails(previousSheet)
  );

  const portalTabs = await measureElement(surface, '.vg-location-portal-tabs');
  assert(
    '1.3 Las cuatro pestañas caben en el ancho móvil sin desbordarse',
    portalTabs.found === true
      && portalTabs.left >= 0
      && portalTabs.right <= 360
      && portalTabs.width > 0,
    formatDetails(portalTabs)
  );

  const mobileHeader = await surface.evaluate(`(() => {
    const box = (element) => {
      if (element === null) {
        return null;
      }
      const rect = element.getBoundingClientRect();
      return {
        left: Number(rect.left.toFixed(1)),
        right: Number(rect.right.toFixed(1)),
        top: Number(rect.top.toFixed(1)),
        bottom: Number(rect.bottom.toFixed(1)),
        width: Number(rect.width.toFixed(1)),
        height: Number(rect.height.toFixed(1))
      };
    };
    const header = document.querySelector('.vg-location-portal-header');
    const identity = document.querySelector('.vg-location-portal-header__identity');
    const actions = document.querySelector('.vg-location-portal-header__actions');
    const badge = document.querySelector('.vg-location-portal-header__badge');
    const tabs = document.querySelector('.vg-location-portal-tabs');
    if (header === null || identity === null || actions === null || badge === null || tabs === null) {
      return { complete: false };
    }
    const tabStyle = getComputedStyle(tabs);
    const actionStyle = getComputedStyle(actions);
    const buttons = [...tabs.querySelectorAll('.vg-btn')];
    return {
      complete: true,
      header: {
        ...box(header),
        display: getComputedStyle(header).display,
        direction: getComputedStyle(header).flexDirection
      },
      identity: box(identity),
      actions: {
        ...box(actions),
        display: actionStyle.display,
        columns: actionStyle.gridTemplateColumns.split(' ').filter(Boolean).length
      },
      badge: {
        ...box(badge),
        whiteSpace: getComputedStyle(badge).whiteSpace,
        lines: badge.getClientRects().length
      },
      tabs: {
        ...box(tabs),
        display: tabStyle.display,
        columns: tabStyle.gridTemplateColumns.split(' ').filter(Boolean).length,
        scrollWidth: tabs.scrollWidth,
        clientWidth: tabs.clientWidth
      },
      buttons: buttons.map((button) => ({
        ...box(button),
        scrollWidth: button.scrollWidth,
        clientWidth: button.clientWidth
      }))
    };
  })()`);
  const mobileTabButtons = mobileHeader.buttons ?? [];
  const mobileTabWidths = mobileTabButtons.map((button) => button.width);
  const mobileTabRows = new Set(mobileTabButtons.map((button) => Math.round(button.top)));
  assert(
    '1.4 A 360 px la cabecera apila identidad y acciones, y las pestañas forman una rejilla 2×2',
    mobileHeader.complete === true
      && mobileHeader.header.display === 'flex'
      && mobileHeader.header.direction === 'column'
      && mobileHeader.badge.whiteSpace === 'nowrap'
      && mobileHeader.badge.lines === 1
      && mobileHeader.actions.top >= mobileHeader.identity.bottom - 0.5
      && Math.abs(mobileHeader.identity.width - mobileHeader.actions.width) <= 1
      && mobileHeader.actions.display === 'grid'
      && mobileHeader.actions.columns === 2
      && mobileHeader.tabs.display === 'grid'
      && mobileHeader.tabs.columns === 2
      && mobileHeader.tabs.left >= 0
      && mobileHeader.tabs.right <= 360
      && mobileHeader.tabs.scrollWidth <= mobileHeader.tabs.clientWidth + 1
      && mobileTabButtons.length === 4
      && mobileTabRows.size === 2
      && mobileTabWidths.length > 0
      && Math.max(...mobileTabWidths) - Math.min(...mobileTabWidths) <= 1
      && mobileTabButtons.every((button) => button.height >= 44
        && button.left >= 0
        && button.right <= 360.5
        && button.scrollWidth <= button.clientWidth + 1),
    formatDetails(mobileHeader)
  );

  await click(surface, '[data-testid="location-portal-tab-history"]');
  const historyMounted = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="location-service-history-tab"]') !== null
      && document.querySelector('[data-testid="history-kpi-cards"]') !== null
      && document.querySelector('[data-testid="history-loading"]') === null`
  );

  // ───────────────────────────────────────────────────────────────────────
  // 2. Pestaña 4, KPI, alerta, filtros y mes completo
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 2. Pestaña 4, KPI, alerta y filtros ---');

  assert('2.1 La pestaña 4 se monta con el resumen cargado', historyMounted === true);

  const historyState = await surface.evaluate(`(() => {
    const kpis = document.querySelectorAll('[data-testid="history-kpi-cards"] > *');
    const months = document.querySelectorAll('[data-testid="history-month-select"]');
    const monthOptions = months.length === 1
      ? [...months[0].options].map((option) => option.value)
      : [];
    const machineOptions = [...document.querySelectorAll('[data-testid="history-filter-machine"] option')]
      .map((option) => option.textContent.trim());
    return {
      kpis: kpis.length,
      months: months.length,
      monthOptions,
      banner: document.querySelector('[data-testid="history-cold-chain-banner"]')?.textContent?.trim() ?? '',
      machineOptions,
      bodyText: document.body.textContent ?? ''
    };
  })()`);

  assert(
    '2.2 Hay cinco KPI, un único selector de mes y el aviso sanitario Art. II',
    historyState.kpis === 5
      && historyState.months === 1
      && historyState.monthOptions.includes('2026-11')
      && historyState.banner.includes('Alerta sanitaria')
      && historyState.bodyText.includes('75,00 %')
      && historyState.bodyText.includes('1 h 30 min'),
    formatDetails(historyState)
  );
  assert(
    '2.3 El filtro de máquinas distingue la baja lógica',
    historyState.machineOptions.some((label) => label.includes('(Baja)')),
    formatDetails(historyState.machineOptions)
  );

  const touchTargets = await measureTouchTargets(surface, [
    '[data-testid="history-month-select"]',
    '[data-testid="history-filter-machine"]',
    '[data-testid="history-filter-status"]',
    '[data-testid="history-filter-sla"]',
    '[data-testid="history-filter-q"]',
    '[data-testid="history-apply-filters"]',
    '[data-testid="history-reset-filters"]',
    '[data-testid="btn-monthly-sla-report"]',
    '[data-testid="history-all-months"]'
  ]);
  assert(
    '2.4 Los controles del histórico son táctiles (>= 44 px) y caben a 360 px',
    touchTargets.every((target) => target.found === true
      && target.height >= 44
      && target.left >= 0
      && target.right <= 360.5),
    formatDetails(touchTargets)
  );

  await click(surface, '[data-testid="history-all-months"]');
  const allMonthsApplied = await waitForCondition(
    surface,
    `window.__requests.some((entry) => entry.url.includes('/site/service-history?')
      && entry.url.includes('month=all'))
      && document.querySelector('[data-testid="history-kpi-resolved"] strong')?.textContent?.trim() === '12'`
  );
  assert(
    '2.5 «Incluir todos los meses» pide month=all y conserva el resumen del mes',
    allMonthsApplied === true
  );

  await click(surface, '[data-testid="history-next-page"]');
  const pageTwoApplied = await waitForCondition(
    surface,
    `window.__requests.some((entry) => entry.url.includes('page=2'))
      && (document.body.textContent ?? '').includes('INC-SHV-0003')
      && (document.body.textContent ?? '').includes('Página 2 de 2')`
  );
  assert('2.6 La paginación avanza a la página 2 con su fila real', pageTwoApplied === true);

  const mobilePagination = await surface.evaluate(`(() => {
    const box = (element) => {
      if (element === null) {
        return null;
      }
      const rect = element.getBoundingClientRect();
      return {
        left: Number(rect.left.toFixed(1)),
        right: Number(rect.right.toFixed(1)),
        top: Number(rect.top.toFixed(1)),
        bottom: Number(rect.bottom.toFixed(1)),
        width: Number(rect.width.toFixed(1)),
        height: Number(rect.height.toFixed(1))
      };
    };
    const pagination = document.querySelector('[data-testid="history-pagination"]');
    const prev = document.querySelector('[data-testid="history-prev-page"]');
    const next = document.querySelector('[data-testid="history-next-page"]');
    const summary = pagination?.querySelector('span') ?? null;
    if (pagination === null || prev === null || next === null || summary === null) {
      return { complete: false };
    }
    const style = getComputedStyle(pagination);
    return {
      complete: true,
      pagination: {
        ...box(pagination),
        display: style.display,
        columns: style.gridTemplateColumns.split(' ').filter(Boolean).length
      },
      summary: {
        ...box(summary),
        textAlign: getComputedStyle(summary).textAlign
      },
      prev: box(prev),
      next: box(next)
    };
  })()`);
  assert(
    '2.6b A 360 px la paginación centra el contador arriba y alinea «Anterior» y «Siguiente» en dos columnas iguales',
    mobilePagination.complete === true
      && mobilePagination.pagination.display === 'grid'
      && mobilePagination.pagination.columns === 2
      && mobilePagination.pagination.left >= 0
      && mobilePagination.pagination.right <= 360.5
      && mobilePagination.summary.textAlign === 'center'
      && Math.abs(mobilePagination.summary.width - mobilePagination.pagination.width) <= 1
      && mobilePagination.prev.top >= mobilePagination.summary.bottom - 0.5
      && Math.abs(mobilePagination.prev.top - mobilePagination.next.top) <= 1
      && Math.abs(mobilePagination.prev.width - mobilePagination.next.width) <= 1
      && mobilePagination.next.left >= mobilePagination.prev.right
      && mobilePagination.prev.height >= 44
      && mobilePagination.next.height >= 44
      && mobilePagination.prev.left >= 0
      && mobilePagination.next.right <= 360.5,
    formatDetails(mobilePagination)
  );

  await click(surface, '[data-testid="history-prev-page"]');
  await waitForCondition(surface, `(document.body.textContent ?? '').includes('Página 1 de 2')`);

  const mobileHistoryAction = await measureElement(surface, '[data-testid="history-table"] tbody tr [data-testid="btn-service-sheet"]');
  const mobileTableScroll = await surface.evaluate(`(() => {
    const wrap = document.querySelector('.vg-sla-history__table-wrap');
    return { scrollLeft: wrap?.scrollLeft ?? -1, clientWidth: wrap?.clientWidth ?? 0 };
  })()`);
  assert(
    '2.7 A 360 px la acción «Albarán A4» queda visible sin desplazar la tabla',
    mobileHistoryAction.found === true
      && mobileHistoryAction.visibility === 'visible'
      && mobileHistoryAction.display !== 'none'
      && mobileHistoryAction.left >= 0
      && mobileHistoryAction.right <= 360
      && mobileHistoryAction.height > 0
      && mobileTableScroll.scrollLeft === 0,
    formatDetails({ button: mobileHistoryAction, table: mobileTableScroll })
  );

  // ───────────────────────────────────────────────────────────────────────
  // 3. Albarán A4, doble enmascaramiento y visitas históricas
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 3. Albarán de sede y visitas históricas ---');

  await surface.evaluate(`window.__sheetProbe = {
    requests: window.__requests.length,
    audits: window.__auditEvents.length
  }; true`);
  await click(surface, '[data-testid="btn-service-sheet"]');
  const sheetOpened = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="service-sheet-modal"]') !== null
      && document.querySelector('[data-testid="service-sheet-paper"]') !== null`
  );
  const singleLoad = await surface.evaluate(`(() => {
    const probe = window.__sheetProbe ?? { requests: 0, audits: 0 };
    const requests = window.__requests.slice(probe.requests)
      .filter((entry) => entry.url.includes('/api/site/incidents/101/service-sheet')
        && !entry.url.includes('sheet_id='));
    const audits = window.__auditEvents.slice(probe.audits)
      .filter((event) => event.sheet_id === null);
    return { requests: requests.length, audits: audits.length };
  })()`);
  assert(
    '3.1b Una apertura del albarán emite una sola petición y un solo evento de auditoría',
    singleLoad.requests === 1 && singleLoad.audits === 1,
    formatDetails(singleLoad)
  );
  const sheetState = await surface.evaluate(`(() => {
    const modal = document.querySelector('[data-testid="service-sheet-modal"]');
    return {
      text: modal?.textContent ?? '',
      options: document.querySelectorAll('[data-testid="service-sheet-selector"] option').length,
      printHeight: document.querySelector('[data-testid="service-sheet-print"]')?.getBoundingClientRect().height ?? 0,
      selectorHeight: document.querySelector('[data-testid="service-sheet-selector"]')?.getBoundingClientRect().height ?? 0
    };
  })()`);

  assert(
    '3.1 El albarán se abre con técnico y DNI enmascarados, sin PII real',
    sheetOpened === true
      && sheetState.text.includes('Servicio Técnico Oficial · Operador #07')
      && sheetState.text.includes('*****678Z')
      && !sheetState.text.includes('Técnico Real Protegido')
      && !sheetState.text.includes('12345678Z'),
    formatDetails({ opened: sheetOpened, text: sheetState.text.slice(0, 300) })
  );
  assert(
    '3.2 El selector de visitas ofrece dos hojas y se abre la histórica',
    sheetState.options === 2 && sheetState.selectorHeight >= 44,
    formatDetails(sheetState)
  );

  await writeSelect(surface, 'service-sheet-selector', 8);
  const historicalApplied = await waitForCondition(
    surface,
    `window.__requests.some((entry) => entry.url.includes('service-sheet?sheet_id=8'))
      && document.querySelector('[data-testid="service-sheet-historical"]') !== null`
  );
  assert('3.3 Cambiar de visita pide la hoja concreta y avisa de que es histórica', historicalApplied === true);

  await click(surface, '[aria-label="Cerrar ventana modal"]');
  await waitForCondition(surface, `document.querySelector('[data-testid="service-sheet-modal"]') === null`);

  // ───────────────────────────────────────────────────────────────────────
  // 4. Informe A4, avisos e impresión real
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 4. Informe A4 y emulateMedia(print) ---');

  await click(surface, '[data-testid="btn-monthly-sla-report"]');
  const reportOpened = await waitForCondition(
    surface,
    `document.querySelector('[data-testid="site-monthly-sla-report-modal"]') !== null
      && document.querySelector('[data-testid="report-by-machine-table"]') !== null`
  );
  const reportState = await surface.evaluate(`(() => ({
    mixed: document.querySelector('[data-testid="report-mixed-tier-warning"]') !== null,
    truncated: document.querySelector('[data-testid="report-truncated-warning"]') !== null,
    machineRows: document.querySelectorAll('[data-testid="report-by-machine-table"] tbody tr').length,
    interventionRows: document.querySelectorAll('[data-testid="report-interventions-table"] tbody tr').length,
    printHeight: document.querySelector('[data-testid="report-print"]')?.getBoundingClientRect().height ?? 0
  }))()`);

  assert(
    '4.1 El informe abre con ambos avisos y las dos tablas pobladas',
    reportOpened === true
      && reportState.mixed === true
      && reportState.truncated === true
      && reportState.machineRows === 1
      && reportState.interventionRows === 1
      && reportState.printHeight >= 44,
    formatDetails(reportState)
  );

  const reportCloseButton = await surface.evaluate(`(() => {
    const button = document.querySelector('.vg-modal [aria-label="Cerrar ventana modal"]');
    if (button === null) {
      return { found: false };
    }
    const rect = button.getBoundingClientRect();
    const style = getComputedStyle(button);
    return {
      found: true,
      left: Number(rect.left.toFixed(1)),
      right: Number(rect.right.toFixed(1)),
      width: Number(rect.width.toFixed(1)),
      height: Number(rect.height.toFixed(1)),
      display: style.display,
      alignItems: style.alignItems,
      justifyContent: style.justifyContent,
      flexShrink: style.flexShrink
    };
  })()`);
  assert(
    '4.1b En móvil el botón de cerrar modal mide al menos 44 × 44 px y centra su icono',
    reportCloseButton.found === true
      && reportCloseButton.width >= 44
      && reportCloseButton.height >= 44
      && reportCloseButton.left >= 0
      && reportCloseButton.right <= 360.5
      && (reportCloseButton.display === 'inline-flex' || reportCloseButton.display === 'flex')
      && reportCloseButton.alignItems === 'center'
      && reportCloseButton.justifyContent === 'center'
      && reportCloseButton.flexShrink === '0',
    formatDetails(reportCloseButton)
  );

  await surface.send('Emulation.setEmulatedMedia', { media: 'print' });
  await new Promise((resolveWait) => setTimeout(resolveWait, 150));
  const reportPrint = await measurePrintPaper(
    surface,
    '[data-testid="site-monthly-sla-report-modal"] .vg-sla-report__paper',
    '[data-testid="report-print"]'
  );
  const historyHidden = await surface.evaluate(
    `getComputedStyle(document.querySelector('[data-testid="location-service-history-tab"]')).visibility`
  );
  assert(
    '4.2 En impresión el informe es visible, tiene caja y la interfaz queda oculta',
    reportPrint.found === true
      && reportPrint.visibility === 'visible'
      && reportPrint.display !== 'none'
      && reportPrint.width > 0
      && reportPrint.height > 100
      && reportPrint.clientRects > 0
      && reportPrint.text.includes('Informe mensual de SLA')
      && reportPrint.hiddenVisibility === 'hidden'
      && historyHidden === 'hidden',
    formatDetails({ reportPrint, historyHidden })
  );

  await surface.send('Emulation.setEmulatedMedia', { media: 'screen' });
  await click(surface, '[aria-label="Cerrar ventana modal"]');
  await waitForCondition(surface, `document.querySelector('[data-testid="site-monthly-sla-report-modal"]') === null`);

  await click(surface, '[data-testid="btn-service-sheet"]');
  await waitForCondition(surface, `document.querySelector('[data-testid="service-sheet-paper"]') !== null`);
  await surface.send('Emulation.setEmulatedMedia', { media: 'print' });
  await new Promise((resolveWait) => setTimeout(resolveWait, 150));
  const sheetPrint = await measurePrintPaper(
    surface,
    '[data-testid="service-sheet-modal"] .vg-service-sheet__paper',
    '[data-testid="service-sheet-print"]'
  );
  assert(
    '4.3 En impresión el albarán es visible, tiene caja y el selector desaparece',
    sheetPrint.found === true
      && sheetPrint.visibility === 'visible'
      && sheetPrint.width > 0
      && sheetPrint.height > 100
      && sheetPrint.clientRects > 0
      && sheetPrint.text.includes('Albarán de intervención')
      && sheetPrint.hiddenVisibility === 'hidden',
    formatDetails(sheetPrint)
  );

  await surface.send('Emulation.setEmulatedMedia', { media: 'screen' });
  await click(surface, '[aria-label="Cerrar ventana modal"]');
  await new Promise((resolveWait) => setTimeout(resolveWait, 200));

  assert(
    '4.4 La pestaña de histórico no emite errores de consola',
    surface.consoleErrors.length === 0,
    formatDetails(surface.consoleErrors)
  );

  await surface.close();

  // ───────────────────────────────────────────────────────────────────────
  // 5. Escritorio 1440 x 900
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 5. Escritorio 1440 x 900 ---');

  const desktopSurface = await openSurface(cdp, DESKTOP);
  const desktopDocument = await measureDocument(desktopSurface);
  assert(
    '5.1 En escritorio el documento mide 1440 px y no se ensancha',
    desktopDocument.viewportWidth === 1440
      && desktopDocument.documentScrollWidth <= 1440
      && desktopDocument.bodyScrollWidth <= 1440,
    formatDetails(desktopDocument)
  );

  const desktopCards = await desktopSurface.evaluate(`(() => {
    const cards = [...document.querySelectorAll('.vg-machine-grid .vg-machine-card')];
    const sla = document.querySelector('.vg-machine-grid .vg-machine-card .vg-portal-incident-sla');
    const slaCard = sla === null ? null : sla.closest('.vg-machine-card');
    return {
      count: cards.length,
      tops: cards.map((card) => Number(card.getBoundingClientRect().top.toFixed(1))),
      slaInsideCard: sla !== null,
      slaOwner: slaCard?.dataset.machineCode ?? null,
      slaOwnerHasIncident: slaCard?.dataset.hasIncident ?? null,
      slaDirectChildOfWrap: document.querySelector('.vg-machine-card-wrap > .vg-portal-incident-sla') !== null
    };
  })()`);
  assert(
    '5.1b Las tarjetas de la misma fila alinean su borde superior y el SLA vive dentro de la tarjeta',
    desktopCards.count >= 2
      && Math.max(...desktopCards.tops) - Math.min(...desktopCards.tops) <= 0.5
      && desktopCards.slaInsideCard === true
      && desktopCards.slaOwnerHasIncident === 'true'
      && desktopCards.slaDirectChildOfWrap === false,
    formatDetails(desktopCards)
  );

  await click(desktopSurface, '[data-testid="location-portal-tab-history"]');
  const desktopHistory = await waitForCondition(
    desktopSurface,
    `document.querySelectorAll('[data-testid="history-kpi-cards"] > *').length === 5
      && document.querySelector('[data-testid="history-table"]') !== null`
  );
  const desktopHistoryBox = await measureElement(desktopSurface, '[data-testid="location-service-history-tab"]');
  assert(
    '5.2 La pestaña 4 conserva sus cinco KPI y cabe en el escritorio',
    desktopHistory === true
      && desktopHistoryBox.found === true
      && desktopHistoryBox.left >= 0
      && desktopHistoryBox.right <= 1440,
    formatDetails(desktopHistoryBox)
  );

  await click(desktopSurface, '[data-testid="btn-monthly-sla-report"]');
  await waitForCondition(desktopSurface, `document.querySelector('[data-testid="report-by-machine-table"]') !== null`);
  const desktopReport = await measureElement(desktopSurface, '[data-testid="site-monthly-sla-report-modal"] .vg-sla-report__paper');
  assert(
    '5.3 El informe A4 de escritorio ocupa ancho real sin desbordarse',
    desktopReport.found === true
      && desktopReport.width > 600
      && desktopReport.right <= 1440,
    formatDetails(desktopReport)
  );

  assert(
    '5.4 La carga de escritorio no emite errores de consola',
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
  console.log(' RESULTADO: 100% EN VERDE. LAYOUT M43 CERTIFICADO A 360 X 800 Y 1440 X 900.');
  console.log('======================================================================\n');
  process.exit(0);
}

console.log(' RESULTADO: FALLO EN EL LAYOUT DEL HISTÓRICO DE SEDE.');
console.log('======================================================================\n');
process.exit(1);
