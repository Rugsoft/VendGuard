/**
 * VendGuard - Verificación real del layout de la consola de retirada M41
 *
 * Monta `CoordinatorBatchRecallSubTab` con los estilos de producción y mide,
 * en un Chromium real:
 *
 *  1. La consola a 360 x 800: documento, cuatro KPIs, filtros, asistente,
 *     tabla y desplazamiento horizontal contenido.
 *  2. El detalle con máquinas y órdenes M33 en scrollers propios.
 *  3. La ejecución unificada y los modales de depuración, cierre y anulación.
 *  4. El Informe A4 consolidado sin importes.
 *  5. La misma consola a 1440 x 900 con KPIs en una fila y modales contenidos.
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
const HARNESS = join(PROJECT_ROOT, 'tests', 'Support', 'batch_recall_layout_browser.html');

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

  if (url.pathname === '/batch-recall.html') {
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
console.log(' VENDGUARD · Layout de la retirada sanitaria de lotes M41');
console.log(` Navegador: ${browserPath}`);
console.log(' Categoría: new_engine (canal propio, fuera de la batería hermética)');
console.log('======================================================================\n');

const profileDirectory = mkdtempSync(join(tmpdir(), 'vendguard-batch-recall-layout-'));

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

  await send('Page.navigate', { url: `${origin}/batch-recall.html` });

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
    const modals = [...document.querySelectorAll('.vg-modal-backdrop')]
      .filter((backdrop) => {
        const rect = backdrop.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });
    const modal = modals[modals.length - 1] ?? null;
    if (modal === null) return { found: false, dialog: null, modalCount: 0 };
    const dialog = modal.firstElementChild;
    if (dialog === null) return { found: true, dialog: null, modalCount: modals.length };
    const rect = dialog.getBoundingClientRect();
    return {
      found: true,
      modalCount: modals.length,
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

async function measureNotesField(surface) {
  return surface.evaluate(`(() => {
    const notes = document.querySelector('[data-testid="batch-recall-notes"]');
    if (notes === null) return { found: false };
    const field = notes.closest('label.batch-recall-field');
    const label = field === null ? null : field.querySelector(':scope > span');
    const title = notes.closest('section')?.querySelector('h4') ?? null;
    const rect = (element) => {
      if (element === null) return null;
      const box = element.getBoundingClientRect();
      return {
        left: Number(box.left.toFixed(1)),
        top: Number(box.top.toFixed(1)),
        right: Number(box.right.toFixed(1)),
        bottom: Number(box.bottom.toFixed(1)),
        width: Number(box.width.toFixed(1)),
        height: Number(box.height.toFixed(1))
      };
    };
    return { found: true, notes: rect(notes), field: rect(field), label: rect(label), title: rect(title) };
  })()`);
}

function notesFieldContained(measure) {
  return measure.found === true
    && measure.notes !== null
    && measure.field !== null
    && measure.label !== null
    && measure.title !== null
    && measure.notes.width >= measure.field.width - 2
    && measure.notes.left >= measure.field.left - 0.5
    && measure.notes.right <= measure.field.right + 0.5
    && measure.notes.top >= measure.label.bottom - 0.5
    && measure.notes.top >= measure.title.bottom - 0.5;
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

function dialogContained(dialog, viewportWidth) {
  return dialog.found === true
    && dialog.dialog !== null
    && dialog.dialog.left >= -0.5
    && dialog.dialog.right <= viewportWidth + 0.5
    && dialog.dialog.width <= viewportWidth
    && dialog.dialog.scrollWidth <= dialog.dialog.clientWidth + 1;
}

let cdp = null;

try {
  cdp = await connectDevTools(devToolsUrl);

  // ───────────────────────────────────────────────────────────────────────
  // 1. Consola a 360 x 800
  // ───────────────────────────────────────────────────────────────────────
  console.log('--- 1. Consola de retirada a 360 x 800 ---');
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

  const root = await measureElement(mobile, '[data-testid="coordinator-batch-recall-subtab"]');
  assert(
    '1.3 La consola real está montada y cabe entre 0 y 360 px',
    root.found === true && root.left >= 0 && root.right <= 360 && root.width > 0,
    JSON.stringify(root)
  );

  const kpis = await mobile.evaluate(`(() => {
    const container = document.querySelector('[data-testid="batch-recall-kpis"]');
    if (container === null) return { count: 0, bad: [], testids: [] };
    const cards = [...container.children];
    return {
      count: cards.length,
      bad: cards.map((card) => {
        const rect = card.getBoundingClientRect();
        return { left: Number(rect.left.toFixed(1)), right: Number(rect.right.toFixed(1)) };
      }).filter((card) => card.left < -0.5 || card.right > 360.5),
      testids: cards.map((card) => card.getAttribute('data-testid') ?? '')
    };
  })()`);
  emitMeasurement('KPIs 360', kpis);
  assert(
    '1.4 Los cuatro KPIs están presentes, son globales y están contenidos',
    kpis.count === 4
      && kpis.bad.length === 0
      && kpis.testids.join('|') === 'batch-recall-kpi-active|batch-recall-kpi-machines|batch-recall-kpi-vans|batch-recall-kpi-loss',
    JSON.stringify(kpis)
  );

  const filterSelectors = [
    'batch-recall-filter-status',
    'batch-recall-filter-search',
    'batch-recall-filter-batch',
    'batch-recall-filter-from',
    'batch-recall-filter-to',
    'batch-recall-apply-filters',
    'batch-recall-reset-filters'
  ];
  const filters = [];
  for (const testid of filterSelectors) {
    filters.push({ testid, ...(await measureElement(mobile, `[data-testid="${testid}"]`)) });
  }
  emitMeasurement('filtros 360', filters.map((field) => ({ testid: field.testid, left: field.left, right: field.right, width: field.width })));
  assert(
    '1.5 Los cinco filtros y las acciones de filtrado están montados y contenidos',
    filters.length === 7
      && filters.every((field) => field.found === true && field.left >= 0 && field.right <= 360 && field.width > 0),
    JSON.stringify(filters)
  );

  const statusFilter = await mobile.evaluate(`(() => {
    const select = document.querySelector('[data-testid="batch-recall-filter-status"]');
    if (select === null) return { found: false };
    const style = getComputedStyle(select);
    const context = document.createElement('canvas').getContext('2d');
    context.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    const labels = [...select.options].map((option) => option.textContent.trim());
    const widest = labels.reduce((max, label) => {
      const width = context.measureText(label).width;
      return width > max.width ? { label, width } : max;
    }, { label: '', width: 0 });
    return {
      found: true,
      labels,
      widest: { label: widest.label, width: Number(widest.width.toFixed(1)) },
      availableWidth: Number((select.clientWidth
        - parseFloat(style.paddingLeft)
        - parseFloat(style.paddingRight)
        - 20).toFixed(1))
    };
  })()`);
  emitMeasurement('filtro de estado 360', statusFilter);
  assert(
    '1.6 La etiqueta más larga del filtro de estado cabe en el control',
    statusFilter.found === true
      && statusFilter.widest.width <= statusFilter.availableWidth,
    JSON.stringify(statusFilter)
  );

  await mobile.evaluate('window.__harness.scrollTables()');
  const tableLayout = await mobile.evaluate(`(() => {
    const wrapper = document.querySelector('[data-testid="batch-recall-table-wrapper"]');
    const table = document.querySelector('[data-testid="batch-recall-table"]');
    if (wrapper === null || table === null) return { found: false };
    const wrapperRect = wrapper.getBoundingClientRect();
    return {
      found: true,
      wrapperOverflow: getComputedStyle(wrapper).overflowX,
      wrapperLeft: Number(wrapperRect.left.toFixed(1)),
      wrapperRight: Number(wrapperRect.right.toFixed(1)),
      wrapperClientWidth: wrapper.clientWidth,
      wrapperScrollWidth: wrapper.scrollWidth,
      wrapperScrollLeft: wrapper.scrollLeft,
      tableWidth: Number(table.getBoundingClientRect().width.toFixed(1)),
      rows: table.querySelectorAll('tbody tr[data-testid^="batch-recall-row-"]').length
    };
  })()`);
  emitMeasurement('tabla 360', tableLayout);
  assert(
    '1.7 La tabla conserva sus tres campañas y hace scroll dentro de su contenedor',
    tableLayout.found === true
      && tableLayout.wrapperOverflow === 'auto'
      && tableLayout.wrapperLeft >= 0
      && tableLayout.wrapperRight <= 360
      && tableLayout.wrapperScrollWidth > tableLayout.wrapperClientWidth
      && tableLayout.tableWidth >= 980
      && tableLayout.rows === 3,
    JSON.stringify(tableLayout)
  );

  await mobile.evaluate('window.__harness.openPreview()');
  const previewFields = [];
  for (const testid of ['batch-recall-preview-product', 'batch-recall-preview-batch', 'batch-recall-alert-reason', 'batch-recall-activate']) {
    previewFields.push({ testid, ...(await measureElement(mobile, `[data-testid="${testid}"]`)) });
  }
  const previewResult = await measureElement(mobile, '[data-testid="batch-recall-preview-result"]');
  emitMeasurement('preview 360', previewFields);
  assert(
    '1.8 El asistente de doble radar y su activación caben en el viewport',
    previewFields.every((field) => field.found === true && field.left >= 0 && field.right <= 360 && field.width > 0)
      && previewResult.found === true
      && previewResult.left >= 0
      && previewResult.right <= 360
      && previewFields.find((field) => field.testid === 'batch-recall-activate')?.disabled === false,
    JSON.stringify({ previewFields, previewResult })
  );

  const previewDocument = await measureDocument(mobile);
  assert(
    '1.9 Con el preview abierto el documento sigue midiendo 360 px o menos',
    previewDocument.documentScrollWidth <= 360 && previewDocument.bodyScrollWidth <= 360,
    JSON.stringify(previewDocument)
  );

  // ───────────────────────────────────────────────────────────────────────
  // 2. Detalle con ejecución unificada
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 2. Detalle de campaña a 360 x 800 ---');
  await mobile.evaluate('window.__harness.closeAll()');
  await mobile.evaluate('window.__harness.openDetail()');
  const detailReady = await waitForSelector(mobile, '[data-testid="batch-recall-detail-body"]');
  assert('2.1 El detalle real se abre con datos', detailReady === true);

  const detailDialog = await measureDialog(mobile);
  assert('2.2 El diálogo de detalle cabe en 360 px sin scroll horizontal', dialogContained(detailDialog, 360), JSON.stringify(detailDialog));

  const detailTables = [];
  for (const testid of ['batch-recall-machines-wrapper', 'batch-recall-vans-wrapper']) {
    detailTables.push({ testid, ...(await measureElement(mobile, `[data-testid="${testid}"]`)) });
  }
  emitMeasurement('tablas de detalle 360', detailTables);
  assert(
    '2.3 Máquinas y órdenes M33 tienen scroll propio y caben en el diálogo',
    detailTables.length === 2
      && detailTables.every((wrapper) => wrapper.found === true
        && wrapper.overflowX === 'auto'
        && wrapper.left >= 0
        && wrapper.right <= 360
        && wrapper.scrollWidth > wrapper.clientWidth),
    JSON.stringify(detailTables)
  );

  const detailRows = await mobile.evaluate(`(() => ({
    machines: document.querySelectorAll('[data-testid="batch-recall-machines-table"] tbody tr:not([style*="text-align"])').length,
    vans: document.querySelectorAll('[data-testid="batch-recall-vans-table"] tbody tr:not([style*="text-align"])').length,
    executor: document.querySelector('[data-testid="batch-recall-executor"]') !== null,
    close: document.querySelector('[data-testid="batch-recall-open-close"]') !== null,
    closeDisabled: document.querySelector('[data-testid="batch-recall-open-close"]')?.disabled ?? null,
    closeBlocked: document.querySelector('[data-testid="batch-recall-close-blocked"]') !== null,
    cancel: document.querySelector('[data-testid="batch-recall-open-cancel"]') !== null,
    vanActions: document.querySelectorAll('[data-testid^="batch-recall-execute-van-"]:not([disabled])').length,
    vanExecutorNote: document.querySelector('[data-testid="batch-recall-van-executor-note"]') !== null
  }))()`);
  emitMeasurement('filas de detalle 360', detailRows);
  assert(
    '2.4 El detalle muestra máquinas, órdenes, ejecutor y acciones de estado',
    detailRows.machines === 3 && detailRows.vans === 3 && detailRows.executor === true
      && detailRows.close === true && detailRows.closeDisabled === true
      && detailRows.closeBlocked === true && detailRows.cancel === true,
    JSON.stringify(detailRows)
  );

  const detailDocument = await measureDocument(mobile);
  assert(
    '2.5 Con el detalle abierto el documento sigue midiendo 360 px o menos',
    detailDocument.documentScrollWidth <= 360 && detailDocument.bodyScrollWidth <= 360,
    JSON.stringify(detailDocument)
  );

  assert(
    '2.6 La fila de furgoneta ofrece retirada y explica quién la ejecuta',
    detailRows.vanActions === 2 && detailRows.vanExecutorNote === true,
    JSON.stringify(detailRows)
  );

  await mobile.evaluate(`document.querySelector('[data-testid="batch-recall-execute-van-62"]').click()`);
  const coordinatorVanReady = await waitForSelector(mobile, '[data-testid="batch-recall-van-executor"]');
  const coordinatorVanText = await mobile.evaluate(`(() => {
    const dialog = [...document.querySelectorAll('.vg-modal')]
      .find((node) => node.textContent.includes('Retirada sanitaria de furgoneta'));
    return (dialog?.textContent ?? '').replace(/\\s+/g, ' ').trim();
  })()`);
  emitMeasurement('furgoneta desde detalle 360', coordinatorVanText);
  assert(
    '2.7 La acción de la fila abre el modal van con campaña, lote y ejecutor titular',
    coordinatorVanReady === true
      && coordinatorVanText.includes('RET-2026-0005 · lote LOTE-2026-11A')
      && coordinatorVanText.includes('Ejecutor: Marta Reponedora (reponedor titular).'),
    coordinatorVanText
  );
  await mobile.evaluate('window.__harness.closeAll()');

  // ───────────────────────────────────────────────────────────────────────
  // 3. Ejecución, depuración, cierre y anulación
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 3. Ejecución y modales de decisión a 360 x 800 ---');
  await mobile.evaluate('window.__harness.closeAll()');
  await mobile.evaluate('window.__harness.openExecution()');
  const executionReady = await waitForSelector(mobile, '[data-testid="batch-recall-execution-modal"]');
  assert('3.1 La ejecución unificada se abre', executionReady === true);

  const executionDialog = await measureDialog(mobile);
  const allocation = await measureElement(mobile, '[data-testid="batch-recall-allocation-units"]');
  emitMeasurement('ejecución 360', { executionDialog, allocation });
  assert(
    '3.2 La ejecución cabe en 360 px y sus unidades son alcanzables',
    dialogContained(executionDialog, 360)
      && allocation.found === true
      && allocation.left >= 0
      && allocation.right <= 360
      && allocation.width > 0,
    JSON.stringify({ executionDialog, allocation })
  );

  const notesLayout = await measureNotesField(mobile);
  emitMeasurement('notas 360', notesLayout);
  assert(
    '3.3 El textarea de notas ocupa el campo y no se solapa con etiqueta ni título',
    notesFieldContained(notesLayout),
    JSON.stringify(notesLayout)
  );

  await mobile.evaluate('window.__harness.closeAll()');
  await mobile.evaluate('window.__harness.openVanExecution()');
  await waitForSelector(mobile, '[data-testid="batch-recall-execution-modal"]');
  const vanText = await mobile.evaluate(`(() => {
    const dialog = [...document.querySelectorAll('.vg-modal')]
      .find((node) => node.textContent.includes('Retirada sanitaria de furgoneta'));
    return (dialog?.textContent ?? '').replace(/\\s+/g, ' ').trim();
  })()`);
  emitMeasurement('furgoneta 360', vanText);
  assert(
    '3.4 El modal de furgoneta muestra campaña y lote anidados',
    vanText.includes('RET-2026-0005 · lote LOTE-2026-11A')
      && vanText.includes('Furgoneta · RET-2026-0005')
      && vanText.includes('12 ud. detectadas del lote LOTE-2026-11A')
      && !vanText.includes('Campaña · lote afectado')
      && !vanText.includes('del lote .'),
    vanText
  );

  await mobile.evaluate('window.__harness.closeAll()');
  await mobile.evaluate('window.__harness.openPurge()');
  const purgeReady = await waitForSelector(mobile, '[data-testid="batch-recall-purge-reason"]');
  assert('3.5 El modal de depuración Q2=A se abre con su motivo', purgeReady === true);

  const purgeDialog = await measureDialog(mobile);
  const purgeReason = await measureElement(mobile, '[data-testid="batch-recall-purge-reason"]');
  await scrollIntoView(mobile, '[data-testid="batch-recall-purge-confirm"]');
  const purgeConfirm = await measureElement(mobile, '[data-testid="batch-recall-purge-confirm"]');
  emitMeasurement('depuración 360', { purgeDialog, purgeReason, purgeConfirm });
  assert(
    '3.6 La depuración cabe en 360 px y su confirmación es alcanzable',
    dialogContained(purgeDialog, 360)
      && purgeReason.found === true
      && purgeReason.right <= 360
      && purgeReason.value.length >= 20
      && purgeConfirm.found === true
      && purgeConfirm.left >= 0
      && purgeConfirm.right <= 360
      && purgeConfirm.top >= 0
      && purgeConfirm.bottom <= 800,
    JSON.stringify({ purgeDialog, purgeReason, purgeConfirm })
  );

  await mobile.evaluate('window.__harness.closeAll()');
  await mobile.evaluate('window.__harness.openClose()');
  await waitForSelector(mobile, '[data-testid="batch-recall-close-notes"]');
  const closeDialog = await measureDialog(mobile);
  const closeNotes = await measureElement(mobile, '[data-testid="batch-recall-close-notes"]');
  emitMeasurement('cierre 360', { closeDialog, closeNotes });
  assert(
    '3.7 El cierre cabe en 360 px y sus notas no desbordan',
    dialogContained(closeDialog, 360) && closeNotes.found === true && closeNotes.right <= 360,
    JSON.stringify({ closeDialog, closeNotes })
  );

  await mobile.evaluate('window.__harness.closeAll()');
  await mobile.evaluate('window.__harness.openCancel()');
  await waitForSelector(mobile, '[data-testid="batch-recall-cancel-reason"]');
  const cancelDialog = await measureDialog(mobile);
  const cancelReason = await measureElement(mobile, '[data-testid="batch-recall-cancel-reason"]');
  emitMeasurement('anulación 360', { cancelDialog, cancelReason });
  assert(
    '3.8 La anulación por falsa alarma cabe en 360 px y su motivo no desborda',
    dialogContained(cancelDialog, 360) && cancelReason.found === true && cancelReason.right <= 360,
    JSON.stringify({ cancelDialog, cancelReason })
  );

  // ───────────────────────────────────────────────────────────────────────
  // 4. Informe A4 consolidado
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 4. Informe A4 a 360 x 800 ---');
  await mobile.evaluate('window.__harness.closeAll()');
  await mobile.evaluate('window.__harness.openReport()');
  const reportReady = await waitForSelector(mobile, '[data-testid="batch-recall-report-sheet"]');
  assert('4.1 El Informe A4 se carga con datos', reportReady === true);

  const reportDialog = await measureDialog(mobile);
  const reportSheet = await measureElement(mobile, '[data-testid="batch-recall-report-sheet"]');
  const reportScrollers = await mobile.evaluate(`[...document.querySelectorAll('.vg-batch-recall-table-scroll')].map((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: Number(rect.left.toFixed(1)),
      right: Number(rect.right.toFixed(1)),
      overflowX: getComputedStyle(element).overflowX,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth
    };
  })`);
  emitMeasurement('informe 360', { reportDialog, reportSheet, reportScrollers });
  assert(
    '4.2 La hoja A4 cabe en 360 px sin recortes y sin importes',
    dialogContained(reportDialog, 360)
      && reportSheet.found === true
      && reportSheet.left >= 0
      && reportSheet.right <= 360
      && reportSheet.scrollWidth <= reportSheet.clientWidth + 1
      && reportScrollers.length === 3
      && reportScrollers.every((scroller) => scroller.overflowX === 'auto'
        && scroller.left >= 0
        && scroller.right <= 360)
      && !reportSheet.text.includes('€'),
    JSON.stringify({ reportDialog, reportSheet, reportScrollers })
  );

  const reportSummary = await mobile.evaluate(`(() => {
    const table = document.querySelector('[data-testid="batch-recall-report-summary"]');
    if (table === null) return { found: false };
    return {
      found: true,
      headers: [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim()),
      labels: [...table.querySelectorAll('tbody td')].map((td) => td.getAttribute('data-label')),
      scrollWidth: table.scrollWidth,
      clientWidth: table.clientWidth
    };
  })()`);
  emitMeasurement('resumen A4 360', reportSummary);
  assert(
    '4.3 El resumen A4 presenta sus cinco indicadores sin scroll horizontal',
    reportSummary.found === true
      && reportSummary.headers.length === 5
      && reportSummary.labels.length === 5
      && reportSummary.labels.every((label) => typeof label === 'string' && label !== '')
      && reportSummary.scrollWidth <= reportSummary.clientWidth + 1,
    JSON.stringify(reportSummary)
  );

  const reportMachineCode = await mobile.evaluate(`(() => {
    const cell = document.querySelector('.vg-batch-recall-code');
    if (cell === null) return { found: false };
    return {
      found: true,
      whiteSpace: getComputedStyle(cell).whiteSpace,
      text: cell.textContent.trim()
    };
  })()`);
  emitMeasurement('código de máquina A4 360', reportMachineCode);
  assert(
    '4.4 El código de máquina del A4 no se parte en varias líneas',
    reportMachineCode.found === true
      && reportMachineCode.whiteSpace === 'nowrap'
      && /^VEND-/.test(reportMachineCode.text),
    JSON.stringify(reportMachineCode)
  );

  const reportScrollHints = await mobile.evaluate(`[...document.querySelectorAll('.vg-batch-recall-scroll-hint')]
    .map((hint) => {
      const rect = hint.getBoundingClientRect();
      return {
        text: hint.textContent.trim(),
        visible: rect.width > 0 && rect.height > 0 && getComputedStyle(hint).display !== 'none'
      };
    })`);
  emitMeasurement('indicaciones de desplazamiento A4 360', reportScrollHints);
  assert(
    '4.5 Las tablas largas del A4 indican que se pueden desplazar',
    reportScrollHints.length === 2
      && reportScrollHints.every((hint) => hint.visible === true && hint.text.length > 0),
    JSON.stringify(reportScrollHints)
  );

  const mobileClosedDocument = await measureDocument(mobile);
  assert(
    '4.6 Cerrados los modales, el documento sigue midiendo 360 px o menos',
    mobileClosedDocument.documentScrollWidth <= 360 && mobileClosedDocument.bodyScrollWidth <= 360,
    JSON.stringify(mobileClosedDocument)
  );
  await mobile.close();

  // ───────────────────────────────────────────────────────────────────────
  // 5. Consola a 1440 x 900
  // ───────────────────────────────────────────────────────────────────────
  console.log('\n--- 5. Consola de retirada a 1440 x 900 ---');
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

  const desktopRoot = await measureElement(desktop, '[data-testid="coordinator-batch-recall-subtab"]');
  assert(
    '5.2 La consola usa el ancho disponible sin desbordarse',
    desktopRoot.found === true && desktopRoot.width >= 1200 && desktopRoot.right <= 1440,
    JSON.stringify(desktopRoot)
  );

  const desktopKpis = await desktop.evaluate(`(() => {
    const container = document.querySelector('[data-testid="batch-recall-kpis"]');
    if (container === null) return { count: 0, rows: [], cards: [] };
    const cards = [...container.children].map((card) => {
      const rect = card.getBoundingClientRect();
      return { top: Number(rect.top.toFixed(1)), left: Number(rect.left.toFixed(1)), right: Number(rect.right.toFixed(1)) };
    });
    return { count: cards.length, rows: [...new Set(cards.map((card) => card.top))], cards };
  })()`);
  assert(
    '5.3 Los cuatro KPIs se alinean en una fila de escritorio',
    desktopKpis.count === 4
      && desktopKpis.rows.length === 1
      && desktopKpis.cards.every((card) => card.right <= 1440),
    JSON.stringify(desktopKpis)
  );

  const desktopTable = await measureElement(desktop, '[data-testid="batch-recall-table"]');
  const desktopWrapper = await measureElement(desktop, '[data-testid="batch-recall-table-wrapper"]');
  assert(
    '5.4 La tabla ocupa el ancho disponible y conserva su scroller',
    desktopTable.found === true
      && desktopWrapper.found === true
      && desktopWrapper.overflowX === 'auto'
      && desktopTable.width >= 980
      && desktopTable.width >= desktopWrapper.clientWidth - 1
      && desktopWrapper.right <= 1440,
    JSON.stringify({ desktopTable, desktopWrapper })
  );

  await desktop.evaluate('window.__harness.openDetail()');
  await waitForSelector(desktop, '[data-testid="batch-recall-detail-body"]');
  const desktopDialog = await measureDialog(desktop);
  const desktopMachines = await measureElement(desktop, '[data-testid="batch-recall-machines-wrapper"]');
  assert(
    '5.5 El detalle de escritorio se limita a 1120 px y la tabla cabe sin scroll',
    dialogContained(desktopDialog, 1440)
      && desktopDialog.dialog.width <= 1120
      && desktopMachines.found === true
      && desktopMachines.scrollWidth <= desktopMachines.clientWidth + 1,
    JSON.stringify({ desktopDialog, desktopMachines })
  );

  await desktop.evaluate('window.__harness.closeAll()');
  await desktop.evaluate('window.__harness.openReport()');
  await waitForSelector(desktop, '[data-testid="batch-recall-report-sheet"]');
  const desktopReport = await measureDialog(desktop);
  assert(
    '5.6 El Informe A4 de escritorio se limita a 1120 px y no desborda',
    dialogContained(desktopReport, 1440)
      && desktopReport.dialog.width <= 1120,
    JSON.stringify(desktopReport)
  );

  await desktop.evaluate('window.__harness.closeAll()');
  await desktop.evaluate('window.__harness.openExecution()');
  await waitForSelector(desktop, '[data-testid="batch-recall-notes"]');
  const desktopNotesLayout = await measureNotesField(desktop);
  emitMeasurement('notas 1440', desktopNotesLayout);
  assert(
    '5.7 El textarea de notas tampoco se solapa en escritorio',
    notesFieldContained(desktopNotesLayout),
    JSON.stringify(desktopNotesLayout)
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
  console.log(' RESULTADO: 100% EN VERDE. LAYOUT DE LA RETIRADA SANITARIA CERTIFICADO.');
  console.log('======================================================================\n');
  process.exit(0);
}

console.log(' RESULTADO: FALLO EN EL LAYOUT DE LA RETIRADA SANITARIA.');
console.log('======================================================================\n');
process.exit(1);
