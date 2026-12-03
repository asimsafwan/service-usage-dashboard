import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { cleanUsage } from '../server/cleaning.mjs';

const sourceFile = new URL('../service-usage.json', import.meta.url);
const original = readFileSync(sourceFile, 'utf8');
const source = JSON.parse(original).map(Object.freeze);
Object.freeze(source);

const { rows, auditLog } = cleanUsage(source);

function find(records, date, service) {
  return records.find(row => row.date === date && row.service === service);
}

test('drops only the exact duplicate and keeps the source intact', () => {
  assert.equal(source.length, 241);
  assert.equal(rows.length, 240);
  assert.equal(new Set(rows.map(row => `${row.date}/${row.service}`)).size, 240);
  const duplicates = auditLog.filter(entry => entry.action === 'drop_duplicate');
  assert.equal(duplicates.length, 1);
  const [duplicate] = duplicates;
  assert.equal(duplicate.date, '2026-10-12');
  assert.equal(duplicate.service, 'payments-api');
  assert.deepEqual(duplicate.before, source[duplicate.retainedSourceRecord - 1]);
  assert.equal(readFileSync(sourceFile, 'utf8'), original);
});

test('relabels only the misclassified October 19 service', () => {
  const originalRow = find(source, '2026-10-19', 'Payments-API');
  assert.deepEqual(find(rows, '2026-10-19', 'web-gateway'), {
    ...originalRow,
    service: 'web-gateway',
  });
  assert.deepEqual(find(rows, '2026-10-19', 'payments-api'),
    find(source, '2026-10-19', 'payments-api'));
  const entry = auditLog.find(entry => entry.action === 'relabel_service');
  assert.equal(entry.before, 'Payments-API');
  assert.equal(entry.after, 'web-gateway');
});

test('corrects the search cost and records the raw value and billing note', () => {
  assert.equal(find(rows, '2026-10-09', 'search').cost_usd, 130.28);
  const entries = auditLog.filter(entry => entry.action === 'correct_cost_sign');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].before, -130.28);
  assert.equal(entries[0].after, 130.28);
  assert.equal(entries[0].reason, 'suspected sign error, confirm with billing');
});

test('preserves both missing p95 readings and their other metrics', () => {
  const expected = [['2026-10-05', 'media-resize'], ['2026-10-15', 'auth-api']];
  for (const [date, service] of expected) {
    const row = find(rows, date, service);
    assert.equal(row.p95_ms, null);
    assert.deepEqual(row, find(source, date, service));
  }
  const observations = auditLog.filter(entry => entry.action === 'observe_missing_p95');
  assert.deepEqual(observations.map(({ date, service }) => [date, service]), expected);
});

test('sorts by date and records positions that moved', () => {
  const dates = rows.map(row => row.date);
  assert.deepEqual(dates, [...dates].sort());
  const entry = auditLog.find(entry => entry.action === 'sort_by_date' &&
    entry.date === '2026-10-25' && entry.service === 'ledger');
  assert.ok(entry.after < entry.before);
  assert.equal(rows[entry.after - 1].service, 'ledger');
});

test('flags new anomalies without changing the records', () => {
  const date = '2026-10-20';
  const badRow = { ...find(source, date, 'ledger'), service: 'Ledger', cost_usd: -23 };
  const conflicting = { ...find(source, date, 'search'), requests: 123 };
  const input = source.map(row => row.date === date && row.service === 'ledger' ? badRow : row);
  const exactCopy = { ...find(source, date, 'search') };
  const cleaned = cleanUsage([...input, conflicting, exactCopy]);
  const warnings = cleaned.auditLog.filter(entry => entry.severity === 'warning');
  assert.deepEqual(warnings.map(({ date, service, action }) => [date, service, action]), [
    [date, 'Ledger', 'unknown_service'],
    [date, 'Ledger', 'negative_cost'],
    [date, 'ledger', 'missing_service'],
    [date, 'search', 'duplicate_service'],
  ]);
  assert.deepEqual(find(cleaned.rows, date, 'Ledger'), badRow);
  assert.ok(cleaned.rows.some(row => row.date === date && row.service === 'search' && row.requests === 123));
  assert.equal(cleaned.rows.filter(row => row.date === date && row.service === 'search').length, 3);

  const withMissingDate = cleanUsage(source.filter(row => row.date !== date));
  assert.equal(withMissingDate.auditLog.filter(entry =>
    entry.date === date && entry.action === 'missing_service').length, 8);
});
