export const services = Object.freeze([
  'auth-api', 'payments-api', 'search', 'notifications', 'reports',
  'media-resize', 'web-gateway', 'ledger',
]);

export function cleanUsage(sourceRows) {
  const records = [];
  const auditLog = [];
  const firstOccurrence = new Map();

  for (const [index, sourceRow] of sourceRows.entries()) {
    const sourceRecord = index + 1;
    const { date, service } = sourceRow;
    const location = { sourceRecord, date, service };
    const key = JSON.stringify(Object.entries(sourceRow).sort(([left], [right]) =>
      left.localeCompare(right)
    ));

    const reviewedDuplicate = date === '2026-10-12' && service === 'payments-api';
    if (reviewedDuplicate && firstOccurrence.has(key)) {
      auditLog.push({
        ...location,
        action: 'drop_duplicate',
        retainedSourceRecord: firstOccurrence.get(key),
        before: { ...sourceRow },
        after: null,
        reason: 'All fields match an earlier record.',
      });
      continue;
    }
    firstOccurrence.set(key, sourceRecord);

    const row = { ...sourceRow };
    if (date === '2026-10-19' && service === 'Payments-API') {
      row.service = 'web-gateway';
      auditLog.push({
        ...location,
        action: 'relabel_service',
        field: 'service',
        before: service,
        after: row.service,
        reason: 'Metrics match web-gateway and the date has a regular payments-api row.',
      });
    }

    if (date === '2026-10-09' && service === 'search' && row.cost_usd === -130.28) {
      row.cost_usd = 130.28;
      auditLog.push({
        ...location,
        action: 'correct_cost_sign',
        field: 'cost_usd',
        before: sourceRow.cost_usd,
        after: row.cost_usd,
        reason: 'suspected sign error, confirm with billing',
      });
    }

    if (row.p95_ms === null) {
      auditLog.push({
        ...location,
        action: 'observe_missing_p95',
        field: 'p95_ms',
        before: null,
        after: null,
        reason: 'Daily p95 is missing. Retained the row for requests, errors, and cost.',
      });
    }

    records.push({ row, location, position: records.length + 1 });
  }

  records.sort((left, right) => left.row.date.localeCompare(right.row.date));
  for (const [index, { location, position }] of records.entries()) {
    const sortedPosition = index + 1;
    if (position !== sortedPosition) {
      auditLog.push({
        ...location,
        action: 'sort_by_date',
        field: 'cleaned_position',
        before: position,
        after: sortedPosition,
        reason: 'Moved during chronological sorting after deduplication.',
      });
    }
  }

  const byDate = new Map();
  for (const { row, location } of records) {
    const { date, service, cost_usd } = row;
    const counts = byDate.get(date) ?? new Map();
    counts.set(service, (counts.get(service) ?? 0) + 1);
    byDate.set(date, counts);
    if (!services.includes(service)) {
      auditLog.push({ ...location, action: 'unknown_service', severity: 'warning' });
    }
    if (cost_usd < 0) {
      auditLog.push({
        ...location, action: 'negative_cost', severity: 'warning',
        field: 'cost_usd', value: cost_usd,
      });
    }
  }

  const firstDate = records[0]?.row.date;
  const lastDate = records.at(-1)?.row.date;
  for (let time = Date.parse(firstDate); time <= Date.parse(lastDate); time += 86_400_000) {
    const date = new Date(time).toISOString().slice(0, 10);
    const counts = byDate.get(date) ?? new Map();
    for (const service of services) {
      if (!counts.has(service)) {
        auditLog.push({ date, service, action: 'missing_service', severity: 'warning' });
      }
    }
    for (const [service, count] of counts) {
      if (count > 1) {
        auditLog.push({ date, service, action: 'duplicate_service', severity: 'warning', count });
      }
    }
  }

  return { rows: records.map(({ row }) => row), auditLog };
}
