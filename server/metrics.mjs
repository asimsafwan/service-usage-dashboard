import { services } from './cleaning.mjs';

function offsetDate(date, days) {
  const result = new Date(date + 'T00:00:00Z');
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function summarize(rows) {
  const requests = rows.reduce((sum, row) => sum + row.requests, 0);
  const errors = rows.reduce((sum, row) => sum + row.errors, 0);
  const cents = rows.reduce((sum, row) => sum + Math.round(row.cost_usd * 100), 0);
  return { requests, errors, costUsd: cents / 100, errorRate: requests ? errors / requests : null };
}

function dailyLatency(rows) {
  const readings = rows.map(row => row.p95_ms).filter(Number.isFinite);
  return {
    avgDailyP95Ms: readings.length ? readings.reduce((sum, value) => sum + value, 0) / readings.length : null,
    reportedDays: readings.length,
    expectedDays: 7,
  };
}

function median(values) {
  const ordered = [...values].sort((left, right) => left - right);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
}

export function buildDashboard({ rows, auditLog }) {
  const latestDate = rows.reduce((latest, row) => row.date > latest ? row.date : latest, '');
  if (!latestDate) throw new Error('Usage data must contain at least one dated record.');

  const windows = {
    latest: { start: offsetDate(latestDate, -6), end: latestDate },
    prior: { start: offsetDate(latestDate, -13), end: offsetDate(latestDate, -7) },
  };
  const inWindow = (records, { start, end }) =>
    records.filter(row => row.date >= start && row.date <= end);
  const earliestDate = rows.reduce(
    (earliest, row) => row.date < earliest ? row.date : earliest, windows.prior.start
  );
  const days = 1 + (Date.parse(latestDate) - Date.parse(earliestDate)) / 86_400_000;
  const dateRange = Array.from({ length: days }, (_, index) => offsetDate(earliestDate, index));

  const byService = services.map(service => {
    const serviceRows = rows.filter(row => row.service === service);
    const byDate = new Map();
    for (const row of serviceRows) {
      const dailyRows = byDate.get(row.date) ?? [];
      dailyRows.push(row);
      byDate.set(row.date, dailyRows);
    }

    // An ambiguous service-day cannot supply a single daily p95 or traffic total.
    const daily = dateRange.map(date => {
      const matches = byDate.get(date);
      const row = matches?.length === 1 ? matches[0] : null;
      return {
        date,
        status: row ? 'reported' : matches ? 'conflicting' : 'missing',
        requests: row?.requests ?? null,
        errors: row?.errors ?? null,
        cost_usd: row?.cost_usd ?? null,
        p95_ms: row?.p95_ms ?? null,
      };
    });
    const usable = daily.filter(row => row.status === 'reported');
    const latest = inWindow(usable, windows.latest);
    const prior = inWindow(usable, windows.prior);
    const history = usable.filter(row => row.date < windows.latest.start)
      .map(row => row.p95_ms).filter(Number.isFinite);
    const latestLatency = dailyLatency(latest);
    const baselineMs = history.length >= 6 ? median(history) : null;
    const thresholdMs = baselineMs === null ? null : baselineMs * 1.2;
    const qualifyingDays = thresholdMs === null ? null : latest.filter(
      row => Number.isFinite(row.p95_ms) && row.p95_ms >= thresholdMs
    ).length;
    const sufficient = baselineMs !== null && latestLatency.reportedDays >= 6;

    return {
      service,
      daily,
      latest: { ...summarize(latest), ...latestLatency },
      prior: { ...summarize(prior), ...dailyLatency(prior) },
      latencyAlert: {
        status: sufficient ? (qualifyingDays >= 5 ? 'getting_worse' : 'stable') : 'insufficient_data',
        baselineMs,
        historicalDays: history.length,
        thresholdMs,
        qualifyingDays,
      },
    };
  });
  const reported = byService.flatMap(service => service.daily.filter(row => row.status === 'reported'));
  return {
    latestDate,
    windows,
    overall: {
      latest: summarize(inWindow(reported, windows.latest)),
      prior: summarize(inWindow(reported, windows.prior)),
    },
    services: byService,
    auditLog,
  };
}
