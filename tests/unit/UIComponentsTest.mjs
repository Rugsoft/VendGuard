/**
 * VendGuard - UI Components Test Suite (T-33)
 * 
 * Verifies:
 * 1. IncidentBadge renders semantic colors for urgencies and lifecycle statuses.
 * 2. IncidentBadge applies 4px interactive border-radius.
 * 3. ModalDialog conforms to WAI-ARIA (role="dialog", aria-modal="true", aria-labelledby).
 * 4. ModalDialog applies 8px card border-radius and respects sizes (sm, md, lg).
 * 5. AppNavbar renders brand identity and contextual session badges.
 * 6. AppNavbar handles logout action, wipes store session and emits 'logout'.
 */

// Mock localStorage for headless Node environment
const storageMock = (() => {
  let store = {};
  return {
    getItem: (key) => store[key] || null,
    setItem: (key, val) => { store[key] = String(val); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { store = {}; }
  };
})();
globalThis.localStorage = storageMock;

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Import component modules and store
import { IncidentBadge } from '../../public/assets/js/components/IncidentBadge.js';
import { ModalDialog } from '../../public/assets/js/components/ModalDialog.js';
import { VgIcon } from '../../public/assets/js/components/VgIcon.js';
import { AppNavbar } from '../../public/assets/js/components/AppNavbar.js';
import { store, state, setInternalSession, setSiteSession, clearSession } from '../../public/assets/js/store.js';

let assertions = 0;
let failures = 0;

function assert(description, condition, details = '') {
  assertions++;
  if (condition) {
    console.log(`  [PASS] ${description}`);
  } else {
    console.error(`  [FAIL] ${description}`);
    if (details) {
      console.error(`         Reason: ${details}`);
    }
    failures++;
  }
}

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - UI Components (T-33)');
console.log('======================================================================\n');

// ---------------------------------------------------------------------
// TEST GROUP 1: IncidentBadge Semantic Colors & Rounding
// ---------------------------------------------------------------------
console.log('--- Group 1: IncidentBadge Semantic Colors and 6px Radius ---');

// Helper to evaluate badge computed properties
function evalBadge(props) {
  const instance = {
    value: props.value,
    type: props.type || 'auto',
    size: props.size || 'md',
    customLabel: props.customLabel || null
  };
  const normalizedKey = IncidentBadge.computed.normalizedKey.call(instance);
  const resolvedConfig = IncidentBadge.computed.resolvedConfig.call({ ...instance, normalizedKey });
  const displayLabel = IncidentBadge.computed.displayLabel.call({ ...instance, resolvedConfig });
  const badgeStyle = IncidentBadge.computed.badgeStyle.call({ ...instance, resolvedConfig, normalizedKey });
  const dotColor = IncidentBadge.computed.dotColor.call({ ...instance, resolvedConfig });

  return { normalizedKey, resolvedConfig, displayLabel, badgeStyle, dotColor };
}

// 1.1: CRITICAL Urgency
const criticalBadge = evalBadge({ value: 'CRITICAL', type: 'urgency' });
assert('1.1 CRITICAL urgency resolves to label "Crítica"', criticalBadge.displayLabel === 'Crítica');
assert('1.2 CRITICAL urgency uses the Estudio Cálido error background token (--color-error-bg)', criticalBadge.resolvedConfig.bg === 'var(--color-error-bg)');
assert('1.3 CRITICAL urgency uses the Estudio Cálido error text token (--color-error-text)', criticalBadge.resolvedConfig.color === 'var(--color-error-text)');
assert('1.4 Badge enforces the 6px badge border-radius (--radius-badge)', criticalBadge.badgeStyle.borderRadius.includes('var(--radius-badge') && criticalBadge.badgeStyle.borderRadius.includes('6px'));

// 1.5: Bilingual Spanish input: 'CRÍTICA'
const criticaBadge = evalBadge({ value: 'CRÍTICA' });
assert('1.5 Spanish value "CRÍTICA" auto-resolves with same error text token', criticaBadge.resolvedConfig.color === 'var(--color-error-text)');

// 1.6: HIGH Urgency
const highBadge = evalBadge({ value: 'HIGH', type: 'urgency' });
assert('1.6 HIGH urgency resolves to label "Alta"', highBadge.displayLabel === 'Alta');
assert('1.7 HIGH urgency uses the warm arena background token (--color-urgency-high-bg)', highBadge.resolvedConfig.bg === 'var(--color-urgency-high-bg)');

// 1.8: MEDIUM Urgency
const mediumBadge = evalBadge({ value: 'MEDIUM', type: 'urgency' });
assert('1.8 MEDIUM urgency resolves to label "Media"', mediumBadge.displayLabel === 'Media');
assert('1.9 MEDIUM urgency uses the mist blue background token (--color-urgency-medium-bg)', mediumBadge.resolvedConfig.bg === 'var(--color-urgency-medium-bg)');

// 1.10: LOW Urgency
const lowBadge = evalBadge({ value: 'LOW', type: 'urgency' });
assert('1.10 LOW urgency resolves to label "Baja"', lowBadge.displayLabel === 'Baja');
assert('1.11 LOW urgency uses the sage background token (--color-urgency-low-bg)', lowBadge.resolvedConfig.bg === 'var(--color-urgency-low-bg)');

// 1.12: Lifecycle Statuses
const inProgressBadge = evalBadge({ value: 'EN_CURSO', type: 'status' });
assert('1.12 EN_CURSO status resolves to "En curso"', inProgressBadge.displayLabel === 'En curso');

const resolvedBadge = evalBadge({ value: 'RESOLVED', type: 'status' });
assert('1.13 RESOLVED status resolves to "Resuelta (Garantía)"', resolvedBadge.displayLabel === 'Resuelta (Garantía)');
assert('1.14 RESOLVED status uses the sage background token (--color-success-bg)', resolvedBadge.resolvedConfig.bg === 'var(--color-success-bg)');

const pendingPartsBadge = evalBadge({ value: 'PENDING_PARTS' });
assert('1.15 PENDING_PARTS status auto-detected and resolves to "Pendiente repuesto"', pendingPartsBadge.displayLabel === 'Pendiente repuesto');

const cancelledBadge = evalBadge({ value: 'CANCELLED' });
assert('1.16 CANCELLED badge applies line-through decoration', cancelledBadge.badgeStyle.textDecoration === 'line-through');

// 1.17: Size variant
const smallBadge = evalBadge({ value: 'CRITICAL', size: 'sm' });
assert('1.17 Size sm reduces font size to 11px', smallBadge.badgeStyle.fontSize === '11px');

// ---------------------------------------------------------------------
// TEST GROUP 2: ModalDialog Accessibility & 8px Radius
// ---------------------------------------------------------------------
console.log('\n--- Group 2: ModalDialog WAI-ARIA Accessibility and 8px Radius ---');

assert('2.1 ModalDialog defines name "ModalDialog"', ModalDialog.name === 'ModalDialog');
assert('2.2 ModalDialog template contains role="dialog"', ModalDialog.template.includes('role="dialog"'));
assert('2.3 ModalDialog template contains aria-modal="true"', ModalDialog.template.includes('aria-modal="true"'));
assert('2.4 ModalDialog template binds :aria-labelledby', ModalDialog.template.includes(':aria-labelledby="titleId"'));
assert('2.5 ModalDialog template applies 8px card border-radius', ModalDialog.template.includes('border-radius: var(--radius-card)'));
assert('2.5b ModalDialog template uses tokens without hex fallbacks',
  !/#[0-9a-fA-F]{3,8}\b/.test(ModalDialog.template)
    && ModalDialog.template.includes('var(--color-surface-card)')
    && ModalDialog.template.includes('var(--color-hairline)')
    && ModalDialog.template.includes('var(--color-ink)')
    && ModalDialog.template.includes('var(--color-ink-muted)')
    && ModalDialog.template.includes('var(--color-slate)')
    && ModalDialog.template.includes('var(--color-canvas)'));

// Helper to evaluate ModalDialog computed properties
function evalModal(size) {
  return ModalDialog.computed.maxWidthPx.call({ size });
}

assert('2.6 Size "sm" sets max-width to 420px', evalModal('sm') === '420px');
assert('2.7 Size "md" sets max-width to 560px', evalModal('md') === '560px');
assert('2.8 Sizes "lg" (720px) and "xl" (1120px) set their max-width', evalModal('lg') === '720px' && evalModal('xl') === '1120px');

// Close and Keyboard handling
let emittedEvents = [];
const mockModalInstance = {
  modelValue: true,
  closeOnBackdrop: true,
  $emit: (evt, val) => { emittedEvents.push({ evt, val }); },
  close() { ModalDialog.methods.close.call(this); }
};

ModalDialog.methods.close.call(mockModalInstance);
assert('2.9 close() emits update:modelValue with false', emittedEvents.some(e => e.evt === 'update:modelValue' && e.val === false));
assert('2.10 close() emits close event', emittedEvents.some(e => e.evt === 'close'));

emittedEvents = [];
ModalDialog.methods.handleKeyDown.call(mockModalInstance, { key: 'Escape' });
assert('2.11 Pressing Escape key triggers close()', emittedEvents.some(e => e.evt === 'close'));

emittedEvents = [];
ModalDialog.methods.handleKeyDown.call(mockModalInstance, { key: 'Enter' });
assert('2.12 Pressing non-Escape key does not trigger close()', emittedEvents.length === 0);

// Focus lifecycle and focus trap
const originalDocument = globalThis.document;
const originalWindow = globalThis.window;
const focusCalls = [];
let keydownListener = null;
const triggerFocus = { focus: () => focusCalls.push('trigger') };
const closeFocus = { focus: () => focusCalls.push('close') };
const fieldFocus = { focus: () => focusCalls.push('field') };
const modalRoot = {
  querySelectorAll: () => [closeFocus, fieldFocus],
  contains: (element) => element === closeFocus || element === fieldFocus,
  focus: () => focusCalls.push('dialog')
};
globalThis.document = { body: { style: {} }, activeElement: triggerFocus };
globalThis.window = {
  addEventListener: (type, handler) => { if (type === 'keydown') keydownListener = handler; },
  removeEventListener: (type, handler) => { if (type === 'keydown' && keydownListener === handler) keydownListener = null; }
};
const focusModal = {
  modelValue: true,
  $refs: { modalDialog: modalRoot },
  $nextTick: (callback) => callback(),
  $emit: (name, value) => focusCalls.push(`${name}:${value}`),
  ...ModalDialog.methods
};

ModalDialog.watch.modelValue.handler.call(focusModal, true);
assert(
  '2.13 Opening stores the trigger and focuses the first control',
  focusModal.previousFocus === triggerFocus && focusCalls[0] === 'close' && typeof keydownListener === 'function'
);

let prevented = 0;
globalThis.document.activeElement = fieldFocus;
focusModal.handleKeyDown({ key: 'Tab', shiftKey: false, preventDefault: () => { prevented++; } });
assert('2.14 Tab from the last control wraps to the first', prevented === 1 && focusCalls.at(-1) === 'close');

globalThis.document.activeElement = closeFocus;
focusModal.handleKeyDown({ key: 'Tab', shiftKey: true, preventDefault: () => { prevented++; } });
assert('2.15 Shift+Tab from the first control wraps to the last', prevented === 2 && focusCalls.at(-1) === 'field');

ModalDialog.watch.modelValue.handler.call(focusModal, false);
assert(
  '2.16 Closing restores the trigger and removes the listener',
  focusCalls.at(-1) === 'trigger' && focusModal.previousFocus === null && keydownListener === null
);

if (originalDocument === undefined) delete globalThis.document;
else globalThis.document = originalDocument;
if (originalWindow === undefined) delete globalThis.window;
else globalThis.window = originalWindow;

// ---------------------------------------------------------------------
// TEST GROUP 3: AppNavbar Brand, Context Badges & Logout
// ---------------------------------------------------------------------
console.log('\n--- Group 3: AppNavbar Brand, Session Badges & Logout ---');

assert('3.1 AppNavbar defines name "AppNavbar"', AppNavbar.name === 'AppNavbar');
assert('3.2 AppNavbar template uses DM Sans display typography for brand logo', AppNavbar.template.includes("'DM Sans'"));
assert('3.3 AppNavbar template consumes primary token var(--color-primary) and drops #2560ff',
  AppNavbar.template.includes('var(--color-primary') && !AppNavbar.template.includes('#2560ff'));
assert('3.4 AppNavbar template contains loading progress indicator', AppNavbar.template.includes('vg-progress-animation'));

// 3.5: Navbar without authentication
clearSession();
const unauthNavbar = {
  isAuthenticated: AppNavbar.computed.isAuthenticated(),
  isSiteSession: AppNavbar.computed.isSiteSession(),
  user: AppNavbar.computed.user(),
  location: AppNavbar.computed.location(),
  isLoading: AppNavbar.computed.isLoading()
};
assert('3.5 AppNavbar reflects unauthenticated state', unauthNavbar.isAuthenticated === false);

// 3.6: Navbar with Location Session
setSiteSession({ site_code: 'SEDE-BCN-01', name: 'Hospital del Mar' }, 'site_token_test');
const siteNavbar = {
  isAuthenticated: AppNavbar.computed.isAuthenticated(),
  isSiteSession: AppNavbar.computed.isSiteSession(),
  location: AppNavbar.computed.location()
};
assert('3.6 AppNavbar reflects site session', siteNavbar.isAuthenticated === true && siteNavbar.isSiteSession === true);
assert('3.7 Location data exposes site_code "SEDE-BCN-01"', siteNavbar.location?.site_code === 'SEDE-BCN-01');

// 3.8: Navbar with Internal User Session (Coordinator)
setInternalSession({ id: 1, name: 'Laura Coordinación', email: 'laura@vendguard.internal', role: 'COORDINATOR' }, 'auth_token_coord');
const coordNavbar = {
  isAuthenticated: AppNavbar.computed.isAuthenticated(),
  isSiteSession: AppNavbar.computed.isSiteSession(),
  user: AppNavbar.computed.user(),
  roleLabel: AppNavbar.computed.roleLabel.call({ user: store.state.user })
};
assert('3.8 AppNavbar reflects coordinator session', coordNavbar.isAuthenticated === true && coordNavbar.isSiteSession === false);
assert('3.9 Role label computes to "Coordinación"', coordNavbar.roleLabel === 'Coordinación');

// 3.10: Technician role label
setInternalSession({ id: 2, name: 'Jordi Ruta', email: 'jordi@vendguard.internal', role: 'TECHNICIAN' }, 'auth_token_tech');
const techRoleLabel = AppNavbar.computed.roleLabel.call({ user: store.state.user });
assert('3.10 Technician role label computes to "Técnico de Ruta"', techRoleLabel === 'Técnico de Ruta');

// 3.11: Logout execution
let navbarEmits = [];
const mockNavbarInstance = {
  $emit: (evt) => { navbarEmits.push(evt); }
};

AppNavbar.methods.handleLogout.call(mockNavbarInstance);
assert('3.11 handleLogout() purges store session', store.isAuthenticated === false && store.state.token === null);
assert('3.12 handleLogout() emits "logout" event', navbarEmits.includes('logout'));

// ---------------------------------------------------------------------
// TEST GROUP 4: Estudio Cálido Shell Decoupling (T-EC-04)
// ---------------------------------------------------------------------
console.log('\n--- Group 4: Estudio Cálido Shell Decoupling (T-EC-04) ---');

const navbarSource = readFileSync(
  fileURLToPath(new URL('../../public/assets/js/components/AppNavbar.js', import.meta.url)),
  'utf8'
);
const appSource = readFileSync(
  fileURLToPath(new URL('../../public/assets/js/app.js', import.meta.url)),
  'utf8'
);
const hexPattern = /#[0-9a-fA-F]{3,8}\b/g;
const emojiPattern = /\p{Extended_Pictographic}/u;

assert('4.1 AppNavbar consumes Estudio Cálido tokens and has zero hex literals',
  navbarSource.includes('var(--color-pastel-lavender-bg)')
    && navbarSource.includes('var(--color-success-bg)')
    && navbarSource.includes('var(--color-hairline)')
    && (navbarSource.match(hexPattern) || []).length === 0);
assert('4.2 AppNavbar registers VgIcon and removes header emojis',
  AppNavbar.components?.VgIcon === VgIcon
    && AppNavbar.template.includes('<VgIcon')
    && !emojiPattern.test(AppNavbar.template));
assert('4.3 AppNavbar keeps required test ids and offline logout guard contract',
  AppNavbar.template.includes('data-testid="navbar-btn-role-guide"')
    && AppNavbar.template.includes('data-testid="navbar-offline-queue-badge"')
    && AppNavbar.template.includes('data-testid="navbar-offline-logout-blocked"')
    && navbarSource.includes('clearTechnician'));

const { App } = await import('../../public/assets/js/app.js');
setInternalSession({ id: 1, name: 'Laura Coordinación', email: 'laura@vendguard.internal', role: 'COORDINATOR' }, 'auth_token_coord');
const coordinatorAuthenticated = typeof App.computed?.isCoordinatorAuthenticated === 'function'
  ? App.computed.isCoordinatorAuthenticated.call({})
  : null;
setSiteSession({ site_code: 'SEDE-BCN-01', name: 'Hospital del Mar' }, 'site_token_test');
const siteAuthenticated = App.computed.isCoordinatorAuthenticated.call({});
clearSession();
assert('4.4 computed.isCoordinatorAuthenticated reacts only to an authenticated coordinator',
  coordinatorAuthenticated === true && siteAuthenticated === false);

const HIDE_CHROME_CONDITION = "currentView !== 'qr' && currentView !== 'tracking' && !(currentView === 'coordinator' && isCoordinatorAuthenticated)";
const HIDE_SITE_PROFILE_BAR_CONDITION = `${HIDE_CHROME_CONDITION} && !(currentView === 'portal' && isSiteAuthenticated)`;
const navbarTag = (App.template.match(/<AppNavbar[\s\S]*?\/>/) || [''])[0];
const profileBarStart = App.template.lastIndexOf('<div', App.template.indexOf('class="vg-profile-bar"'));
const profileBarTag = App.template.slice(profileBarStart, App.template.indexOf('>', profileBarStart) + 1);
assert('4.5 AppNavbar and profile bar hide in the coordinator shell; profile bar also hides in the authenticated site portal',
  navbarTag.includes(`v-if="${HIDE_CHROME_CONDITION}"`)
    && profileBarTag.includes(`v-if="${HIDE_SITE_PROFILE_BAR_CONDITION}"`));

const coordinatorViewTag = (App.template.match(/<CoordinatorDashboardView[\s\S]*?\/>/) || [''])[0];
assert('4.6 CoordinatorDashboardView receives shell props and events',
  coordinatorViewTag.includes(':current-view="currentView"')
    && coordinatorViewTag.includes(':show-credentials-guide="showCredentialsGuide"')
    && coordinatorViewTag.includes('@switch-view="switchView"')
    && coordinatorViewTag.includes('@toggle-credentials="showCredentialsGuide = !showCredentialsGuide"')
    && coordinatorViewTag.includes('@logout="handleLogout"'));
assert('4.7 Shell footer names Estudio Cálido and drops Docker Design System',
  App.template.includes('Sistema de Diseño «Estudio Cálido»')
    && !App.template.includes('Docker Design System'));
assert('4.8 app.js shell drops hex literals and emojis',
  (appSource.match(hexPattern) || []).length === 0 && !emojiPattern.test(appSource));
assert('4.9 app.js preserves profile test ids and public view guards',
  App.template.includes('data-testid="profile-view-select"')
    && App.template.includes('data-testid="profile-credentials-toggle"')
    && App.template.includes("currentView !== 'qr'")
    && App.template.includes("currentView !== 'tracking'"));

clearSession();
const unauthenticatedSite = App.computed.isSiteAuthenticated.call({});
setSiteSession({ site_code: 'SEDE-BCN-01', name: 'Hospital del Mar' }, 'site_token_test');
const authenticatedSite = App.computed.isSiteAuthenticated.call({});
setInternalSession({ id: 1, name: 'Laura Coordinación', email: 'laura@vendguard.internal', role: 'COORDINATOR' }, 'auth_token_coord');
const coordinatorSite = App.computed.isSiteAuthenticated.call({});
clearSession();
assert('4.10 computed.isSiteAuthenticated reacts only to an authenticated site session with location',
  typeof App.computed?.isSiteAuthenticated === 'function'
    && unauthenticatedSite === false
    && authenticatedSite === true
    && coordinatorSite === false);

const helpTag = (AppNavbar.template.match(/<a\s[^>]*data-testid="navbar-btn-role-guide"[^>]*>/) || [''])[0];
const logoutTag = (AppNavbar.template.match(/<button\b[^>]*@click="handleLogout"[^>]*>/) || [''])[0];
assert('4.11 AppNavbar hosts consolidated site controls and emits the shell events',
  AppNavbar.props?.currentView?.type === String
    && AppNavbar.props?.showCredentialsGuide?.type === Boolean
    && ['switch-view', 'toggle-credentials'].every((event) => (AppNavbar.emits || []).includes(event))
    && AppNavbar.template.includes('data-testid="profile-view-select"')
    && AppNavbar.template.includes('data-testid="profile-credentials-toggle"')
    && AppNavbar.template.includes('class="vg-navbar__compact-label"')
    && helpTag.includes('vg-navbar__action-btn') && !helpTag.includes('height: 32px')
    && logoutTag.includes('vg-navbar__action-btn') && !logoutTag.includes('height: 32px')
    && !AppNavbar.template.includes('{{ location.site_code }}')
    && !AppNavbar.template.includes('{{ location.name }}'));

assert('4.12 App wires consolidated navbar props/events and resets the credentials guide',
  navbarTag.includes(':current-view="currentView"')
    && navbarTag.includes(':show-credentials-guide="showCredentialsGuide"')
    && navbarTag.includes('@switch-view="switchView"')
    && navbarTag.includes('@toggle-credentials="showCredentialsGuide = !showCredentialsGuide"')
    && App.template.indexOf('class="vg-profile-guide"') > App.template.indexOf('<AppNavbar')
    && /handleLogout\(\)\s*\{[\s\S]*?this\.showCredentialsGuide = false/.test(appSource)
    && /switchView\(view\)\s*\{[\s\S]*?this\.showCredentialsGuide = false/.test(appSource));

const cssSource = readFileSync(
  fileURLToPath(new URL('../../public/assets/css/styles.css', import.meta.url)),
  'utf8'
);
assert('4.13 styles.css adds navbar action buttons, compact mobile labels, single-row tabs and cert print rules',
  /\.vg-navbar__action-btn\s*\{[^}]*height:\s*32px/.test(cssSource)
    && /\.vg-navbar--site-session\s+\.vg-navbar__action-btn\s*\{[^}]*min-width:\s*44px[^}]*min-height:\s*44px/.test(cssSource)
    && /\.vg-navbar--site-session\s+\.vg-navbar__compact-label\s*\{[^}]*position:\s*absolute[^}]*width:\s*1px[^}]*height:\s*1px[^}]*overflow:\s*hidden[^}]*clip:\s*rect\(0,\s*0,\s*0,\s*0\)/.test(cssSource)
    && /\.vg-location-portal-header__actions\s*\{[^}]*display:\s*flex[^}]*width:\s*100%/.test(cssSource)
    && !/\.vg-location-portal-tabs\s*\{[^}]*display:\s*grid/.test(cssSource)
    && /@media print\s*\{[\s\S]*?\.vg-cert-printable-container[\s\S]*?visibility:\s*visible/.test(cssSource)
    && cssSource.includes('body:has(.vg-cert-printable-container)'));
