import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './dashboard.css';

const number = new Intl.NumberFormat('en-US');
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', timeZone: 'UTC',
});
const colors = ['#6945a6', '#b35329', '#096bba', '#267866', '#a03265', '#807119', '#427486', '#555969'];

function dateLabel(date) {
  return dateFormat.format(new Date(date + 'T00:00:00Z'));
}

function windowLabel({ start, end }) {
  return dateFormat.formatRange(new Date(start + 'T00:00:00Z'), new Date(end + 'T00:00:00Z'));
}

function changeLabel(latest, prior) {
  if (prior === 0) return 'Change unavailable';
  const change = (latest - prior) / Math.abs(prior);
  return (change > 0 ? '+' : '') + percent.format(change);
}

function Headlines({ summary, selected }) {
  const metrics = [
    ['Requests', 'requests', number],
    ['Cost', 'costUsd', money],
  ];
  function metric([label, field, format]) {
    return <article className="card metric" key={field}>
      <h2>{label}</h2>
      <strong>{format.format(summary.latest[field])}</strong>
      <div className="metric-context">
        <span>Prior {format.format(summary.prior[field])}</span>
        <span className="change">{changeLabel(summary.latest[field], summary.prior[field])}</span>
      </div>
    </article>;
  }
  const { latest, prior } = summary;
  const latestRate = latest.errorRate === null ? 'Unavailable' : percent.format(latest.errorRate);
  const priorRate = prior.errorRate === null ? 'Unavailable' : percent.format(prior.errorRate);
  return <section className={selected ? 'headlines has-latency' : 'headlines'} aria-label="Headline metrics">
    {metric(metrics[0])}
    <article className="card metric">
      <h2>Errors</h2>
      <strong>{latestRate}</strong>
      <div className="metric-context">
        <span>{number.format(latest.errors)} errors</span>
        <span>Prior {priorRate} · {number.format(prior.errors)} errors</span>
      </div>
    </article>
    {metric(metrics[1])}
    {selected && <article className="card metric">
      <h2>Avg. daily p95</h2>
      <strong>{p95Value(latest)}</strong>
      <div className="metric-context">
        <span>{latest.reportedDays} of {latest.expectedDays} days reported</span>
        <span>Prior {p95Value(prior)} · {prior.reportedDays} of {prior.expectedDays} days reported</span>
      </div>
    </article>}
  </section>;
}

function Attention({ services, onSelect }) {
  const flagged = services.filter(({ latencyAlert }) => latencyAlert.status === 'getting_worse');
  if (!flagged.length) return null;
  return <section className="attention" aria-labelledby="attention-title">
    <h2 id="attention-title">Needs attention</h2>
    {flagged.map(service => <div className="attention-row" key={service.service}>
      <div>
        <strong>{service.service} · Latency getting worse</strong>
        <p>{service.latencyAlert.qualifyingDays} of the latest 7 days were at least 20% above the
          {' '}{number.format(service.latencyAlert.baselineMs)} ms historical median.
          {' '}Error rate {service.prior.errorRate === null ? 'unavailable' : percent.format(service.prior.errorRate)}
          {' → '}{service.latest.errorRate === null ? 'unavailable' : percent.format(service.latest.errorRate)}.</p>
      </div>
      <button type="button" onClick={() => onSelect(service.service)}>View {service.service}</button>
    </div>)}
  </section>;
}

function TrendChart({ services }) {
  const dates = services[0].daily.map(row => row.date);
  const max = Math.max(...services.flatMap(service => service.daily.map(row => row.p95_ms ?? 0)));
  const hasReadings = services.some(service => service.daily.some(row => Number.isFinite(row.p95_ms)));
  if (!hasReadings) return <p>No latency data.</p>;

  const top = 28;
  const bottom = 240;
  const plotMax = Math.max(100, Math.ceil(max / 100) * 100);
  const x = index => 64 + index * 776 / Math.max(1, dates.length - 1);
  const y = value => bottom - value * (bottom - top) / plotMax;
  const tickStride = Math.ceil((dates.length - 1) / 6);
  const ticks = dates.map((date, index) => ({ date, index }))
    .filter(({ index }) => index % tickStride === 0 || index === dates.length - 1)
    .filter(({ index }) => index === dates.length - 1 || dates.length - 1 - index >= tickStride / 2);
  const searchStart = services.some(service => service.service === 'search') ? dates.indexOf('2026-10-21') : -1;

  return <>
    <div className="chart-scroll" tabIndex={0} role="region" aria-label="Daily p95 latency chart">
      <svg className="trend-chart" viewBox="0 0 860 280" role="img" aria-labelledby="chart-title chart-description">
        <title id="chart-title">Daily p95 latency in milliseconds</title>
        <desc id="chart-description">Each line is one service. Missing readings break its line.</desc>
        {[0, 0.25, 0.5, 0.75, 1].map(fraction => {
          const value = plotMax * fraction;
          return <g key={fraction}>
            <line className="grid-line" x1="64" x2="840" y1={y(value)} y2={y(value)} />
            <text x="54" y={y(value) + 4} textAnchor="end">{number.format(value)}</text>
          </g>;
        })}
        <text x="54" y="15" textAnchor="end">ms</text>
        {searchStart >= 0 && <g>
          <line className="incident-line" x1={x(searchStart)} x2={x(searchStart)} y1={top} y2={bottom} />
          <text className="incident-label" x={x(searchStart) - 5} y="16" textAnchor="end">Oct 21 · Search latency rises</text>
        </g>}
        {services.map(({ service, daily, color }) => <g key={service}>
          {daily.map(({ date, p95_ms: value }, index) => {
            if (!Number.isFinite(value)) return null;
            const previous = daily[index - 1]?.p95_ms;
            return <g key={date}>
              {Number.isFinite(previous) && <line data-service={service} data-from={daily[index - 1].date} data-to={date}
                x1={x(index - 1)} y1={y(previous)} x2={x(index)} y2={y(value)}
                stroke={color} strokeWidth="2" />}
              <circle cx={x(index)} cy={y(value)} r="2.6" fill={color}>
                <title>{service} · {dateLabel(date)} · {value} ms</title>
              </circle>
            </g>;
          })}
        </g>)}
        {ticks.map(({ date, index }) => <text key={date} x={x(index)} y="262"
          textAnchor={index === dates.length - 1 ? 'end' : 'middle'}>{dateLabel(date)}</text>)}
      </svg>
    </div>
    <ul className="legend" aria-label="Chart legend">
      {services.map(({ service, color }) => <li key={service}>
        <span style={{ backgroundColor: color }} aria-hidden="true" />{service}
      </li>)}
    </ul>
  </>;
}

