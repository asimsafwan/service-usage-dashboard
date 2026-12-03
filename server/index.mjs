import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { cleanUsage } from './cleaning.mjs';
import { buildDashboard } from './metrics.mjs';

export async function createApp() {
  const source = await readFile(new URL('../service-usage.json', import.meta.url), 'utf8');
  const dashboard = buildDashboard(cleanUsage(JSON.parse(source)));
  const app = express();
  app.get('/api/dashboard', (_request, response) => response.json(dashboard));
  app.use('/assets', express.static(fileURLToPath(new URL('../dist/', import.meta.url))));
  app.get('/', (_request, response) => {
    response.sendFile(fileURLToPath(new URL('../client/index.html', import.meta.url)));
  });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = process.env.PORT ?? 8000;
  const app = await createApp();
  app.listen(port, () => console.log(`Dashboard API listening on http://localhost:${port}/api/dashboard`));
}