assert('4.14 styles.css adds the 3-zone machine card accents, compact secondary block and CSAT star states',
  /\.vg-machine-card\s*\{[^}]*border-radius:\s*var\(--radius-card\)[^}]*box-shadow:\s*var\(--shadow-card\)/.test(cssSource)
    && /\.vg-machine-card--accent-critical\s*\{[^}]*border-left:\s*3px solid var\(--color-urgency-critical\)/.test(cssSource)
    && /\.vg-machine-card--accent-warning\s*\{[^}]*border-left:\s*3px solid var\(--color-warning-text\)/.test(cssSource)
    && /\.vg-machine-card--accent-info\s*\{[^}]*border-left:\s*3px solid var\(--color-info-border\)/.test(cssSource)
    && /\.vg-machine-card--accent-success\s*\{[^}]*border-left:\s*3px solid var\(--color-success-border\)/.test(cssSource)
    && cssSource.includes('.vg-machine-secondary-compact')
    && /\.vg-csat-star--active svg\s*\{[^}]*fill:\s*currentColor[^}]*color:\s*var\(--color-warning-text\)/.test(cssSource));

// Summary
console.log('\n======================================================================');
console.log(` Total Assertions: ${assertions} | Passed: ${assertions - failures} | Failed: ${failures}`);

if (failures === 0) {
  console.log(' RESULT: 100% IN GREEN. CONDITION T-33 FULFILLED SUCCESSFULLY.');
  console.log('======================================================================\n');
  process.exit(0);
} else {
  console.error(` RESULT: FAILED IN ${failures} ASSERTIONS.`);
  console.log('======================================================================\n');
  process.exit(1);
}
