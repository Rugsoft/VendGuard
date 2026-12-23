/**
 * VendGuard - Coordinator login shell guard (CoordinatorLoginShellGuardTest.mjs)
 *
 * H-05 showed the coordinator tabs, filters and table mounted below the login
 * card before a session existed. The authenticated block was a `v-else` of the
 * QR batch view instead of being gated by `isAuthenticated`.
 *
 * This guard freezes the template contract:
 *  - The login form is the unauthenticated branch.
 *  - The QR batch view and the dashboard only mount for an authenticated
 *    coordinator.
 *  - The coordinator shell and its sidebar live inside that authenticated branch.
 *  - The service-worker cache version is bumped so installed clients receive
 *    the corrected module.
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

const view = read('public/assets/js/views/CoordinatorDashboardView.js');
const styles = read('public/assets/css/styles.css');
const serviceWorker = read('public/sw.js');
const template = view.slice(view.indexOf('template: `'));
const loginIndex = template.indexOf('v-if="!isAuthenticated"');
const authenticatedIndex = template.indexOf('STATE B: AUTHENTICATED');
const loginBlock = loginIndex >= 0 && authenticatedIndex > loginIndex
  ? template.slice(loginIndex, authenticatedIndex)
  : '';
const tabsIndex = template.indexOf('data-testid="tab-incidents"');
const authenticatedBranch = authenticatedIndex >= 0 && tabsIndex > authenticatedIndex
  ? template.slice(authenticatedIndex, tabsIndex)
  : '';
const sidebarStart = template.indexOf('<aside');
const sidebarEnd = template.indexOf('</aside>', sidebarStart);
const sidebarTemplate = sidebarStart >= 0 && sidebarEnd > sidebarStart
  ? template.slice(sidebarStart, sidebarEnd)
  : '';
const topbarStart = template.indexOf('<header class="vg-topbar">');
const topbarEnd = template.indexOf('</header>', topbarStart);
const topbarTemplate = topbarStart >= 0 && topbarEnd > topbarStart
  ? template.slice(topbarStart, topbarEnd)
  : '';
const shellMarkup = authenticatedIndex >= 0
  ? template.slice(authenticatedIndex, template.indexOf('<!-- CONTENIDO PESTAÑA 1: TRIAJE Y AVISOS -->'))
  : '';
const countOccurrences = (needle) => template.split(needle).length - 1;

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - Coordinator login shell guard');
console.log('======================================================================\n');

assert(
  '1.1 The coordinator view declares the unauthenticated login branch',
  loginIndex >= 0 && template.includes('id="coord-email"'),
  `login index: ${loginIndex}`
);

assert(
  '1.2 The authenticated coordinator state comes after the login form',
  authenticatedIndex > loginIndex,
  `login=${loginIndex}, authenticated=${authenticatedIndex}`
);

assert(
  '1.3 The QR batch view only mounts with an authenticated coordinator',
  /<QrBatchPrintView\s+v-if="isAuthenticated && showQrBatchView"/.test(authenticatedBranch),
  authenticatedBranch.slice(0, 160)
);

assert(
  '1.4 The dashboard is gated by isAuthenticated instead of a bare v-else',
  /<div\s+v-else-if="isAuthenticated"[^>]*class="[^"]*vg-coord-shell[^"]*"/.test(authenticatedBranch)
    && !/<div\s+v-else>/.test(authenticatedBranch)
);

assert(
  '1.5 The coordinator shell and tabs live inside the authenticated branch',
  tabsIndex > authenticatedIndex && authenticatedBranch.includes('vg-coord-shell')
);

const cacheVersion = Number((serviceWorker.match(/vendguard-app-shell-v(\d+)/) || [])[1] || 0);
assert(
  '1.6 The service-worker cache is versioned after the login-shell change',
  cacheVersion >= 15,
  `cache version detected: ${cacheVersion}`
);

const groupLabels = [
  'Operaciones',
  'Preventivo y Calidad',
  'Producto y Reposición',
  'Repuestos y Taller',
  'Analítica y Control',
  'Parque y Organización'
];
const viewTestIds = [
  'tab-incidents',
  'tab-mapa-territorial',
  'tab-refunds',
  'tab-preventive',
  'tab-planogram',
  'tab-product-loading',
  'tab-repuestos',
  'tab-stock-furgonetas',
  'tab-metrics',
  'tab-analitica-repuestos',
  'tab-pareto-causas',
  'tab-fleet',
  'tab-admin',
  'tab-absences'
];

assert(
  '1.7 The sidebar exposes the fixed Triaje anchor, six groups and all 13 unique views',
  sidebarStart >= 0
    && sidebarTemplate.includes('id="coord-sidebar"')
    && sidebarTemplate.includes('data-testid="tab-incidents"')
    && groupLabels.every((label) => sidebarTemplate.includes(label))
    && viewTestIds.every((id) => sidebarTemplate.includes(`data-testid="${id}"`)),
  `sidebar length: ${sidebarTemplate.length}`
);

assert(
  '1.8 The topbar hosts menu trigger, breadcrumbs, search, actions, SLA pill, notifications and demo controls',
  topbarStart >= 0
    && topbarTemplate.includes('ref="mobileMenuTrigger"')
    && topbarTemplate.includes('aria-controls="coord-sidebar"')
    && topbarTemplate.includes('aria-expanded')
    && topbarTemplate.includes('Panel principal')
    && topbarTemplate.includes('activeTabLabel')
    && topbarTemplate.includes('v-model="filterSearch"')
    && topbarTemplate.includes('data-testid="btn-batch-print"')
    && topbarTemplate.includes('data-testid="btn-refresh-incidents"')
    && topbarTemplate.includes('Actualizar')
    && topbarTemplate.includes('vg-topbar__sla-pill')
    && topbarTemplate.includes('filterBySlaBreach')
    && topbarTemplate.includes('data-testid="open-notification-center"')
    && topbarTemplate.includes('data-testid="notification-failure-badge"')
    && topbarTemplate.includes('data-testid="profile-view-select"')
    && topbarTemplate.includes('data-testid="profile-credentials-toggle"')
);

assert(
  '1.9 Search, batch print and refresh are unique and live only in the topbar',
  countOccurrences('v-model="filterSearch"') === 1
    && topbarTemplate.includes('v-model="filterSearch"')
    && countOccurrences('data-testid="btn-batch-print"') === 1
    && topbarTemplate.includes('data-testid="btn-batch-print"')
    && countOccurrences('data-testid="btn-refresh-incidents"') === 1
    && topbarTemplate.includes('data-testid="btn-refresh-incidents"')
    && countOccurrences('data-testid="tab-incidents"') === 1
);

assert(
  '1.10 The collapsible demo credentials guide renders only when its prop is active',
  template.includes('v-if="showCredentialsGuide"')
    && template.includes('id="coord-credentials-guide"')
    && template.includes('coordinacion@vendguard.internal')
);

assert(
  '1.11 Shell state, Escape handling, focus return and app.js contract exist',
  view.includes('sidebarCollapsed:')
    && view.includes('mobileDrawerOpen:')
    && view.includes("event.key === 'Escape'")
    && view.includes('window.addEventListener')
    && view.includes('removeEventListener')
    && view.includes('$refs.mobileMenuTrigger')
    && view.includes('$refs.mainHeading')
    && template.includes('ref="mobileMenuTrigger"')
    && template.includes('ref="mainHeading"')
    && view.includes("'switch-view'")
    && view.includes("'toggle-credentials'")
    && view.includes("'logout'")
    && view.includes('currentView:')
    && view.includes('showCredentialsGuide:')
);

assert(
  '1.12 The sidebar footer exposes user, role guide, logout and desktop collapse',
  sidebarTemplate.includes('vg-sidebar__footer')
    && sidebarTemplate.includes('currentUser')
    && sidebarTemplate.includes('data-testid="btn-role-guide-coordinator"')
    && sidebarTemplate.includes('handleLogout')
    && sidebarTemplate.includes('Cerrar sesión')
    && template.includes('@click="toggleSidebar"')
);

assert(
  '1.14 The sidebar compacts its navigation, fits the brand and shows a scroll hint on short viewports',
  sidebarTemplate.includes('vg-sidebar__nav-wrap')
    && sidebarTemplate.includes('vg-sidebar__footer-text')
    && sidebarTemplate.includes('vg-sidebar__footer-name')
    && !sidebarTemplate.includes('style="padding: 4px 6px; font-size: 12px;')
    && styles.includes('.vg-sidebar__nav-wrap::after')
    && styles.includes('@media (max-height: 820px)')
    && styles.includes('scrollbar-width: thin')
    && /@media \(min-width: 1024px\)[\s\S]*?\.vg-btn\.vg-sidebar-item\s*\{[^}]*min-height:\s*32px/.test(styles)
    && /\.vg-sidebar__brand\s*\{[^}]*gap:\s*var\(--spacing-xs\)[^}]*padding:\s*0 var\(--spacing-sm\)/.test(styles)
);

const metrics = read('public/assets/js/views/CoordinatorMetricsView.js');
const metricsTabButtons = (metrics.match(/@click="activeSubTab = '/g) || []).length;
assert(
  '1.13 CoordinatorMetricsView removes duplicated cause-pareto and keeps seven clean tabs',
  !metrics.includes('cause-pareto')
    && !metrics.includes('CoordinatorRootCauseParetoTab')
    && metricsTabButtons === 7
    && metrics.includes('data-testid="tab-work-hours"')
    && metrics.includes('data-testid="tab-restocking-bi"')
    && metrics.includes('data-testid="tab-unit-economics-bi"')
    && !/\p{Extended_Pictographic}/u.test(metrics)
    && !/#[0-9a-fA-F]{3,8}\b/.test(metrics),
  `tab buttons: ${metricsTabButtons}`
);

assert(
  '1.16 The mobile subtab bars scroll horizontally and keep the first table in the first viewport',
  template.includes('vg-subtabs-card')
    && template.includes('vg-subtabs-scroll')
    && template.includes('vg-subtabs-label')
    && template.includes('vg-subtabs-note')
    && metrics.includes('vg-subtabs-scroll')
    && styles.includes('.vg-subtabs-scroll')
    && styles.includes('.vg-preventive-orders-tab > .vg-card')
    && /@media \(max-width: 1023px\)[\s\S]*?\.vg-subtabs-scroll\s*\{[^}]*overflow-x:\s*auto/.test(styles)
);

const preventiveStart = template.indexOf('vg-preventive-management-container');
const preventiveEnd = template.indexOf('<!-- CONTENIDO PESTAÑA 3: ADMINISTRACIÓN INTEGRAL');
const preventiveBlock = preventiveStart >= 0 && preventiveEnd > preventiveStart
  ? template.slice(preventiveStart, preventiveEnd)
  : '';
const adminStart = template.indexOf('vg-admin-management-container');
const adminEnd = template.indexOf('<!-- CONTENIDO PESTAÑA: REPUESTOS');
const adminBlock = adminStart >= 0 && adminEnd > adminStart
  ? template.slice(adminStart, adminEnd)
  : '';
const spareStart = template.indexOf('v-else-if="activeTab === \'repuestos\'"');
const spareEnd = template.indexOf('<!-- CONTENIDO PESTAÑA: ANALÍTICA Y PREDICCIÓN DE REPUESTOS', spareStart);
const spareBlock = spareStart >= 0 && spareEnd > spareStart
  ? template.slice(spareStart, spareEnd)
  : '';

assert(
  '1.14 Preventive, Admin and Spare Parts sub-bars are emoji-free and keep their test ids',
  preventiveBlock.length > 0
    && adminBlock.length > 0
    && spareBlock.length > 0
    && ![preventiveBlock, adminBlock, spareBlock].some((block) => /\p{Extended_Pictographic}/u.test(block))
    && preventiveBlock.includes('data-testid="subtab-preventive-dashboard"')
    && adminBlock.includes('data-testid="subtab-locations"')
    && spareBlock.includes('data-testid="subtab-spare-parts-catalog"')
);

assert(
  '1.15 The new authenticated shell markup has no emojis or hardcoded hex literals',
  shellMarkup.length > 0
    && !/\p{Extended_Pictographic}/u.test(shellMarkup)
    && !/#[0-9a-fA-F]{3,8}\b/.test(shellMarkup),
  `shell markup length: ${shellMarkup.length}`
);

const machinesSrc = readFileSync(
  new URL('../../public/assets/js/components/AdminMachinesTab.js', import.meta.url),
  'utf8'
);
const usersSrc = readFileSync(
  new URL('../../public/assets/js/components/AdminUsersTab.js', import.meta.url),
  'utf8'
);
const locationsSrc = readFileSync(
  new URL('../../public/assets/js/components/AdminLocationsTab.js', import.meta.url),
  'utf8'
);
const ordersSrc = readFileSync(
  new URL('../../public/assets/js/components/CoordinatorPreventiveOrdersTab.js', import.meta.url),
  'utf8'
);
assert(
  '1.17 Mobile drawer fits the full brand and mobile search inputs use concise placeholders',
  /@media \(max-width: 1023px\)[\s\S]*?\.vg-sidebar\s*\{[^}]*width:\s*290px;/.test(styles)
    && machinesSrc.includes('placeholder="Buscar máquina o sede..."')
    && usersSrc.includes('placeholder="Buscar nombre, correo o tel..."')
    && locationsSrc.includes('placeholder="Buscar sede o dirección..."')
    && ordersSrc.includes('placeholder="Buscar código, modelo o sede..."')
);

assert(
  '1.18 El login de Coordinación usa <h1> visible para «Panel de Coordinación» (H-50-QA-04)',
  /<h1 style="font-family: var\(--font-display, 'DM Sans', sans-serif\); font-size: 22px; font-weight: 700; color: var\(--color-ink\); margin: 0;">\s*Panel de Coordinación\s*<\/h1>/.test(template)
    && !/<h2[^>]*>\s*Panel de Coordinación\s*<\/h2>/.test(template)
);

assert(
  '1.19 H-50-QA-07: el login de Coordinación usa campos y botón táctiles y campos a 16px en móvil',
  loginBlock.includes('class="vg-coord-login"')
    && loginBlock.includes('id="coord-email"')
    && loginBlock.includes('id="coord-password"')
    && /class="[^"]*vg-coord-login__submit[^"]*"/.test(loginBlock)
    && /\.vg-coord-login\s+\.vg-input\s*\{[^}]*min-height:\s*44px;/.test(styles)
    && /\.vg-coord-login\s+\.vg-coord-login__submit\s*\{[^}]*min-height:\s*44px;/.test(styles)
    && /@media\s*\(max-width:\s*767px\)\s*\{[\s\S]*?\.vg-coord-login\s+\.vg-input\s*\{[^}]*font-size:\s*16px;/.test(styles),
  loginBlock.slice(0, 220)
);

assert(
  '1.20 H-50-QA-08: el cajón móvil es enfocable, recibe el foco al abrir y atrapa Tab / Shift+Tab',
  /<aside\s+id="coord-sidebar"[^>]*ref="sidebarDrawer"[^>]*tabindex="-1"/.test(sidebarTemplate)
    && view.includes('getDrawerFocusableElements()')
    && view.includes('focusDrawerPanel()')
    && /event\.key !== 'Tab'/.test(view)
    && view.includes('event.shiftKey && active === first')
    && view.includes('!event.shiftKey && active === last')
    && view.includes('this.focusDrawerPanel();'),
  sidebarTemplate.slice(0, 260)
);

const tokensCss = read('public/assets/css/design-tokens.css');
const sidebarHoverBody = (styles.match(/\.vg-btn\.vg-sidebar-item:hover:not\(:disabled\)\s*\{([^}]*)\}/) || [])[1] || '';
const sidebarActiveBody = (styles.match(/\.vg-btn\.vg-sidebar-item\.is-active,[^{]*\{([^}]*)\}/) || [])[1] || '';
const prmStart = tokensCss.indexOf('@media (prefers-reduced-motion: reduce)');
const prmBlockSource = prmStart >= 0 ? tokensCss.slice(prmStart) : '';
assert(
  '1.21 H-50-QA-11: sidebar hover differs from active and reduced-motion neutralizes profile controls',
  /background-color:\s*var\(--color-primary-subtle\)/.test(sidebarHoverBody)
    && /border-color:\s*var\(--color-info-border\)/.test(sidebarHoverBody)
    && /background-color:\s*var\(--color-sidebar-active\)/.test(sidebarActiveBody)
    && /border-color:\s*var\(--color-primary\)/.test(sidebarActiveBody)
    && prmBlockSource.includes('.vg-profile-tabs__select')
    && prmBlockSource.includes('.vg-profile-tab-btn')
    && /\.vg-profile-tabs__select,\s*\.vg-profile-tab-btn,[\s\S]*?transition:\s*none\s*!important/.test(prmBlockSource),
  `hover=${sidebarHoverBody.trim().slice(0, 120)} · active=${sidebarActiveBody.trim().slice(0, 120)}`
);

console.log(`\n${assertions - failures}/${assertions} assertions passed.`);
if (failures > 0) {
  process.exitCode = 1;
}
