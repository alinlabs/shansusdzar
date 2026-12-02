import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import {
  handleCloudflareWorkerDataRequest,
  redactAdminUserRecord,
  resolveDataApiRoute,
} from '../../src/lib/data-api-router';

import { createSqlWorkerSession, loadSqlSeedFixtures } from '../helpers/sql-test-fixtures';

test('resolveDataApiRoute exposes health, public manifest, bootstrap, and public item lookup cleanly from SQLite bootstrap', async () => {
  const { publicBootstrap } = await loadSqlSeedFixtures();

  const health = resolveDataApiRoute({ method: 'GET', pathname: '/api/health' });
  assert.equal(health.status, 200);
  assert.equal((health.body as { sqlTarget: string }).sqlTarget, 'cloudflare-d1');

  const manifest = resolveDataApiRoute({ method: 'GET', pathname: '/api/data' });
  assert.equal(manifest.status, 200);
  const listedResources = (manifest.body as { resources: Array<{ resource: string }> }).resources.map(
    (r) => r.resource
  );
  assert.ok(listedResources.includes('products'));
  assert.ok(listedResources.includes('portfolio'));
  assert.equal(listedResources.includes('admin-users'), false);
  assert.equal(listedResources.includes('projects'), false);

  const bootstrap = resolveDataApiRoute({
    method: 'GET',
    pathname: '/api/data/bootstrap',
    bootstrap: publicBootstrap,
  });
  assert.equal(bootstrap.status, 200);
  const bootstrapJson = JSON.stringify(bootstrap.body);
  assert.equal(bootstrapJson.includes('kataSandi'), false);
  assert.equal(bootstrapJson.includes('admin123'), false);

  const productBySlug = resolveDataApiRoute({
    method: 'GET',
    pathname: '/api/data/products/kitchen-set',
    bootstrap: publicBootstrap,
  });
  assert.equal(productBySlug.status, 200);
  assert.equal(
    (productBySlug.body as { item: { id: string } }).item.id,
    'katalog-kitchen-set-01'
  );

  // Worker Request/Response adapter parity
  const workerRes = await handleCloudflareWorkerDataRequest(
    new Request('https://shansusdzar.com/api/data/payment-scheme'),
    publicBootstrap
  );
  assert.equal(workerRes.status, 200);
  const workerPayload = (await workerRes.json()) as {
    ok: boolean;
    data: { tahapan: Array<{ id: string }> };
  };
  assert.equal(workerPayload.ok, true);
  assert.equal(workerPayload.data.tahapan.length, 4);

  // Live SQLite + cloudflare/worker.js integration
  const session = await createSqlWorkerSession();
  try {
    const sqlSchemeRes = await session.fetchImpl('https://shansusdzar.com/api/data/payment-scheme');
    assert.equal(sqlSchemeRes.status, 200);
    const sqlSchemeJson = (await sqlSchemeRes.json()) as {
      ok: boolean;
      data: { tahapan: Array<{ id: string }> };
    };
    assert.equal(sqlSchemeJson.ok, true);
    assert.equal(sqlSchemeJson.data.tahapan.length, 4);
  } finally {
    session.close();
  }
});

test('resolveDataApiRoute blocks private/credential endpoints, handles 404/405, and redacts user fields', () => {
  const privateResources = [
    '/api/data/admin-users',
    '/api/data/admin-users/usr-hilman',
    '/api/data/projects',
    '/api/data/transactions',
    '/api/data/artisan-contracts',
    '/api/data/analytics',
  ];

  for (const pathname of privateResources) {
    const res = resolveDataApiRoute({ method: 'GET', pathname });
    assert.equal(res.status, 403, `Expected 403 on private endpoint ${pathname}`);
    assert.equal(res.headers['Cache-Control'], 'no-store');
  }

  const unknown = resolveDataApiRoute({ method: 'GET', pathname: '/api/data/tidak-ada' });
  assert.equal(unknown.status, 404);

  const badEncoding = resolveDataApiRoute({ method: 'GET', pathname: '/api/data/products/%E0%A4%A' });
  assert.equal(badEncoding.status, 404);

  const methodBlocked = resolveDataApiRoute({ method: 'POST', pathname: '/api/data/products' });
  assert.equal(methodBlocked.status, 405);

  const redacted = redactAdminUserRecord({
    id: 'usr-1',
    nama: 'Admin',
    email: 'admin@shansusdzar.com',
    kataSandi: 'rahasia',
  });
  assert.equal('kataSandi' in redacted, false);
  assert.equal(redacted.hasPasswordConfigured, true);
});

test('Express createApp serves /api/health and /api/data/* cleanly without SPA HTML fallback', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  const { createApp } = await import('../../server.ts');
  const app = await createApp({ isProduction: true });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.match(healthRes.headers.get('content-type') ?? '', /application\/json/);
    const healthJson = (await healthRes.json()) as { ok: boolean; sqlTarget: string };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.sqlTarget, 'cloudflare-d1');

    const adminBlockedRes = await fetch(`${baseUrl}/api/data/admin-users`);
    assert.equal(adminBlockedRes.status, 401);

    const missingApiRes = await fetch(`${baseUrl}/api/unknown-endpoint`);
    assert.equal(missingApiRes.status, 404);
    assert.match(missingApiRes.headers.get('content-type') ?? '', /application\/json/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    process.env.NODE_ENV = prevNodeEnv;
  }
});