function p95Value(window) {
  return window.avgDailyP95Ms === null ? 'No latency data' : number.format(Math.round(window.avgDailyP95Ms)) + ' ms';
}

function latencyLabel(window) {
  return <>{p95Value(window)} <span className="coverage">{window.reportedDays} of {window.expectedDays} days</span></>;
}

function Latency({ services, windows }) {
  return <section className="card section" aria-labelledby="latency-title">
    <h2 id="latency-title">Latency trend</h2>
    <p className="muted">Daily p95 latency. Gaps mark missing readings.</p>
    <TrendChart services={services} />
    <div className="table-scroll">
      <table>
        <caption>Avg. daily p95</caption>
        <thead><tr><th scope="col">Service</th><th scope="col">{windowLabel(windows.latest)}</th>
          <th scope="col">{windowLabel(windows.prior)}</th></tr></thead>
        <tbody>{services.map(service => <tr key={service.service}>
          <th scope="row">{service.service}</th>
          <td>{latencyLabel(service.latest)}</td><td>{latencyLabel(service.prior)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}

const warningMessages = {
  unknown_service: 'Unknown service name. Excluded from dashboard totals pending review.',
  missing_service: 'No record for this service on this date.',
  duplicate_service: 'Multiple records for this service and date. Excluded from dashboard totals pending review.',
};

function noteText(note) {
  switch (note.action) {
    case 'drop_duplicate': return 'Removed an exact duplicate. The first record still counts.';
    case 'relabel_service': return 'Relabeled as ' + note.after + ' based on the matching metrics and missing gateway row.';
    case 'correct_cost_sign': return 'Using ' + money.format(note.after) + ' (raw ' + money.format(note.before) + '). ' + note.reason;
    case 'observe_missing_p95': return 'p95 is missing. Requests, errors, and cost still count.';
    case 'negative_cost': return 'Recorded cost of ' + money.format(note.value) + ' needs billing review.';
    default: return warningMessages[note.action] ?? note.reason;
  }
}

function Notes({ log, selection }) {
  const relevant = log.filter(note => !selection || note.service === selection ||
    (note.action === 'relabel_service' && note.after === selection));
  const sortNotes = relevant.filter(note => note.action === 'sort_by_date');
  const notes = relevant.filter(note => note.action !== 'sort_by_date');
  return <section className="card section" aria-labelledby="notes-title">
    <h2 id="notes-title">Data-quality notes</h2>
    {notes.length || sortNotes.length ? <ul className="notes">
      {notes.map(note => <li key={[note.action, note.date, note.service, note.sourceRecord].join('/')}>
        <strong>{dateLabel(note.date)} · {note.service}{note.severity === 'warning' && ' · Review'}</strong>
        <p>{noteText(note)}</p>
      </li>)}
      {sortNotes.length > 0 && <li><strong>Date order</strong>
        <p>{sortNotes.length} {sortNotes.length === 1 ? 'record moved' : 'records moved'} when sorted chronologically.</p></li>}
    </ul> : <p className="muted">No data-quality notes for this service.</p>}
  </section>;
}

function Dashboard() {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [selection, setSelection] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/dashboard', { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error('Dashboard request failed.');
      return response.json();
    }).then(setData).catch(error => {
      if (error.name !== 'AbortError') setFailed(true);
    });
    return () => controller.abort();
  }, []);

  if (failed) return <main><h1>Service usage</h1><p role="alert">Dashboard data could not be loaded. Refresh to try again.</p></main>;
  if (!data) return <main><h1>Service usage</h1><p role="status">Loading dashboard…</p></main>;

  const services = data.services.map((service, index) => ({ ...service, color: colors[index] }));
  const selected = services.find(service => service.service === selection);
  const visible = selected ? [selected] : services;

  return <main>
    <header className="page-header">
      <div>
        <h1>Service usage</h1>
        <p className="periods"><strong>{windowLabel(data.windows.latest)}</strong>
          {' compared with '}{windowLabel(data.windows.prior)}, {data.latestDate.slice(0, 4)}</p>
      </div>
      <label className="filter">Service
        <select value={selection} onChange={event => setSelection(event.target.value)}>
          <option value="">All services</option>
          {services.map(({ service }) => <option key={service} value={service}>{service}</option>)}
        </select>
      </label>
    </header>
    <Headlines summary={selected ?? data.overall} selected={Boolean(selected)} />
    <Attention services={visible} onSelect={setSelection} />
    {selected?.latencyAlert.status === 'insufficient_data' && <p role="status">Insufficient latency data for a degradation assessment.</p>}
    <Latency services={visible} windows={data.windows} />
    <Notes log={data.auditLog} selection={selection} />
  </main>;
}

createRoot(document.getElementById('root')).render(<Dashboard />);
