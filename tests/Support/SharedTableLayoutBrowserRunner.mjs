/**
 * VendGuard - Regresión de layout de las tablas compartidas `.vg-table`
 *
 * Monta el componente real `CoordinatorProductLoadingTab` con los estilos de
 * producción y mide, en Chromium, las tres superficies que comparten la regla:
 *
 *  1. DEX: a 1280 px la tabla de once columnas cabe sin scroll interno; a 390
 *     px el scroll pertenece solo a su contenedor.
 *  2. Carga de producto: órdenes, stock, visitas y recaudación no ensanchan el
 *     documento en ninguna de las dos anchuras.
 *  3. Planificador: sus tablas anchas tampoco ensanchan el documento y a 390 px
 *     el desplazamiento queda dentro de cada contenedor.
 *
 * El ancho útil se fija al de la consola real (1233 px a 1280 y 343 px a 390)
 * para que la medición de DEX no dependa de la barra de scroll del navegador.
 *
 * No usa dobles de layout: el componente, la hoja y las tablas son los reales.
 * Si no hay navegador o Node 22+, sale con código 2 para que el canal lo declare
 * no ejecutable en lugar de fingir un verde.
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
const HARNESS = join(PROJECT_ROOT, 'tests', 'Support', 'shared_table_layout_browser.html');

const VIEWPORTS = [
  { width: 1280, height: 800, mobile: false },
  { width: 390, height: 844, mobile: true }
];

const SECTIONS = [
  { name: 'orders', testid: 'product-loading-orders-section' },
  { name: 'stock', testid: 'product-loading-stock-section' },
  { name: 'visits', testid: 'product-loading-visits-section' },
  { name: 'cash', testid: 'product-loading-cash-section' },
  { name: 'route-planner', testid: 'product-loading-route-planner-section' },
  { name: 'dex', testid: 'product-loading-dex-section' }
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
  notExecutable('No se encontró Chrome, Edge ni Chromium. Define VENDGUARD_CHROME_PATH para medir el layout.');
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

  if (url.pathname === '/shared-tables.html') {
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
console.log(' VENDGUARD · Layout de las tablas compartidas .vg-table');
console.log(` Navegador: ${browserPath}`);
console.log(' Categoría: new_engine (canal propio, fuera de la batería hermética)');
console.log('======================================================================\n');

const profileDirectory = mkdtempSync(join(tmpdir(), 'vendguard-shared-table-layout-'));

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
    // El arnés también oculta la barra por CSS; este ajuste es opcional.
  }

  await send('Page.navigate', { url: `${origin}/shared-tables.html` });

  const deadline = Date.now() + 20000;
  let ready = false;
  while (Date.now() < deadline) {
    ready = await evaluate('window.__harnessReady === true');
    if (ready === true) break;
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }

  if (ready !== true) {
    const state = await evaluate('({ ready: window.__harnessReady, state: window.__harnessState, text: document.body.innerText.slice(0, 500) })');
    throw new Error(`El arnés no terminó de montar: ${JSON.stringify(state)}`);
  }

  const state = await evaluate('window.__harnessState');
  if (state?.error) {
    throw new Error(`El arnés montó con error: ${state.error}`);
  }

  return {
    viewport,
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

async function measure(surface, sectionTestid) {
  return surface.evaluate(`(() => {
    const root = document.documentElement;
    const section = document.querySelector('[data-testid="${sectionTestid}"]');
    if (section === null) return { found: false, tables: [] };

    const tables = [...section.querySelectorAll('.vg-table')]
      .filter((table) => table.offsetParent !== null)
      .map((table) => {
        const wrapper = table.parentElement;
        const tableRect = table.getBoundingClientRect();
        const wrapperRect = wrapper.getBoundingClientRect();
        const cell = table.querySelector('th, td');
        return {
          testid: table.getAttribute('data-testid') || '(sin testid)',
          tableWidth: Number(tableRect.width.toFixed(1)),
          tableScrollWidth: table.scrollWidth,
          tableLeft: Number(tableRect.left.toFixed(1)),
          tableRight: Number(tableRect.right.toFixed(1)),
          wrapperLeft: Number(wrapperRect.left.toFixed(1)),
          wrapperRight: Number(wrapperRect.right.toFixed(1)),
          wrapperWidth: Number(wrapperRect.width.toFixed(1)),
          wrapperClientWidth: wrapper.clientWidth,
          wrapperScrollWidth: wrapper.scrollWidth,
          wrapperOverflowX: getComputedStyle(wrapper).overflowX,
          internalScroll: wrapper.scrollWidth > wrapper.clientWidth + 1,
          cellPadding: cell === null ? null : getComputedStyle(cell).padding
        };
      });

    return {
      found: true,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      clientWidth: root.clientWidth,
      documentScrollWidth: root.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      documentOverflow: root.scrollWidth > root.clientWidth + 1 || document.body.scrollWidth > root.clientWidth + 1,
      appWidth: Number(document.querySelector('#app')?.getBoundingClientRect().width.toFixed(1) ?? 0),
      tables
    };
  })()`);
}

function formatDetails(value) {
  return JSON.stringify(value);
}

let cdp = null;

try {
  cdp = await connectDevTools(devToolsUrl);

  for (const viewport of VIEWPORTS) {
    const label = `${viewport.width} x ${viewport.height}`;
    const surface = await openSurface(cdp, viewport);

    console.log(`--- ${label} ---`);

    const expectedAppWidth = viewport.width === 1280 ? 1233 : 343;

    for (const section of SECTIONS) {
      await surface.evaluate(`window.__harness.setSection(${JSON.stringify(section.name)})`);
      const measurement = await measure(surface, section.testid);
      console.log(`  [MEDICIÓN] ${section.name} ${label}: ${formatDetails(measurement)}`);

      assert(
        `${label} · ${section.name}: la sección está montada, contiene tablas y reproduce el ancho útil de ${expectedAppWidth} px`,
        measurement.found === true
          && measurement.tables.length > 0
          && Math.abs(measurement.appWidth - expectedAppWidth) <= 0.5,
        formatDetails(measurement)
      );

      if (measurement.found !== true || measurement.tables.length === 0) {
        continue;
      }

      assert(
        `${label} · ${section.name}: el documento no se ensancha`,
        measurement.documentOverflow === false,
        formatDetails({ clientWidth: measurement.clientWidth, documentScrollWidth: measurement.documentScrollWidth, bodyScrollWidth: measurement.bodyScrollWidth })
      );

      for (const table of measurement.tables) {
        assert(
          `${label} · ${table.testid}: el contenedor queda dentro del viewport`,
          table.wrapperLeft >= -0.5 && table.wrapperRight <= measurement.clientWidth + 0.5,
          formatDetails(table)
        );
        assert(
          `${label} · ${table.testid}: el contenedor tiene scroll horizontal propio`,
          table.wrapperOverflowX === 'auto' || table.wrapperOverflowX === 'scroll',
          formatDetails(table)
        );

        if (viewport.width === 1280 && section.name === 'dex') {
          assert(
            '1280 · DEX: la tabla cabe sin scroll interno',
            table.internalScroll === false
              && table.wrapperScrollWidth <= table.wrapperClientWidth + 1
              && table.tableWidth <= table.wrapperClientWidth + 0.5,
            formatDetails(table)
          );
        }

        if (viewport.width === 390) {
          assert(
            '390 · ' + table.testid + ': el contenido desborda dentro del contenedor, no en el documento',
            table.internalScroll === true
              && table.tableWidth > table.wrapperClientWidth + 0.5
              && table.tableScrollWidth <= table.wrapperScrollWidth + 1,
            formatDetails(table)
          );
        }
      }
    }

    await surface.close();
  }
} catch (error) {
  failures++;
  console.error(`  [FAIL] ${error instanceof Error ? error.message : String(error)}`);
} finally {
  if (cdp !== null) {
    try {
      await cdp.send('Browser.close');
    } catch {
      // El navegador ya se cerró.
    }
    cdp.close();
  }
  browser.kill();
  server.close();

  try {
    rmSync(profileDirectory, { recursive: true, force: true });
  } catch {
    // El perfil temporal puede estar bloqueado en Windows; se deja al sistema.
  }
}

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);

if (failures === 0) {
  console.log(' RESULTADO: 100% EN VERDE. TABLAS COMPARTIDAS CONTENIDAS.');
  console.log('======================================================================');
  process.exit(0);
}

console.log(' RESULTADO: HAY FALLOS EN EL LAYOUT DE LAS TABLAS COMPARTIDAS.');
console.log('======================================================================');
process.exit(1);
