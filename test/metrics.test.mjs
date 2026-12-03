import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { cleanUsage } from '../server/cleaning.mjs';
import { buildDashboard } from '../server/metrics.mjs';

const input = JSON.parse(readFileSync(new URL('../service-usage.json', import.meta.url)));
const cleaned = cleanUsage(input);
const dashboard = buildDashboard(cleaned);
const search = dashboard.services.find(service => service.service === 'search');

test('uses contiguous calendar windows and reports adjusted totals', () => {
  assert.deepEqual(dashboard.windows, {
    latest: { start: '2026-10-24', end: '2026-10-30' },
    prior: { start: '2026-10-17', end: '2026-10-23' },
  });
  assert.equal(dashboard.overall.latest.requests, 10454127);
  assert.equal(dashboard.overall.prior.requests, 10478501);
  assert.equal(search.daily.find(row => row.date === '2026-10-09').cost_usd, 130.28);
});

test('reports latency coverage and preserves missing readings and dates as gaps', () => {
  const rows = cleaned.rows.filter(row => row.date >= '2026-10-02' &&
    row.date <= '2026-10-17' && row.date !== '2026-10-14');
  const result = buildDashboard({ ...cleaned, rows });
  const auth = result.services.find(service => service.service === 'auth-api');
  assert.equal(auth.latest.reportedDays, 5);
  assert.equal(auth.latest.expectedDays, 7);
  assert.equal(auth.latencyAlert.status, 'insufficient_data');
  assert.equal(auth.daily.find(row => row.date === '2026-10-14').status, 'missing');
  const nullDay = auth.daily.find(row => row.date === '2026-10-15');
  assert.equal(nullDay.p95_ms, null);
  assert.equal(nullDay.requests, 179434);
});

test('flags only search across all 17 eligible historical windows', () => {
  const dates = [...new Set(cleaned.rows.map(row => row.date))].slice(13);
  const flags = dates.flatMap(date => buildDashboard({
    ...cleaned, rows: cleaned.rows.filter(row => row.date <= date),
  }).services.filter(service => service.latencyAlert.status === 'getting_worse')
    .map(service => [date, service.service]));
  assert.deepEqual(flags, dates.slice(-6).map(date => [date, 'search']));
  assert.equal(search.latencyAlert.baselineMs, 253);
  assert.equal(search.latencyAlert.qualifyingDays, 7);
  assert.ok(search.latest.errorRate > search.prior.errorRate);
});

test('requires five qualifying dates and includes the exact threshold', () => {
  const rows = cleaned.rows.map(row => {
    if (row.service !== 'search') return row;
    const p95_ms = ['2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27'].includes(row.date)
      ? 120 : 100;
    return { ...row, p95_ms };
  });
  function alert() {
    return buildDashboard({ ...cleaned, rows }).services.find(row => row.service === 'search').latencyAlert;
  }
  assert.equal(alert().status, 'stable');
  rows.find(row => row.date === '2026-10-28' && row.service === 'search').p95_ms = 120;
  assert.equal(alert().status, 'getting_worse');
});
