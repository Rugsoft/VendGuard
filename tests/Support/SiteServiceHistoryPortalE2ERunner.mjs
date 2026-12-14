/**
 * VendGuard · E2E real del portal de sede (Módulo 43, canal `new_engine`)
 *
 * Recorre la aplicación ensamblada en Chromium:
 *  1. Login real de sede con la clave DEV del banco.
 *  2. Pestaña «Histórico y Albaranes»: 5 KPI, selector de mes y filas.
 *  3. Filtros: máquina en baja, estado cancelado y búsqueda por ticket.
 *  4. Informe Mensual de SLA A4.
 *  5. «Albarán anterior» de una reapertura, con técnico y firmante enmascarados.
 *  6. Una sola petición `service-sheet` por apertura (regresión de la doble carga).
 *
 * Lo invoca `SiteServiceHistoryPortalE2ETest.php`. Sin navegador o sin Node 22+
 * sale con código 2; nunca publica un verde falso.
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.BASE_URL ?? '';
const SITE_CODE = process.env.SITE_CODE ?? '';
const SITE_KEY = process.env.SITE_KEY ?? '';
const EXPECTED_MONTH = process.env.EXPECTED_MONTH ?? '';
const TICKET_A1 = process.env.TICKET_A1 ?? '';
const TICKET_A2 = process.env.TICKET_A2 ?? '';
const MACHINE_A2 = process.env.MACHINE_A2 ?? '';
const PAGINATION_MACHINE = process.env.PAGINATION_MACHINE ?? '';
const PAGINATION_TOTAL = Number(process.env.PAGINATION_TOTAL ?? 0);
const PAGINATION_PAGES = Number(process.env.PAGINATION_PAGES ?? 0);
const PAGINATION_PAGE_SIZE = Number(process.env.PAGINATION_PAGE_SIZE ?? 0);

if (
  BASE === '' || SITE_CODE === '' || SITE_KEY === '' || EXPECTED_MONTH === ''
  || PAGINATION_MACHINE === '' || PAGINATION_TOTAL <= PAGINATION_PAGE_SIZE
  || PAGINATION_PAGES < 2 || PAGINATION_PAGE_SIZE <= 0
) {
  console.error('NO EJECUTABLE: faltan BASE_URL, SITE_CODE, SITE_KEY, EXPECTED_MONTH o el escenario de paginación.');
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findChromium() {
  const explicit = process.env.VENDGUARD_CHROME_PATH;
  if (explicit && existsSync(explicit)) return explicit;

  const roots = [];
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    roots.push(join(process.env.LOCALAPPDATA, 'ms-playwright'));
  }
  roots.push(join(homedir(), '.cache', 'ms-playwright'));

  for (const root of roots) {
    let entries = [];
    try { entries = readdirSync(root, { withFileTypes: true }); } catch { continue; }
    const revisions = entries
      .filter((entry) => entry.isDirectory() && /^chromium-\d+$/.test(entry.name))
      .sort((left, right) => right.name.localeCompare(left.name, 'en', { numeric: true }));
    for (const revision of revisions) {
      for (const candidate of [
        join(root, revision.name, 'chrome-win64', 'chrome.exe'),
        join(root, revision.name, 'chrome-win', 'chrome.exe'),
        join(root, revision.name, 'chrome-linux', 'chrome'),
        join(root, revision.name, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium')
      ]) {
        if (existsSync(candidate)) return candidate;
      }
    }
  }

  return null;
}

const browserPath = findChromium();
if (browserPath === null) {
  console.error('NO EJECUTABLE: no se encontró Chrome/Chromium. Define VENDGUARD_CHROME_PATH.');
  process.exit(2);
}
if (typeof WebSocket !== 'function') {
  console.error('NO EJECUTABLE: Node no expone WebSocket global (requiere Node 22+).');
  process.exit(2);
}

const profile = mkdtempSync(join(tmpdir(), 'shv-portal-e2e-'));
const browser = spawn(browserPath, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--disable-background-networking', '--disable-component-update',
  '--disable-sync', '--mute-audio', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });

const devtools = await new Promise((resolve, reject) => {
  let buffer = '';
  const timer = setTimeout(() => reject(new Error('Chromium no publicó DevTools en 20 s.')), 20000);
  browser.stderr.setEncoding('utf8');
  browser.stderr.on('data', (chunk) => {
    buffer += chunk;
    const match = buffer.match(/DevTools listening on (ws:\/\/[^\s]+)/);
    if (match) { clearTimeout(timer); resolve(match[1]); }
  });
  browser.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Chromium terminó con ${code}.`)); });
});

const socket = new WebSocket(devtools);
const pending = new Map();
const handlers = new Set();
let nextId = 1;
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', () => reject(new Error('No se pudo abrir DevTools.')), { once: true });
});
socket.addEventListener('message', (message) => {
  const payload = JSON.parse(String(message.data));
  if (payload.id === undefined) { for (const handler of handlers) handler(payload); return; }
  const waiter = pending.get(payload.id);
  pending.delete(payload.id);
  if (!waiter) return;
  payload.error ? waiter.reject(new Error(payload.error.message)) : waiter.resolve(payload.result ?? {});
});
const send = (method, params = {}, sessionId = null) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const tab = (method, params = {}) => send(method, params, sessionId);
const evaluate = async (expression) => {
  const result = await tab('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? 'Excepción en la página.');
  }
  return result.result?.value;
};

const consoleErrors = [];
const networkRequests = [];
handlers.add((payload) => {
  if (payload.sessionId !== sessionId) return;
  if (payload.method === 'Runtime.consoleAPICalled' && payload.params.type === 'error') {
    consoleErrors.push(payload.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' '));
  }
  if (payload.method === 'Runtime.exceptionThrown') {
    consoleErrors.push(payload.params.exceptionDetails.exception?.description ?? payload.params.exceptionDetails.text ?? 'exception');
  }
  if (payload.method === 'Network.requestWillBeSent') {
    networkRequests.push(payload.params.request.url);
  }
});

await tab('Page.enable');
await tab('Runtime.enable');
await tab('Network.enable');

const waitFor = async (expression, timeout = 20000, label = expression) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await evaluate(expression)) return true;
    await sleep(200);
  }
  throw new Error(`Timeout esperando: ${label}`);
};

const checks = [];
const check = (name, condition, detail = '') => {
  checks.push({ name, ok: condition === true, detail });
  if (condition !== true) console.log(`  [FAIL] ${name}${detail ? ` · ${detail}` : ''}`);
};

const login = async () => {
  await waitFor("document.querySelector('#site-code-input') !== null", 15000, 'formulario de sede');
  await evaluate(`(() => {
    const set = (selector, value) => {
      const element = document.querySelector(selector);
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
    };
    set('#site-code-input', ${JSON.stringify(SITE_CODE)});
    set('#access-code-input', ${JSON.stringify(SITE_KEY)});
    document.querySelector('#site-code-input').closest('form').requestSubmit();
    return true;
  })()`);
  await waitFor("document.querySelector('[data-testid=\"location-portal-tab-history\"]') !== null", 20000, 'portal autenticado');
};

const openHistory = async () => {
  await waitFor("document.querySelector('[data-testid=\"location-portal-tab-history\"]') !== null", 20000, 'pestaña histórica');
  await evaluate("document.querySelector('[data-testid=\"location-portal-tab-history\"]').click()");
  await waitFor("document.querySelector('[data-testid=\"history-month-select\"]') !== null", 20000, 'selector de mes');
  await sleep(1000);
};

const rowsText = () => evaluate(`Array.from(document.querySelectorAll('[data-testid="history-table"] tbody tr'))
  .map((row) => row.innerText.replace(/\\s+/g, ' ').trim())`);

const applyFilters = async () => {
  await evaluate("document.querySelector('[data-testid=\"history-apply-filters\"]').click()");
  await sleep(1200);
};

const resetFilters = async () => {
  await evaluate("document.querySelector('[data-testid=\"history-reset-filters\"]').click()");
  await sleep(1000);
};

try {
  await tab('Page.navigate', { url: `${BASE}/` });
  await waitFor("document.readyState === 'complete'", 20000, 'carga inicial');
  await login();
  check('login real de sede', true);

  await openHistory();

  const baseline = await evaluate(`(() => {
    const month = document.querySelector('[data-testid="history-month-select"]');
    return {
      kpis: document.querySelectorAll('article[data-testid^="history-kpi-"]').length,
      month: month ? month.value : '',
      monthOptions: month ? month.options.length : 0,
      rows: document.querySelectorAll('[data-testid="history-table"] tbody tr').length
    };
  })()`);
  check('5 KPI visibles', baseline.kpis === 5, String(baseline.kpis));
  check('mes actual seleccionado', baseline.month === EXPECTED_MONTH, JSON.stringify(baseline));
  check('selector con los 12 meses', baseline.monthOptions >= 12, String(baseline.monthOptions));

  // Filtro por máquina en baja lógica.
  const bajaOption = await evaluate(`(() => {
    const select = document.querySelector('[data-testid="history-filter-machine"]');
    const option = Array.from(select.options).find((item) => item.textContent.includes(${JSON.stringify(MACHINE_A2)}));
    if (!option) return null;
    select.value = option.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return option.textContent.trim();
  })()`);
  await applyFilters();
  let rows = await rowsText();
  check(
    'filtro de máquina en baja',
    bajaOption !== null && rows.some((row) => row.includes(TICKET_A2) && row.includes('Baja')),
    JSON.stringify({ bajaOption, rows })
  );

  await resetFilters();
  await evaluate(`(() => {
    const select = document.querySelector('[data-testid="history-filter-status"]');
    select.value = 'CANCELLED';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await applyFilters();
  rows = await rowsText();
  check(
    'filtro de estado cancelado',
    rows.some((row) => row.includes(TICKET_A2) && row.includes('No computa')),
    JSON.stringify(rows)
  );

  await resetFilters();
  await evaluate(`(() => {
    const input = document.querySelector('[data-testid="history-filter-q"]');
    input.value = '#' + ${JSON.stringify(TICKET_A1)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await applyFilters();
  rows = await rowsText();
  check(
    'búsqueda por ticket con #',
    rows.some((row) => row.includes(TICKET_A1)) && !rows.some((row) => row.includes(TICKET_A2)),
    JSON.stringify(rows)
  );

  await resetFilters();
  const paginationOption = await evaluate(`(() => {
    const select = document.querySelector('[data-testid="history-filter-machine"]');
    const option = Array.from(select.options).find((item) => item.textContent.includes(${JSON.stringify(PAGINATION_MACHINE)}));
    if (!option) return null;
    select.value = option.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return option.textContent.trim();
  })()`);
  await applyFilters();
  await waitFor("document.querySelector('[data-testid=\"history-pagination\"]') !== null", 20000, 'contador de páginas');
  await waitFor(
    `document.querySelectorAll('[data-testid="history-table"] tbody tr').length === ${PAGINATION_PAGE_SIZE}`,
    20000,
    'primera página completa'
  );
  const firstPage = await evaluate(`(() => ({
    counter: (document.querySelector('[data-testid="history-pagination"] span')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
    rows: document.querySelectorAll('[data-testid="history-table"] tbody tr').length
  }))()`);
  check(
    'paginación real: primera página y contador',
    paginationOption !== null
      && firstPage.rows === PAGINATION_PAGE_SIZE
      && firstPage.counter.includes(`Página 1 de ${PAGINATION_PAGES}`)
      && firstPage.counter.includes(`${PAGINATION_TOTAL} actuaciones`),
    JSON.stringify({ paginationOption, firstPage })
  );

  const lastPageSize = PAGINATION_TOTAL - (PAGINATION_PAGES - 1) * PAGINATION_PAGE_SIZE;
  await evaluate("document.querySelector('[data-testid=\"history-next-page\"]').click()");
  await waitFor(
    `(() => {
      const counter = document.querySelector('[data-testid="history-pagination"] span')?.textContent ?? '';
      return counter.includes('Página ${PAGINATION_PAGES} de ${PAGINATION_PAGES}')
        && document.querySelectorAll('[data-testid="history-table"] tbody tr').length === ${lastPageSize};
    })()`,
    20000,
    'segunda página y contador final'
  );
  const secondPage = await evaluate(`(() => ({
    counter: (document.querySelector('[data-testid="history-pagination"] span')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
    rows: document.querySelectorAll('[data-testid="history-table"] tbody tr').length,
    text: (document.querySelector('[data-testid="history-table"]')?.innerText ?? '')
  }))()`);
  check(
    'paginación real: segunda página y contador',
    secondPage.rows === lastPageSize
      && secondPage.counter.includes(`Página ${PAGINATION_PAGES} de ${PAGINATION_PAGES}`)
      && secondPage.counter.includes(`${PAGINATION_TOTAL} actuaciones`)
      && secondPage.text.includes(PAGINATION_MACHINE),
    JSON.stringify(secondPage)
  );

  await evaluate("document.querySelector('[data-testid=\"history-prev-page\"]').click()");
  await sleep(800);
  await resetFilters();
  await evaluate("document.querySelector('[data-testid=\"btn-monthly-sla-report\"]').click()");
  await waitFor("document.querySelector('[data-testid=\"site-monthly-sla-report-modal\"]') !== null", 20000, 'informe A4');
  await waitFor("document.querySelector('[data-testid=\"report-by-machine-table\"]') !== null", 20000, 'tabla by_machine');
  await sleep(600);
  const report = await evaluate(`(() => {
    const modal = document.querySelector('[data-testid="site-monthly-sla-report-modal"]');
    const text = modal ? modal.innerText.replace(/\\s+/g, ' ').trim() : '';
    return {
      text: text.slice(0, 500),
      byMachineRows: document.querySelectorAll('[data-testid="report-by-machine-table"] tbody tr').length,
      interventionRows: document.querySelectorAll('[data-testid="report-interventions-table"] tbody tr').length,
      activityCells: Array.from(
        document.querySelectorAll('[data-testid="report-interventions-table"] tbody tr td:nth-child(5)')
      ).map((cell) => cell.textContent.trim()),
      printButton: document.querySelector('[data-testid="report-print"]') !== null
    };
  })()`);
  const reportMonth = new Date(`${EXPECTED_MONTH}-15T12:00:00`)
    .toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
    .toLowerCase()
    .replace(' de ', ' ');
  const reportText = report.text.toLowerCase();
  check(
    'informe A4 con mes, sede y desglose',
    reportText.includes(reportMonth)
      && report.text.includes('Hospital del Mar')
      && report.byMachineRows >= 1
      && report.interventionRows >= 1
      && report.activityCells.length === report.interventionRows
      && report.activityCells.every((value) => value !== '' && value !== '—')
      && report.printButton,
    JSON.stringify(report)
  );

  // Albarán anterior de la reapertura, tras recargar.
  await evaluate("location.reload()");
  await waitFor("document.readyState === 'complete'", 20000, 'recarga');
  if (await evaluate("document.querySelector('#site-code-input') !== null")) {
    await login();
  }
  await waitFor("document.querySelector('[data-testid=\"location-portal-tab-history\"]') !== null", 20000, 'portal tras recarga');
  await evaluate(`(() => {
    const tab = Array.from(document.querySelectorAll('[data-testid^="location-portal-tab-"]'))
      .find((element) => element.textContent.includes('Máquinas'));
    if (tab) tab.click();
    return true;
  })()`);
  await sleep(1200);
  await waitFor("Array.from(document.querySelectorAll('button')).some((button) => button.textContent.includes('Albarán anterior'))", 15000, 'botón de albarán anterior');
  networkRequests.length = 0;
  await evaluate(`(() => {
    const button = Array.from(document.querySelectorAll('button'))
      .find((element) => element.textContent.includes('Albarán anterior'));
    button.click();
    return true;
  })()`);
  await waitFor("document.querySelector('[data-testid=\"service-sheet-modal\"]') !== null", 20000, 'modal de albarán');
  await waitFor("document.querySelector('[data-testid=\"service-sheet-paper\"]') !== null || document.querySelector('[data-testid=\"service-sheet-error\"]') !== null", 20000, 'albarán cargado');
  await sleep(800);
  const sheet = await evaluate(`(() => {
    const text = document.body.innerText;
    return {
      historical: (document.querySelector('[data-testid="service-sheet-historical"]')?.textContent ?? '').trim(),
      alias: /Servicio T\\u00e9cnico Oficial/.test(text),
      maskedSigner: /\\*{2,}[A-Za-z0-9]{2,4}/.test(text),
      error: (document.querySelector('[data-testid="service-sheet-error"]')?.textContent ?? '').trim()
    };
  })()`);
  const sheetRequests = networkRequests
    .filter((url) => url.includes('/api/site/incidents/') && url.includes('/service-sheet'))
    .length;

  check('albarán anterior histórico', sheet.historical.length > 0 && sheet.error === '', JSON.stringify(sheet));
  check('técnico y firmante enmascarados', sheet.alias && sheet.maskedSigner, JSON.stringify(sheet));
  check('una sola petición por apertura', sheetRequests === 1, String(sheetRequests));
  check('sin errores de consola', consoleErrors.length === 0, JSON.stringify(consoleErrors));

  const passed = (prefix) => checks.find((item) => item.name.startsWith(prefix))?.ok === true;
  const failed = checks.filter((item) => !item.ok);
  console.log('VENDGUARD_E2E_RESULT=' + JSON.stringify({
    login: true,
    kpis: baseline.kpis,
    month: baseline.month,
    monthOptions: baseline.monthOptions,
    rows: baseline.rows,
    baja: passed('filtro de máquina'),
    cancelled: passed('filtro de estado'),
    search: passed('búsqueda por ticket'),
    pagination: passed('paginación real: primera'),
    paginationSecond: passed('paginación real: segunda'),
    report: passed('informe A4'),
    previousSheet: passed('albarán anterior histórico'),
    sheetRequests,
    consoleErrors,
    checks
  }));

  process.exitCode = failed.length === 0 ? 0 : 1;
} catch (error) {
  console.log('VENDGUARD_E2E_RESULT=' + JSON.stringify({
    login: false,
    error: error instanceof Error ? error.message : String(error),
    consoleErrors,
    checks
  }));
  process.exitCode = 1;
} finally {
  socket.close();
  browser.kill();
  await sleep(400);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* perfil temporal */ }
}
