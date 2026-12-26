/**
 * VendGuard - E2E real de la alerta sanitaria M42 (QA-1)
 *
 * Abre la aplicación servida por `php -S`, inicia sesión con las credenciales
 * reales de Coordinación, entra en «Métricas y Auditoría» →
 * «Rentabilidad y Explotación» y compara el banner sanitario con la respuesta
 * autenticada de la API real.
 *
 * El test PHP que lo invoca siembra una máquina activa en `QUARANTINE` sin
 * actividad y pasa `EXPECTED_SANITARY_COUNT` y `MACHINE_CODE`.
 *
 * Dogma Vanilla: Node ESM nativo y DevTools, sin dependencias npm.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE_URL = String(process.env.BASE_URL ?? '').replace(/\/+$/, '');
const EXPECTED_COUNT = Number(process.env.EXPECTED_SANITARY_COUNT ?? NaN);
const MACHINE_CODE = String(process.env.MACHINE_CODE ?? '');
const COORDINATOR_EMAIL = 'coordinacion@vendguard.internal';
const COORDINATOR_PASSWORD = 'Password123!';

if (BASE_URL === '' || !Number.isInteger(EXPECTED_COUNT) || MACHINE_CODE === '') {
  console.error('[FAIL] Faltan BASE_URL, EXPECTED_SANITARY_COUNT o MACHINE_CODE.');
  process.exit(1);
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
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
  console.error('[NO EJECUTABLE] No se encontró Chrome, Edge ni Chromium. Define VENDGUARD_CHROME_PATH.');
  process.exit(2);
}

if (typeof WebSocket !== 'function') {
  console.error('[NO EJECUTABLE] Node no expone `WebSocket` global (requiere Node 22+).');
  process.exit(2);
}

const profileDirectory = mkdtempSync(join(tmpdir(), 'vendguard-ueb-quarantine-e2e-'));
let browser = null;
let cdp = null;
let activeSessionId = null;

function connectDevTools(url) {
  return new Promise((resolveConnection, rejectConnection) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    const eventHandlers = new Set();
    let nextId = 1;

    socket.addEventListener('open', () => {
      resolveConnection({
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
      });
    }, { once: true });

    socket.addEventListener('error', () => {
      rejectConnection(new Error('No se pudo abrir el socket de DevTools.'));
    }, { once: true });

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
  });
}

async function evaluate(expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true
  }, activeSessionId);

  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? 'Excepción en la pestaña.');
  }

  return result.result?.value;
}

async function waitFor(expression, description, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let lastValue = null;

  while (Date.now() < deadline) {
    lastValue = await evaluate(expression);
    if (lastValue === true) {
      return true;
    }
    await sleep(100);
  }

  throw new Error(`Tiempo agotado esperando ${description}. Último valor: ${JSON.stringify(lastValue)}`);
}

try {
  browser = spawn(browserPath, [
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

  cdp = await connectDevTools(devToolsUrl);

  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  activeSessionId = sessionId;
  const send = (method, params = {}) => cdp.send(method, params, sessionId);

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: `${BASE_URL}/` });

  await waitFor(
    `document.querySelector('[data-testid="profile-view-select"]') !== null`,
    'el selector de perfil de la aplicación'
  );

  await evaluate(`(() => {
    const select = document.querySelector('[data-testid="profile-view-select"]');
    select.value = 'coordinator';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return select.value;
  })()`);

  await waitFor(
    `document.querySelector('#coord-email') !== null && document.querySelector('#coord-password') !== null`,
    'el formulario de acceso de Coordinación'
  );

  await evaluate(`(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const email = document.querySelector('#coord-email');
    const password = document.querySelector('#coord-password');
    setter.call(email, ${JSON.stringify(COORDINATOR_EMAIL)});
    email.dispatchEvent(new Event('input', { bubbles: true }));
    setter.call(password, ${JSON.stringify(COORDINATOR_PASSWORD)});
    password.dispatchEvent(new Event('input', { bubbles: true }));
    email.closest('form').requestSubmit();
    return true;
  })()`);

  await waitFor(
    `document.querySelector('[data-testid="tab-metrics"]') !== null || document.querySelector('[role="alert"]') !== null`,
    'el resultado del login real'
  );

  const loginError = await evaluate(`document.querySelector('[role="alert"]')?.textContent?.trim() ?? null`);
  if (loginError !== null) {
    throw new Error(`Login real rechazado: ${loginError}`);
  }

  await evaluate(`document.querySelector('[data-testid="tab-metrics"]').click()`);
  await waitFor(
    `document.querySelector('[data-testid="tab-unit-economics-bi"]') !== null`,
    'la pestaña de Métricas y Auditoría'
  );
  await evaluate(`document.querySelector('[data-testid="tab-unit-economics-bi"]').click()`);
  await waitFor(
    `document.querySelector('[data-testid="ueb-sanitary-banner"]') !== null`,
    'el banner sanitario de Rentabilidad y Explotación'
  );

  await waitFor(
    `(() => {
      const banner = document.querySelector('[data-testid="ueb-sanitary-banner"]');
      return banner !== null && /\\d+\\s*máquina/i.test(banner.textContent || '');
    })()`,
    'el contador sanitario del banner'
  );

  const state = await evaluate(`(() => {
    const banner = document.querySelector('[data-testid="ueb-sanitary-banner"]');
    const bannerText = banner?.textContent?.trim() ?? '';
    const match = bannerText.match(/(\\d+)\\s*máquina/i);
    const table = document.querySelector('[data-testid="ueb-machines-table"]');
    const resources = window.performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .filter((name) => name.includes('/coordinator/metrics/unit-economics') && !name.includes('/export'));

    return {
      bannerText,
      bannerCount: match === null ? null : Number(match[1]),
      machineInTable: (table?.textContent ?? '').includes(${JSON.stringify(MACHINE_CODE)}),
      uiRequestSeen: resources.length > 0
    };
  })()`);

  const apiState = await evaluate(`(async () => {
    const session = JSON.parse(localStorage.getItem('vendguard_session') || '{}');
    const response = await fetch('/api/coordinator/metrics/unit-economics', {
      headers: {
        Accept: 'application/json',
        Authorization: 'Bearer ' + session.token
      }
    });
    const payload = await response.json();
    return {
      status: response.status,
      count: payload?.data?.summary?.sanitary_alert_machines_count ?? null
    };
  })()`);

  const result = {
    ...state,
    expectedCount: EXPECTED_COUNT,
    apiStatus: apiState.status,
    apiCount: apiState.count,
    machineCode: MACHINE_CODE
  };

  console.log('VENDGUARD_E2E_RESULT=' + JSON.stringify(result));

  const passed = state.bannerCount === EXPECTED_COUNT
    && apiState.status === 200
    && apiState.count === EXPECTED_COUNT
    && state.machineInTable === false
    && state.uiRequestSeen === true;

  if (!passed) {
    console.error('[FAIL] El banner no coincide con la API real o la máquina entró en by_machine.');
    process.exitCode = 1;
  }
} catch (error) {
  console.error('[FAIL] ' + (error?.message ?? String(error)));
  process.exitCode = 1;
} finally {
  try {
    cdp?.close();
  } catch {
    // El socket ya puede estar cerrado.
  }

  if (browser !== null && browser.exitCode === null) {
    browser.kill();
    await new Promise((resolve) => browser.once('exit', resolve));
  }

  rmSync(profileDirectory, { recursive: true, force: true });
}
