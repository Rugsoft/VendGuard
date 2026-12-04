/**
 * VendGuard - Verificación real del layout de la consola de desgaste M40
 *
 * Monta `CoordinatorUsageWearSubTab` con los estilos de producción y mide, en
 * un Chromium real:
 *
 *  1. La consola a 360 x 800: documento, cinco KPIs, seis filtros, tablas y reglas.
 *  2. La ficha de máquina con componentes e historial en scrollers propios.
 *  3. La lectura manual y las acciones auditadas con motivo largo.
 *  4. El formulario de reglas por modelo.
 *  5. La misma consola a 1440 x 900 con KPIs en una fila y modal contenido.
 *
 * No usa dobles de layout: sirve los componentes reales, fija el viewport y
 * mide rectángulos. Si no hay navegador o Node 22+, sale con código 2 para que
 * el canal lo declare no ejecutable en lugar de fingir un verde.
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
const HARNESS = join(PROJECT_ROOT, 'tests', 'Support', 'usage_wear_layout_browser.html');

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

function playwrightChromiumCandidates() {
  const roots = [];
  if (process.platform === 'win32') {
    if (typeof process.env.LOCALAPPDATA === 'string' && process.env.LOCALAPPDATA !== '') {
      roots.push(join(process.env.LOCALAPPDATA, 'ms-playwright'));
    }
  } else if (process.platform === 'darwin') {
    roots.push(join(homedir(), 'Library', 'Caches', 'ms-playwright'));
  } else {
    roots.push(join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'ms-playwright'));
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
      if (typeof base !== 'string' || base === '') continue;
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
  notExecutable('No se encontró Chrome, Edge ni Chromium. Define VENDGUARD_CHROME_PATH para certificar el layout.');
}
if (typeof WebSocket !== 'function') {
  notExecutable('Este Node no expone `WebSocket` global (requiere Node 22+), necesario para hablar con DevTools.');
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

  if (url.pathname === '/usage-wear.html') {
    serveFile(response, HARNESS);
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
console.log(' VENDGUARD · Layout de la consola de desgaste M40');
console.log(` Navegador: ${browserPath}`);
console.log(' Categoría: new_engine (canal propio, fuera de la batería hermética)');
console.log('======================================================================\n');

const profileDirectory = mkdtempSync(join(tmpdir(), 'vendguard-usage-wear-layout-'));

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
    if (payload.id === undefined) return;

    const waiter = pending.get(payload.id);
    pending.delete(payload.id);
    if (waiter === undefined) return;

    if (payload.error) waiter.reject(new Error(payload.error.message ?? 'Error de DevTools.'));
    else waiter.resolve(payload.result ?? {});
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
    // La barra también se oculta por CSS en el arnés.
  }

  await send('Page.navigate', { url: `${origin}/usage-wear.html` });

  const deadline = Date.now() + 20000;
  let ready = false;
  while (Date.now() < deadline) {
    ready = await evaluate('window.__harnessReady === true');
    if (ready === true) break;
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }

  if (ready !== true) {
    const state = await evaluate('window.__harnessState ?? null');
    throw new Error(`El arnés no terminó de cargar. Estado: ${JSON.stringify(state)}`);
  }
  const state = await evaluate('window.__harnessState');
  if (state?.error) {
    throw new Error(`El arnés falló al montar: ${state.error}`);
  }

  return {
    targetId,
    evaluate,
    async close() {
      try {
        await cdp.send('Target.closeTarget', { targetId });
      } catch {
        // La pestaña ya no existe.
      }
    }
  };
}

function emitMeasurement(name, value) {
  console.log(`  [MEDICIÓN] ${name}: ${JSON.stringify(value)}`);
}

async function measureDocument(surface) {
  return surface.evaluate(`(() => {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const insideScroller = (element) => {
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
    const offenders = [...document.body.querySelectorAll('*')]
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0.5 || rect.height <= 0.5) return false;
        return rect.right > viewportWidth + 0.5 || rect.left < -0.5;
      })
      .filter((element) => !insideScroller(element))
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
    if (element === null) return { found: false };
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
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
      overflowX: getComputedStyle(element).overflowX,
      text: (element.textContent ?? '').trim().slice(0, 180),
      value: 'value' in element ? String(element.value).slice(0, 600) : null,
      disabled: 'disabled' in element ? Boolean(element.disabled) : null
    };
  })()`);
}

async function measureDialog(surface) {
  return surface.evaluate(`(() => {
    const viewportWidth = window.innerWidth;
    const modal = document.querySelector('.vg-modal-backdrop');
    if (modal === null) return { found: false, dialog: null };
    const dialog = modal.firstElementChild;
    if (dialog === null) return { found: true, dialog: null };
    const rect = dialog.getBoundingClientRect();
    return {
      found: true,
      dialog: {
        left: Number(rect.left.toFixed(1)),
        top: Number(rect.top.toFixed(1)),
        right: Number(rect.right.toFixed(1)),
        bottom: Number(rect.bottom.toFixed(1)),
        width: Number(rect.width.toFixed(1)),
        height: Number(rect.height.toFixed(1)),
        scrollWidth: dialog.scrollWidth,
        clientWidth: dialog.clientWidth,
        scrollHeight: dialog.scrollHeight,
        clientHeight: dialog.clientHeight,
        overflowX: getComputedStyle(dialog).overflowX
      },
      viewportWidth
    };
  })()`);
}

async function waitForSelector(surface, selector, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = await surface.evaluate(`document.querySelector(${JSON.stringify(selector)}) !== null`);
    if (found === true) return true;
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  return false;
}

async function scrollIntoView(surface, selector) {
  await surface.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (element) element.scrollIntoView({ block: 'center', inline: 'nearest' });
  })()`);
}

let cdp = null;

try {
  cdp = await connectDevTools(devToolsUrl);

  // ───────────────────────────────────────────────────────────────────────
  // 1. Consola a 360 x 800
  // ───────────────────────────────────────────────────────────────────────
  console.log('--- 1. Consola de desgaste a 360 x 800 ---');
  const mobile = await openSurface(cdp, { width: 360, height: 800, mobile: true });

  const mobileDocument = await measureDocument(mobile);
  emitMeasurement('documento 360', {
    viewport: [mobileDocument.viewportWidth, mobileDocument.viewportHeight],
    scroll: [mobileDocument.documentScrollWidth, mobileDocument.bodyScrollWidth],
    offenders: mobileDocument.offenders
  });
  assert(
    '1.1 El viewport es 360 x 800 y el documento no se ensancha',
    mobileDocument.viewportWidth === 360
      && mobileDocument.viewportHeight === 800
      && mobileDocument.clientWidth === 360
      && mobileDocument.documentScrollWidth <= 360
      && mobileDocument.bodyScrollWidth <= 360,
    JSON.stringify(mobileDocument)
  );
  assert('1.2 Ningún elemento visible fuera de un scroller se sale del viewport', mobileDocument.offenders.length === 0, JSON.stringify(mobileDocument.offenders));

  const root = await measureElement(mobile, '[data-testid="coordinator-usage-wear-subtab"]');
  assert(
    '1.3 La consola real está montada y cabe entre 0 y 360 px',
    root.found === true && root.left >= 0 && root.right <= 360 && root.width > 0,
    JSON.stringify(root)
  );

  const kpis = await mobile.evaluate(`(() => {
    const container = document.querySelector('[data-testid="usage-wear-kpis"]');
    if (container === null) return { count: 0, bad: [], testids: [] };
    const cards = [...container.children];
    return {
      count: cards.length,
      bad: cards.map((card) => {
        const rect = card.getBoundingClientRect();
        return { left: Number(rect.left.toFixed(1)), right: Number(rect.right.toFixed(1)) };
      }).filter((card) => card.left < -0.5 || card.right > 360.5),
      testids: cards.map((card) => card.querySelector('[data-testid]')?.getAttribute('data-testid') ?? '')
    };
  })()`);
  emitMeasurement('KPIs 360', kpis);
  assert(
    '1.4 Los cinco KPIs están presentes y contenidos',
    kpis.count === 5
      && kpis.bad.length === 0
      && kpis.testids.join('|') === 'usage-wear-kpi-monitored|usage-wear-kpi-warning|usage-wear-kpi-critical|usage-wear-kpi-no-source|usage-wear-kpi-open-orders',
    JSON.stringify(kpis)
  );

  const filterSelectors = [
    'usage-wear-filter-zone',
    'usage-wear-filter-location',
    'usage-wear-filter-model',
    'usage-wear-filter-stage',
    'usage-wear-filter-q',
    'usage-wear-filter-no-source'
  ];
  const filters = [];
  for (const testid of filterSelectors) {
    const field = await measureElement(mobile, `[data-testid="${testid}"]`);
    filters.push({ testid, ...field });
  }
  const resetFilters = await measureElement(mobile, '[data-testid="usage-wear-reset-filters"]');
  emitMeasurement('filtros 360', filters.map((field) => ({ testid: field.testid, left: field.left, right: field.right, width: field.width })));
  assert(
    '1.5 Los seis filtros y «Limpiar filtros» están montados y contenidos',
    filters.length === 6
      && filters.every((field) => field.found === true && field.left >= 0 && field.right <= 360 && field.width > 0)
      && resetFilters.found === true && resetFilters.left >= 0 && resetFilters.right <= 360,
    JSON.stringify({ filters, resetFilters })
  );

  const searchField = filters.find((field) => field.testid === 'usage-wear-filter-q');
  const searchPlaceholder = await mobile.evaluate("document.querySelector('[data-testid=\"usage-wear-filter-q\"]')?.placeholder ?? ''");
  assert(
    '1.5b El buscador ocupa una fila completa y su placeholder no se corta',
    searchField?.found === true
      && searchField.width >= 250
      && searchPlaceholder === 'Código o componente',
    JSON.stringify({ searchField, searchPlaceholder })
  );

  const machinesWrapper = await measureElement(mobile, '[data-testid="usage-wear-machines-wrapper"]');
  const machinesTable = await measureElement(mobile, '[data-testid="usage-wear-machines-table"]');
  const mobileTableLayout = await mobile.evaluate(`(() => {
    const table = document.querySelector('[data-testid="usage-wear-machines-table"]');
    const wrapper = document.querySelector('[data-testid="usage-wear-machines-wrapper"]');
    const action = table?.querySelector('[data-testid^="usage-wear-machine-detail-"]') ?? null;
    if (table === null || wrapper === null) return { found: false };
    const headers = [...table.querySelectorAll('thead th')]
      .filter((header) => getComputedStyle(header).display !== 'none')
      .map((header) => header.textContent.trim());
    const actionRect = action?.getBoundingClientRect() ?? null;
    return {
      found: true,
      headers,
      actionVisible: actionRect !== null && actionRect.left >= 0 && actionRect.right <= 360,
      actionInsideWrapper: actionRect !== null
        && actionRect.left >= wrapper.getBoundingClientRect().left
        && actionRect.right <= wrapper.getBoundingClientRect().right
    };
  })()`);
  emitMeasurement('tabla de máquinas 360', { machinesWrapper, machinesTable, mobileTableLayout });
  assert(
    '1.6 En móvil la tabla muestra tres columnas prioritarias y no tiene scroll interno',
    machinesWrapper.found === true
      && machinesWrapper.overflowX === 'visible'
      && machinesWrapper.left >= 0
      && machinesWrapper.right <= 360
      && machinesWrapper.scrollWidth <= machinesWrapper.clientWidth + 1
      && machinesTable.found === true
      && machinesTable.width <= machinesWrapper.clientWidth + 1
      && mobileTableLayout.found === true
      && mobileTableLayout.headers.join('|') === 'Máquina / Sede|Etapa máxima|Acciones'
      && mobileTableLayout.actionVisible === true
      && mobileTableLayout.actionInsideWrapper === true,
    JSON.stringify({ machinesWrapper, machinesTable, mobileTableLayout })
  );
  const machineState = await mobile.evaluate(`(() => ({
    rows: document.querySelectorAll('[data-testid="usage-wear-machines-table"] tbody tr[data-testid^="usage-wear-machine-row-"]').length,
    detailButtons: document.querySelectorAll('[data-testid^="usage-wear-machine-detail-"]').length
  }))()`);
  assert(
    '1.7 La tabla conserva las tres máquinas y sus accesos a ficha',
    machineState.rows === 3 && machineState.detailButtons === 3,
    JSON.stringify(machineState)
  );

  const rulesWrapper = await measureElement(mobile, '[data-testid="usage-wear-rules-wrapper"]');
  const ruleCreate = await measureElement(mobile, '[data-testid="usage-wear-rule-create"]');
  emitMeasurement('reglas 360', { rulesWrapper, ruleCreate });
  assert(
    '1.8 El catálogo de reglas y su alta caben en el viewport',
    rulesWrapper.found === true
      && rulesWrapper.overflowX === 'auto'
      && rulesWrapper.left >= 0
      && rulesWrapper.right <= 360
      && rulesWrapper.scrollWidth > rulesWrapper.clientWidth
      && ruleCreate.found === true
      && ruleCreate.left >= 0
      && ruleCreate.right <= 360,
    JSON.stringify({ rulesWrapper, ruleCreate })
  );

  await mobile.evaluate('window.__harness.scrollTables()');
  const scrolledDocument = await measureDocument(mobile);
  assert(
    '1.9 El desplazamiento de la tabla de reglas no ensancha el documento',
    scrolledDocument.documentScrollWidth <= 360 && scrolledDocument.bodyScrollWidth <= 360,
    JSON.stringify({ documentScrollWidth: scrolledDocument.documentScrollWidth, bodyScrollWidth: scrolledDocument.bodyScrollWidth })
  );

  // ───────────────────────────────────────────────────────────────────────
  // 2. Ficha de máquina
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 2. Ficha de máquina a 360 x 800 ---');
  await mobile.evaluate('window.__harness.openDetail()');
  const detailReady = await waitForSelector(mobile, '[data-testid="usage-wear-detail-body"]');
  assert('2.1 La ficha real se abre con datos', detailReady === true);

  const detailDialog = await measureDialog(mobile);
  emitMeasurement('ficha 360', detailDialog);
  assert(
    '2.2 El diálogo de ficha cabe en 360 px sin scroll horizontal',
    detailDialog.found === true
      && detailDialog.dialog !== null
      && detailDialog.dialog.left >= 0
      && detailDialog.dialog.right <= 360
      && detailDialog.dialog.width <= 360
      && detailDialog.dialog.scrollWidth <= detailDialog.dialog.clientWidth + 1,
    JSON.stringify(detailDialog)
  );

  const actionSelectors = ['usage-wear-reading-open', 'usage-wear-trigger', 'usage-wear-cancel'];
  const actions = [];
  for (const testid of actionSelectors) {
    actions.push({ testid, ...(await measureElement(mobile, `[data-testid="${testid}"]`)) });
  }
  emitMeasurement('acciones de ficha 360', actions);
  assert(
    '2.3 Lectura, emisión y cancelación están visibles y contenidas',
    actions.length === 3
      && actions.every((action) => action.found === true
        && action.left >= 0
        && action.right <= 360
        && action.width > 0
        && action.disabled === false),
    JSON.stringify(actions)
  );

  const detailTables = [];
  for (const testid of ['usage-wear-components-wrapper', 'usage-wear-history-wrapper']) {
    detailTables.push({ testid, ...(await measureElement(mobile, `[data-testid="${testid}"]`)) });
  }
  emitMeasurement('tablas de ficha 360', detailTables);
  assert(
    '2.4 Componentes e historial tienen scroll propio y caben en el diálogo',
    detailTables.length === 2
      && detailTables.every((wrapper) => wrapper.found === true
        && wrapper.overflowX === 'auto'
        && wrapper.left >= 0
        && wrapper.right <= 360
        && wrapper.scrollWidth > wrapper.clientWidth),
    JSON.stringify(detailTables)
  );

  const detailDocument = await measureDocument(mobile);
  assert(
    '2.5 Con la ficha abierta el documento sigue midiendo 360 px o menos',
    detailDocument.documentScrollWidth <= 360 && detailDocument.bodyScrollWidth <= 360,
    JSON.stringify({ documentScrollWidth: detailDocument.documentScrollWidth, bodyScrollWidth: detailDocument.bodyScrollWidth })
  );

  // ───────────────────────────────────────────────────────────────────────
  // 3. Lectura manual y acciones auditadas
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 3. Lectura manual y acciones auditadas a 360 x 800 ---');
  await mobile.evaluate('window.__harness.openReading()');
  const readingReady = await waitForSelector(mobile, '[data-testid="usage-wear-reading-form"]');
  assert('3.1 El formulario de lectura se abre', readingReady === true);

  const readingDialog = await measureDialog(mobile);
  emitMeasurement('lectura 360', readingDialog);
  assert(
    '3.2 El diálogo de lectura cabe en 360 px sin scroll horizontal',
    readingDialog.found === true
      && readingDialog.dialog !== null
      && readingDialog.dialog.left >= 0
      && readingDialog.dialog.right <= 360
      && readingDialog.dialog.scrollWidth <= readingDialog.dialog.clientWidth + 1,
    JSON.stringify(readingDialog)
  );

  const readingFields = [];
  for (const testid of ['usage-wear-reading-counter', 'usage-wear-reading-captured', 'usage-wear-reading-notes']) {
    readingFields.push({ testid, ...(await measureElement(mobile, `[data-testid="${testid}"]`)) });
  }
  assert(
    '3.3 Contador, captura y notas caben en el diálogo',
    readingFields.every((field) => field.found === true && field.left >= 0 && field.right <= 360 && field.width > 0),
    JSON.stringify(readingFields)
  );

  await mobile.evaluate('window.__harness.closeAll()');
  await mobile.evaluate('window.__harness.openDetail()');
  await waitForSelector(mobile, '[data-testid="usage-wear-detail-body"]');
  await mobile.evaluate('window.__harness.openVoid()');
  const voidReady = await waitForSelector(mobile, '[data-testid="usage-wear-reason-body"]');
  assert('3.4 El modal de anulación se abre', voidReady === true);

  const reasonDialog = await measureDialog(mobile);
  emitMeasurement('motivo 360', reasonDialog);
  assert(
    '3.5 El diálogo de motivo cabe en 360 px sin scroll horizontal',
    reasonDialog.found === true
      && reasonDialog.dialog !== null
      && reasonDialog.dialog.left >= 0
      && reasonDialog.dialog.right <= 360
      && reasonDialog.dialog.scrollWidth <= reasonDialog.dialog.clientWidth + 1,
    JSON.stringify(reasonDialog)
  );

  const reason = await measureElement(mobile, '[data-testid="usage-wear-reason"]');
  assert(
    '3.6 El motivo largo se conserva y el textarea no desborda',
    reason.found === true
      && reason.value !== null
      && reason.value.length > 100
      && reason.value.length <= 500
      && reason.left >= 0
      && reason.right <= 360
      && reason.scrollWidth <= reason.clientWidth + 1,
    JSON.stringify({ ...reason, value: reason.value?.length ?? null })
  );

  await scrollIntoView(mobile, '[data-testid="usage-wear-reason-confirm"]');
  const reasonConfirm = await measureElement(mobile, '[data-testid="usage-wear-reason-confirm"]');
  assert(
    '3.7 La confirmación del motivo es alcanzable con scroll vertical',
    reasonConfirm.found === true
      && reasonConfirm.disabled === false
      && reasonConfirm.left >= 0
      && reasonConfirm.right <= 360
      && reasonConfirm.top >= 0
      && reasonConfirm.bottom <= 800,
    JSON.stringify(reasonConfirm)
  );

  await mobile.evaluate('window.__harness.closeAll()');
  await mobile.evaluate('window.__harness.openDetail()');
  await waitForSelector(mobile, '[data-testid="usage-wear-detail-body"]');
  await mobile.evaluate('window.__harness.openReset()');
  await waitForSelector(mobile, '[data-testid="usage-wear-reason-body"]');
  const resetConfirm = await measureElement(mobile, '[data-testid="usage-wear-reason-confirm"]');
  assert(
    '3.8 El reseteo reutiliza el modal de motivo con su acción estable',
    resetConfirm.found === true && resetConfirm.text.length > 0 && resetConfirm.right <= 360,
    JSON.stringify(resetConfirm)
  );

  await mobile.evaluate('window.__harness.closeAll()');
  await mobile.evaluate('window.__harness.openDetail()');
  await waitForSelector(mobile, '[data-testid="usage-wear-detail-body"]');
  const cancelButton = await measureElement(mobile, '[data-testid="usage-wear-cancel"]');
  assert(
    '3.9 La cancelación de la orden abierta está disponible en la ficha',
    cancelButton.found === true && cancelButton.left >= 0 && cancelButton.right <= 360,
    JSON.stringify(cancelButton)
  );

  // ───────────────────────────────────────────────────────────────────────
  // 4. Formulario de reglas
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 4. Formulario de reglas a 360 x 800 ---');
  await mobile.evaluate('window.__harness.closeAll()');
  await mobile.evaluate('window.__harness.openRule()');
  const ruleReady = await waitForSelector(mobile, '[data-testid="usage-wear-rule-form"]');
  assert('4.1 El formulario de regla se abre', ruleReady === true);

  const ruleDialog = await measureDialog(mobile);
  emitMeasurement('regla 360', ruleDialog);
  assert(
    '4.2 El diálogo de regla cabe en 360 px sin scroll horizontal',
    ruleDialog.found === true
      && ruleDialog.dialog !== null
      && ruleDialog.dialog.left >= 0
      && ruleDialog.dialog.right <= 360
      && ruleDialog.dialog.scrollWidth <= ruleDialog.dialog.clientWidth + 1,
    JSON.stringify(ruleDialog)
  );

  const ruleFields = [];
  for (const testid of ['usage-wear-rule-model', 'usage-wear-rule-code', 'usage-wear-rule-limit', 'usage-wear-rule-threshold']) {
    ruleFields.push({ testid, ...(await measureElement(mobile, `[data-testid="${testid}"]`)) });
  }
  assert(
    '4.3 Los campos de la regla caben en el diálogo',
    ruleFields.every((field) => field.found === true && field.left >= 0 && field.right <= 360 && field.width > 0),
    JSON.stringify(ruleFields)
  );

  await mobile.evaluate('window.__harness.closeAll()');
  const mobileClosedDocument = await measureDocument(mobile);
  assert(
    '4.4 Cerrados los modales, el documento sigue midiendo 360 px o menos',
    mobileClosedDocument.documentScrollWidth <= 360 && mobileClosedDocument.bodyScrollWidth <= 360,
    JSON.stringify(mobileClosedDocument)
  );
  await mobile.close();

  // ───────────────────────────────────────────────────────────────────────
  // 5. Consola a 1440 x 900
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 5. Consola de desgaste a 1440 x 900 ---');
  const desktop = await openSurface(cdp, { width: 1440, height: 900, mobile: false });
  const desktopDocument = await measureDocument(desktop);
  emitMeasurement('documento 1440', {
    viewport: [desktopDocument.viewportWidth, desktopDocument.viewportHeight],
    scroll: [desktopDocument.documentScrollWidth, desktopDocument.bodyScrollWidth],
    offenders: desktopDocument.offenders
  });
  assert(
    '5.1 El escritorio no genera scroll horizontal',
    desktopDocument.viewportWidth === 1440
      && desktopDocument.documentScrollWidth <= 1440
      && desktopDocument.bodyScrollWidth <= 1440
      && desktopDocument.offenders.length === 0,
    JSON.stringify(desktopDocument)
  );

  const desktopRoot = await measureElement(desktop, '[data-testid="coordinator-usage-wear-subtab"]');
  assert(
    '5.2 La consola usa el ancho disponible sin desbordarse',
    desktopRoot.found === true && desktopRoot.width >= 1200 && desktopRoot.right <= 1440,
    JSON.stringify(desktopRoot)
  );

  const desktopKpis = await desktop.evaluate(`(() => {
    const container = document.querySelector('[data-testid="usage-wear-kpis"]');
    if (container === null) return { count: 0, rows: [], cards: [] };
    const cards = [...container.children].map((card) => {
      const rect = card.getBoundingClientRect();
      return { top: Number(rect.top.toFixed(1)), left: Number(rect.left.toFixed(1)), right: Number(rect.right.toFixed(1)) };
    });
    return { count: cards.length, rows: [...new Set(cards.map((card) => card.top))], cards };
  })()`);
  assert(
    '5.3 Los cinco KPIs se alinean en una fila de escritorio',
    desktopKpis.count === 5
      && desktopKpis.rows.length === 1
      && desktopKpis.cards.every((card) => card.right <= 1440),
    JSON.stringify(desktopKpis)
  );

  const desktopTable = await measureElement(desktop, '[data-testid="usage-wear-machines-table"]');
  const desktopWrapper = await measureElement(desktop, '[data-testid="usage-wear-machines-wrapper"]');
  assert(
    '5.4 La tabla de máquinas conserva su ancho mínimo y su scroller',
    desktopTable.found === true
      && desktopWrapper.found === true
      && desktopWrapper.overflowX === 'auto'
      && desktopTable.width >= 1000
      && desktopWrapper.right <= 1440,
    JSON.stringify({ desktopTable, desktopWrapper })
  );

  const desktopTableStyle = await desktop.evaluate(`(() => {
    const wrapper = document.querySelector('[data-testid="usage-wear-machines-wrapper"]');
    const table = document.querySelector('[data-testid="usage-wear-machines-table"]');
    const cell = table?.querySelector('th, td');
    if (!wrapper || !table || !cell) return { found: false };
    const cellStyle = getComputedStyle(cell);
    return {
      found: true,
      tableWidth: Number(table.getBoundingClientRect().width.toFixed(1)),
      wrapperClientWidth: wrapper.clientWidth,
      cellPaddingTop: cellStyle.paddingTop,
      cellPaddingLeft: cellStyle.paddingLeft,
      cellPaddingRight: cellStyle.paddingRight
    };
  })()`);
  assert(
    '5.5 La tabla ocupa el ancho disponible y las celdas tienen padding real',
    desktopTableStyle.found === true
      && desktopTableStyle.tableWidth >= desktopTableStyle.wrapperClientWidth - 1
      && desktopTableStyle.cellPaddingTop !== '0px'
      && desktopTableStyle.cellPaddingLeft !== '0px'
      && desktopTableStyle.cellPaddingRight !== '0px',
    JSON.stringify(desktopTableStyle)
  );

  await desktop.evaluate('window.__harness.openDetail()');
  await waitForSelector(desktop, '[data-testid="usage-wear-detail-body"]');
  const desktopDialog = await measureDialog(desktop);
  assert(
    '5.6 La ficha de escritorio se limita a 1120 px y no desborda',
    desktopDialog.found === true
      && desktopDialog.dialog !== null
      && desktopDialog.dialog.width <= 1120
      && desktopDialog.dialog.left >= 0
      && desktopDialog.dialog.right <= 1440
      && desktopDialog.dialog.scrollWidth <= desktopDialog.dialog.clientWidth + 1,
    JSON.stringify(desktopDialog)
  );

  const desktopComponentsWrapper = await measureElement(desktop, '[data-testid="usage-wear-components-wrapper"]');
  const desktopReset = await measureElement(desktop, '[data-testid="usage-wear-reset-11"]');
  assert(
    '5.6b La tabla de componentes y su acción Resetear caben sin scroll en la ficha',
    desktopComponentsWrapper.found === true
      && desktopComponentsWrapper.overflowX === 'auto'
      && desktopComponentsWrapper.scrollWidth <= desktopComponentsWrapper.clientWidth + 1
      && desktopReset.found === true
      && desktopReset.left >= desktopComponentsWrapper.left
      && desktopReset.right <= desktopComponentsWrapper.right,
    JSON.stringify({ desktopComponentsWrapper, desktopReset })
  );

  await desktop.evaluate('window.__harness.closeAll()');
  await desktop.evaluate('window.__harness.openRule()');
  await waitForSelector(desktop, '[data-testid="usage-wear-rule-form"]');
  const desktopRuleDialog = await measureDialog(desktop);
  assert(
    '5.7 El formulario de regla se limita a 560 px y no desborda',
    desktopRuleDialog.found === true
      && desktopRuleDialog.dialog !== null
      && desktopRuleDialog.dialog.width <= 560
      && desktopRuleDialog.dialog.scrollWidth <= desktopRuleDialog.dialog.clientWidth + 1,
    JSON.stringify(desktopRuleDialog)
  );

  await desktop.evaluate('window.__harness.closeAll()');
  await desktop.close();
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
  console.log(' RESULTADO: 100% EN VERDE. LAYOUT DE LA CONSOLA DE DESGASTE CERTIFICADO.');
  console.log('======================================================================\n');
  process.exit(0);
}

console.log(' RESULTADO: FALLO EN EL LAYOUT DE LA CONSOLA DE DESGASTE.');
console.log('======================================================================\n');
process.exit(1);
