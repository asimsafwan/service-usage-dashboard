# Service usage dashboard

A local React dashboard backed by an Express API. Node loads the October 2026 snapshot at startup and cleans it in memory.

## Run locally

With Node.js 20 or newer and npm installed, run:

```sh
npm install && npm start
```

Open http://localhost:8000. The start command builds the React client into `dist/` before launching Express. Use `PORT` to override the port. Run `npm test` to check the cleaning rules, metrics, and HTTP endpoint.

The page compares the latest seven calendar days in the data with the preceding seven. Headline cards show requests, error rate with error count, and cost. Select a service to see its metrics, including an **Avg. daily p95** card with reported-day coverage for both windows. The daily latency chart leaves gaps at missing readings. A needs-attention banner explains which services breached the latency rule, and data-quality notes show the corrections and review warnings.

The latency cards and table average the reported daily p95 values. A true weekly p95 requires request-level samples or mergeable latency histograms. The API snapshot is available at `/api/dashboard`.

## Cleaning decisions

`service-usage.json` is the read-only source. The cleaning module returns cleaned records and an audit log with source record numbers and before/after values where applicable.

| Decision | Treatment |
|---|---|
| October 12 duplicate | Keep the first identical `payments-api` record and log the dropped copy so its requests, errors, and cost count once. |
| October 19 service label | Relabel `Payments-API` as `web-gateway`. The date already has a regular payments row, and the suspect row's metrics match the gateway. |
| October 9 search cost | Use +$130.28. At 273,809 requests, the positive value is about $0.476 per 1,000 requests, within the $0.475–$0.525 range on the other 29 days. The file has no billing details to distinguish a sign error from a real credit. The note shows raw −$130.28 and says “suspected sign error, confirm with billing”. |
| Two missing p95 readings | Keep October 5 `media-resize` and October 15 `auth-api` in requests, errors, and cost totals. Keep p95 null and break the corresponding chart lines. |
| Date order | Sort cleaned records by date so the chart and date comparisons follow calendar order. Log the positions that moved. |

New unknown service names, missing or duplicate service-day records, and negative costs produce review warnings. Unknown services and ambiguous duplicate days are kept in the cleaned data and omitted from dashboard totals pending review.

## Degradation rule

For each service, compare its latest seven calendar days with the median of its non-null daily p95 readings before that window. Require at least six historical readings and six readings in the latest window. Flag latency as getting worse when at least five of the latest seven days are at least 20% above the historical median.

Error rate is supporting evidence. It is calculated as total errors divided by total requests in each comparison window. In the supplied snapshot, only `search` flags, first in the window ending October 25. The chart marks the rise beginning on October 21.

## With more time

Keep alert state and freeze a service's baseline while its alert is active. A prolonged slowdown can gradually raise the historical median, so a frozen baseline would keep the alert tied to the performance that triggered it until the service recovers.
