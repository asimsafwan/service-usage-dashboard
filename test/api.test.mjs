import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../server/index.mjs';

test('serves the dashboard with service data and cleaning notes', async t => {
  const app = await createApp();
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  }));
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<title>Service usage<\/title>/);
  const response = await fetch(baseUrl + '/api/dashboard');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/json/);
  const dashboard = await response.json();
  assert.equal(dashboard.latestDate, '2026-10-30');
  assert.equal(dashboard.services.length, 8);
  assert.equal(dashboard.auditLog.find(entry => entry.action === 'correct_cost_sign').before, -130.28);
});
