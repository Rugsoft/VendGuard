/**
 * VendGuard - SiteMonthlySlaReportModal Test Suite
 *
 * Verifies date/time formatting delegates to the shared PostgreSQL-tolerant
 * DateTimeFormat helper (short offsets like '+00', SQL space separator, empty
 * values) without leaving raw SQL timestamps in the printable A4 SLA report.
 *
 * Dogma Vanilla: Pure JavaScript ESM (Node.js).
 */

import { SiteMonthlySlaReportModal } from '../../public/assets/js/components/SiteMonthlySlaReportModal.js';
import { formatDateTime as formatSharedDateTime } from '../../public/assets/js/utils/DateTimeFormat.js';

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
console.log(' VendGuard: Frontend Test Suite - SiteMonthlySlaReportModal');
console.log('======================================================================\n');

const format = SiteMonthlySlaReportModal.methods.formatDateTime;

const pgTimestamp = '2026-12-20 12:18:43.441508+00';
const formattedPg = format(pgTimestamp);
assert(
  '1.1 Formats PostgreSQL short offset (+00) identically to shared DateTimeFormat',
  formattedPg === formatSharedDateTime(pgTimestamp) && formattedPg !== '—',
  `Got: ${formattedPg}`
);
assert(
  '1.2 Output does not leak raw PostgreSQL timestamp or +00 offset',
  !formattedPg.includes('+00') && !/^\d{4}-\d{2}-\d{2}\s/.test(formattedPg),
  `Got: ${formattedPg}`
);
assert(
  '1.3 Returns em dash for null, undefined, and empty string',
  format(null) === '—' && format(undefined) === '—' && format('') === '—'
);

const isoTimestamp = '2026-12-20T12:18:43Z';
assert(
  '1.4 Formats ISO UTC timestamp identically to shared DateTimeFormat',
  format(isoTimestamp) === formatSharedDateTime(isoTimestamp)
);

console.log('\n======================================================================');
console.log(` Total Assertions: ${assertions} | Passed: ${assertions - failures} | Failed: ${failures}`);
if (failures === 0) {
  console.log(' RESULT: ALL TESTS PASSED (0 failures).');
  console.log('======================================================================\n');
  process.exit(0);
} else {
  console.error(` RESULT: FAILED IN ${failures} ASSERTIONS.`);
  console.log('======================================================================\n');
  process.exit(1);
}
