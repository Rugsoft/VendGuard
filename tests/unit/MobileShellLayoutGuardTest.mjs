/**
 * VendGuard - Mobile shell layout guard (MobileShellLayoutGuardTest.mjs)
 *
 * H-03 (390px technician view) showed a 205px horizontal overflow. The navbar,
 * the demo profile bar and the technician route header were inline flex rows
 * whose children could not wrap or shrink. This guard freezes the layout
 * contract that removed the overflow:
 *
 *  - The shell rows wrap and their text/action groups may shrink (`min-width: 0`).
 *  - The templates use the named classes instead of the old fixed inline rows.
 *  - On narrow screens the navbar actions take their own line.
 *  - The service-worker cache version is bumped so installed clients receive
 *    the new CSS and JavaScript.
 *
 * Dogma Vanilla: Node.js native ESM, zero external dependencies, zero network.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const PROJECT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

let assertions = 0;
let failures = 0;

function assert(description, condition, details = '') {
  assertions++;
  if (condition) {
    console.log(`  [PASS] ${description}`);
  } else {
    console.error(`  [FAIL] ${description}`);
    if (details) {
      console.error(`         Motivo: ${details}`);
    }
    failures++;
  }
}

function read(relativePath) {
  return readFileSync(join(PROJECT_ROOT, relativePath), 'utf8');
}

function declarations(source, selector) {
  const start = source.indexOf(selector);
  if (start < 0) {
    return '';
  }

  const open = source.indexOf('{', start);
  const close = source.indexOf('}', open);
  return open >= 0 && close > open ? source.slice(open + 1, close) : '';
}

const css = read('public/assets/css/styles.css');
const navbar = read('public/assets/js/components/AppNavbar.js');
const app = read('public/assets/js/app.js');
const technicianRoute = read('public/assets/js/views/TechnicianRouteView.js');
const restockerRoute = read('public/assets/js/components/RestockerRouteView.js');
const qrReportView = read('public/assets/js/views/QrReportView.js');
const refundTrackingView = read('public/assets/js/views/PublicRefundTrackingView.js');
const serviceWorker = read('public/sw.js');

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - Mobile shell layout guard');
console.log('======================================================================\n');

assert(
  '1.1 The navbar row wraps and no longer relies on a fixed 56px inline row',
  /flex-wrap:\s*wrap/.test(declarations(css, '.vg-navbar__inner'))
    && /min-height:\s*56px/.test(declarations(css, '.vg-navbar__inner'))
    && navbar.includes('class="vg-navbar__inner"')
    && !navbar.includes('height: 56px; display: flex;')
);

assert(
  '1.2 The navbar action and session groups can shrink without overflowing',
  /flex-wrap:\s*wrap/.test(declarations(css, '.vg-navbar__actions'))
    && /min-width:\s*0/.test(declarations(css, '.vg-navbar__actions'))
    && /min-width:\s*0/.test(declarations(css, '.vg-navbar__session-label'))
    && navbar.includes('class="vg-navbar__actions"')
    && navbar.includes('class="vg-navbar__session"')
);

assert(
  '1.3 The demo profile tabs wrap and truncate their own row instead of the document',
  /flex-wrap:\s*wrap/.test(declarations(css, '.vg-profile-tabs'))
    && /min-width:\s*0/.test(declarations(css, '.vg-profile-tabs'))
    && app.includes('class="vg-profile-tabs"')
    && app.includes('class="vg-profile-bar__inner"')
);

assert(
  '1.4 The credentials guide can break long demo addresses',
  /overflow-wrap:\s*anywhere/.test(declarations(css, '.vg-profile-guide'))
    && app.includes('class="vg-profile-guide"')
);

assert(
  '1.5 The technician route header and its action row wrap inside the card',
  /flex-wrap:\s*wrap/.test(declarations(css, '.vg-tech-route-header'))
    && /flex-wrap:\s*wrap/.test(declarations(css, '.vg-tech-route-actions'))
    && /min-width:\s*0/.test(declarations(css, '.vg-tech-route-actions'))
    && technicianRoute.includes('class="vg-tech-route-header"')
    && technicianRoute.includes('class="vg-tech-route-actions"')
);

const mobileCss = css.slice(css.lastIndexOf('@media (max-width: 700px)'));
assert(
  '1.6 On narrow screens the navbar actions take a full line and align left',
  /width:\s*100%/.test(declarations(mobileCss, '.vg-navbar__actions'))
    && /justify-content:\s*flex-start/.test(declarations(mobileCss, '.vg-navbar__actions'))
);

assert(
  '1.7 The demo credentials panel starts collapsed on narrow screens',
  app.includes("window.matchMedia('(min-width: 701px)').matches")
    && app.includes('showCredentialsGuide:')
);

assert(
  '1.8 Mobile profiles use one compact native selector and hide the desktop buttons',
  app.includes('class="vg-input vg-profile-tabs__select"')
    && app.includes('data-testid="profile-view-select"')
    && app.includes('aria-label="Perfil activo"')
    && /display:\s*block/.test(declarations(mobileCss, '.vg-profile-tabs__select'))
    && /display:\s*none/.test(declarations(mobileCss, '.vg-profile-tabs__buttons'))
);

assert(
  '1.13 The demo credentials panel closes when the viewport crosses below 701px',
  app.includes("query.addEventListener('change', this.handleCredentialsBreakpoint)")
    && app.includes('handleCredentialsBreakpoint(event)')
    && /if\s*\(!event\.matches\)\s*\{\s*this\.showCredentialsGuide\s*=\s*false/.test(app)
    && app.includes('beforeUnmount()')
);

assert(
  '1.14 Field views keep one logout action and one compact identity line',
  !/>\s*Salir\s*<\/button>/.test(technicianRoute)
    && !/>\s*Salir\s*<\/button>/.test(restockerRoute)
    && navbar.includes('<span>Salir</span>')
    && technicianRoute.includes('data-testid="technician-route-status"')
    && restockerRoute.includes('data-testid="restocker-operator-code"')
);

assert(
  '1.15 On narrow screens the navbar hides the duplicated field identity',
  /\.vg-navbar--field-session\s+\.vg-navbar__session\s*\{[^}]*display:\s*none/.test(mobileCss)
    && navbar.includes("'vg-navbar--field-session': isFieldSession")
);

assert(
  '1.16 On narrow screens the technician header hides the duplicate role guide',
  /\.vg-tech-route-actions\s+\[data-testid="btn-role-guide-technician"\]\s*\{[^}]*display:\s*none/.test(mobileCss)
    && technicianRoute.includes('data-testid="btn-role-guide-technician"')
);

assert(
  '1.9 The M40 filters use two columns and give the search field a full row',
  /grid-template-columns:\s*repeat\(2/.test(declarations(mobileCss, '.vg-usage-wear-filters'))
    && /grid-column:\s*1\s*\/\s*-1/.test(declarations(mobileCss, '.vg-usage-wear-filters__search'))
);

assert(
  '1.10 The M40 machine table drops its 1000px floor and keeps only priority columns',
  /min-width:\s*0\s*!important/.test(declarations(mobileCss, '[data-testid="usage-wear-machines-table"]'))
    && /table-layout:\s*fixed/.test(declarations(mobileCss, '[data-testid="usage-wear-machines-table"]'))
    && /display:\s*none/.test(declarations(mobileCss, '[data-testid="usage-wear-machines-table"] th:nth-child(2)'))
    && /display:\s*none/.test(declarations(mobileCss, '[data-testid="usage-wear-machines-table"] th:nth-child(4)'))
    && /display:\s*block/.test(declarations(mobileCss, '.vg-usage-wear-mobile-hint'))
);

assert(
  '1.11 Technician icon controls keep an accessible name and a 44px touch target',
  technicianRoute.includes('aria-label="Actualizar ruta"')
    && /min-width:\s*44px/.test(declarations(mobileCss, '.vg-tech-route-actions .vg-btn'))
    && /min-height:\s*44px/.test(declarations(mobileCss, '.vg-tech-route-actions .vg-btn'))
);

const cacheVersion = Number((serviceWorker.match(/vendguard-app-shell-v(\d+)/) || [])[1] || 0);
assert(
  '1.12 The service-worker cache is versioned after the layout change',
  cacheVersion >= 36,
  `cache version detected: ${cacheVersion}`
);

assert(
  '1.17 The site profile selector keeps its natural width on desktop and tablet',
  /width:\s*auto/.test(declarations(css, '.vg-navbar__profile-select'))
    && /flex:\s*0 1 auto/.test(declarations(css, '.vg-navbar__profile-select'))
    && /max-width:\s*220px/.test(declarations(css, '.vg-navbar__profile-select'))
    && /flex-wrap:\s*nowrap/.test(declarations(css, '.vg-navbar__site-controls')),
  declarations(css, '.vg-navbar__profile-select')
);

assert(
  '1.18 The mobile site profile selector reaches a 44px touch target and stays in one row',
  /\.vg-navbar--site-session\s+\.vg-navbar__site-controls\s*\{[^}]*flex:\s*1 1 0[^}]*flex-wrap:\s*nowrap/.test(css)
    && /\.vg-navbar--site-session\s+\.vg-navbar__profile-select\s*\{[^}]*height:\s*44px[^}]*min-height:\s*44px/.test(css),
  'mobile navbar selector rules missing'
);

assert(
  '1.19 Certificate modals use responsive classes and a screen-only stacked global table',
  css.includes('.vg-cert-modal__body')
    && css.includes('.vg-cert-table--global')
    && /@media screen and \(max-width: 640px\)\s*\{[\s\S]*?\.vg-cert-table--global thead\s*\{[^}]*display:\s*none/.test(css)
    && /\.vg-cert-table--global td\s*\{[^}]*grid-template-columns:\s*104px minmax\(0, 1fr\)/.test(css)
    && /\.vg-cert-table--items th:last-child\s*\{[^}]*width:\s*96px/.test(css),
  'responsive certificate CSS rules missing'
);

assert(
  '1.20 Tablet tabs tighten gap, padding and font so all four fit without horizontal scroll',
  /@media \(min-width: 641px\) and \(max-width: 880px\)\s*\{[\s\S]*?\.vg-location-portal-tabs\s*\{[^}]*gap:\s*4px;[\s\S]*?\.vg-location-portal-tabs\s+\.vg-btn-tab\s*\{[^}]*padding:\s*8px;[^}]*font-size:\s*13px;/.test(css),
  'tablet tabs media query missing'
);

assert(
  '1.21 Mobile site navbar gives the profile selector full-label width with compact gaps and 14px text',
  /\.vg-navbar--site-session\s+\.vg-navbar__actions\s*\{[^}]*gap:\s*8px 4px;/.test(css)
    && /\.vg-navbar--site-session\s+\.vg-navbar__site-controls\s*\{[^}]*gap:\s*4px;/.test(css)
    && /\.vg-navbar--site-session\s+\.vg-navbar__profile-select\s*\{[^}]*padding:\s*0 4px;[^}]*font-size:\s*14px;/.test(css)
    && /\.vg-navbar--site-session\s+\.vg-navbar__action-btn\s*\{[^}]*padding:\s*0 4px;/.test(css),
  'mobile profile selector density rules missing'
);

assert(
  '1.22 The four profile buttons use the shared .vg-profile-tab-btn class without inline geometry',
  (app.match(/vg-profile-tab-btn/g) || []).length === 4
    && !app.includes('height: 32px; font-size: 13px; padding: 0 12px;')
    && /height:\s*32px/.test(declarations(css, '.vg-profile-tab-btn'))
    && /font-size:\s*13px/.test(declarations(css, '.vg-profile-tab-btn'))
    && /display:\s*inline-flex/.test(declarations(css, '.vg-profile-tab-btn'))
    && /border-radius:\s*var\(--radius-interactive\)/.test(declarations(css, '.vg-profile-tab-btn')),
  'profile tab buttons or .vg-profile-tab-btn declarations missing'
);

assert(
  '1.23 The shell renders a single <main>: dynamic container is div on public views and main elsewhere',
  app.includes(`:is="(currentView === 'qr' || currentView === 'tracking') ? 'div' : 'main'"`)
    && !app.includes('<main')
    && !app.includes('</main>')
    && qrReportView.includes('<main class="vg-public-main">')
    && refundTrackingView.includes('<main class="vg-public-main">'),
  'dynamic main container or public view landmarks missing'
);

assert(
  '1.24 The flash toast exposes a live role and uses the shared .vg-btn-close control',
  app.includes(`:role="flashMessage.type === 'error' ? 'alert' : 'status'"`)
    && /class="vg-btn vg-btn-ghost vg-btn-icon vg-btn-close"/.test(app)
    && app.includes('@click="dismissFlash"'),
  'flash toast role or close control missing'
);

console.log(`\n${assertions - failures}/${assertions} assertions passed.`);
if (failures > 0) {
  process.exitCode = 1;
}
