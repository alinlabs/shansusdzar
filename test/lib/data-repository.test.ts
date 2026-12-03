import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDataResourceUrl,
  changeRemotePassword,
  clearRemoteAuthToken,
  fetchAdminBootstrapBundle,
  fetchDataResource,
  fetchPublicBootstrapBundle,
  fetchRemoteCurrentUser,
  fetchRemoteSyncState,
  getActiveSessionUserId,
  getRemoteAuthToken,
  isRemoteSessionActive,
  loginWithRemoteApi,
  logoutRemoteApi,
  resolveDataApiConfig,
  setActiveSessionUserId,
  setRemoteAuthToken,
  setRemoteCookieSessionActive,
  setupRemotePassword,
  updateDataResource,
} from '../../src/lib/data-repository';
import { fetchProductCatalog } from '../../src/lib/product-catalog';

import { createSqlWorkerSession } from '../helpers/sql-test-fixtures';

test('resolveDataApiConfig defaults to remote SQL API mode and normalizes trailing slashes', () => {
  const defaults = resolveDataApiConfig({ mode: undefined, baseUrl: undefined });
  assert.equal(defaults.mode, 'remote');
  assert.equal(defaults.baseUrl, '/api/data');

  const custom = resolveDataApiConfig({
    mode: 'remote',
    baseUrl: 'https://api.shansusdzar.com/api/data/',
  });
  assert.equal(custom.mode, 'remote');
  assert.equal(custom.baseUrl, 'https://api.shansusdzar.com/api/data');
  assert.equal(
    buildDataResourceUrl('products', custom.baseUrl, 'Kitchen Set'),
    'https://api.shansusdzar.com/api/data/products/Kitchen%20Set'
  );
  assert.equal(
    buildDataResourceUrl('projects', custom.baseUrl, undefined, { mine: true, status: 'Produksi' }),
    'https://api.shansusdzar.com/api/data/projects?mine=1&status=Produksi'
  );
  assert.equal(
    buildDataResourceUrl('transactions', custom.baseUrl, undefined, { createdBy: 'usr-fajar' }),
    'https://api.shansusdzar.com/api/data/transactions?createdBy=usr-fajar'
  );
  assert.equal(
    buildDataResourceUrl('bootstrap', custom.baseUrl, undefined, {
      ifVersion: 7,
      rv: { products: 3, faqs: 2 },
    }),
    'https://api.shansusdzar.com/api/data/bootstrap?ifVersion=7&rv=faqs%3A2%2Cproducts%3A3'
  );
  assert.equal(
    buildDataResourceUrl('sync-state', custom.baseUrl),
    'https://api.shansusdzar.com/api/data/sync-state'
  );
});

test('fetchDataResource and fetchPublicBootstrapBundle load seeded records from SQLite Worker and handle offline fallback cleanly', async () => {
  const session = await createSqlWorkerSession();
  try {
    const sqlCatalog = await fetchProductCatalog({
      mode: 'remote',
      baseUrl: 'http://127.0.0.1:3000/api/data',
      fetchImpl: session.fetchImpl,
    });
    assert.equal(sqlCatalog.status, 'success');
    if (sqlCatalog.status === 'success') {
      assert.equal(sqlCatalog.catalog.daftarProduk.length, 20);
    }

    const sqlBootstrap = await fetchPublicBootstrapBundle({
      configOverride: { mode: 'remote', baseUrl: 'http://127.0.0.1:3000/api/data' },
      fetchImpl: session.fetchImpl,
    });
    assert.equal(sqlBootstrap.source, 'remote');
    assert.equal(sqlBootstrap.data.products.daftarProduk.length, 20);
    assert.equal(sqlBootstrap.data.paymentScheme.length, 4);
  } finally {
    session.close();
  }

  let requestedUrl = '';
  const mockRemoteOk: typeof fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(
      JSON.stringify({
        ok: true,
        data: [{ id: 'faq-remote-1', pertanyaan: 'Tanya jauh', jawaban: 'Jawab', kategori: 'Umum', urutan: 1, terbit: true }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const remoteFaq = await fetchDataResource({
    resource: 'faqs',
    configOverride: { mode: 'remote', baseUrl: 'https://workers.example/api/data' },
    fetchImpl: mockRemoteOk,
    localFallback: () => [],
  });
  assert.equal(requestedUrl, 'https://workers.example/api/data/faqs');
  assert.equal(remoteFaq.source, 'remote');
  assert.equal(remoteFaq.data.length, 1);

  // Jaringan terputus / HTTP 503 -> harus fallback bersih ke struktur kosong (diisi oleh cache IndexedDB di browser)
  const failingFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ ok: false }), { status: 503 });

  const bootstrapFallback = await fetchPublicBootstrapBundle({
    configOverride: { mode: 'remote', baseUrl: 'https://workers.example/api/data' },
    fetchImpl: failingFetch,
  });
  assert.equal(bootstrapFallback.source, 'fallback-local');
  assert.equal(bootstrapFallback.data.products.daftarProduk.length, 0);
  assert.equal(bootstrapFallback.data.paymentScheme.length, 0);
});

test('remote auth helpers manage in-memory token cleanly and call setup-password, login, change-password, and admin-bootstrap', async () => {
  clearRemoteAuthToken();
  setActiveSessionUserId(null);
  assert.equal(getRemoteAuthToken(), null);
  assert.equal(getActiveSessionUserId(), null);

  const mockUser = {
    id: 'usr-owner-1',
    nama: 'Owner Shansus',
    email: 'shansusdzar@gmail.com',
    isOwner: true,
    divisi: 'Owner',
    akses: [],
    loginTerakhir: '2026-12-02T00:00:00.000Z',
  };

  const calls: Array<{ url: string; authHeader: string | null }> = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, authHeader: headers.get('Authorization') });

    if (url.endsWith('/auth/login')) {
      return new Response(
        JSON.stringify({ ok: false, requiresPasswordSetup: true, error: 'Aktivasi diperlukan' }),
        { status: 409, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.endsWith('/auth/setup-password')) {
      return new Response(
        JSON.stringify({ ok: true, token: 'jwt-memory-token-1', user: mockUser }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.endsWith('/auth/change-password')) {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/data/admin-bootstrap?mine=1')) {
      return new Response(
        JSON.stringify({
          ok: true,
          data: {
            schemaVersion: 1,
            generatedAt: '2026-12-02T00:00:00.000Z',
            user: mockUser,
            projects: [],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: false }), { status: 404 });
  };

  const loginRes = await loginWithRemoteApi('shansusdzar@gmail.com', 'Sandi#123', {
    configOverride: { mode: 'remote', baseUrl: 'https://app.shansusdzar.workers.dev/api/data' },
    fetchImpl: mockFetch,
  });
  assert.equal(loginRes.ok, false);
  if (!loginRes.ok) {
    assert.equal(loginRes.requiresPasswordSetup, true);
  }

  const setupRes = await setupRemotePassword('shansusdzar@gmail.com', 'SandiBaru#123', {
    configOverride: { mode: 'remote', baseUrl: 'https://app.shansusdzar.workers.dev/api/data' },
    fetchImpl: mockFetch,
  });
  assert.equal(setupRes.ok, true);
  assert.equal(getRemoteAuthToken(), 'jwt-memory-token-1');
  assert.equal(getActiveSessionUserId(), 'usr-owner-1');

  const changeRes = await changeRemotePassword('SandiBaru#123', 'SandiUltra#456', {
    configOverride: { mode: 'remote', baseUrl: 'https://app.shansusdzar.workers.dev/api/data' },
    fetchImpl: mockFetch,
  });
  assert.equal(changeRes.ok, true);

  const bootRes = await fetchAdminBootstrapBundle({
    mine: true,
    configOverride: { mode: 'remote', baseUrl: 'https://app.shansusdzar.workers.dev/api/data' },
    fetchImpl: mockFetch,
  });
  assert.equal(bootRes.ok, true);
  assert.equal(calls.at(-1)?.authHeader, 'Bearer jwt-memory-token-1');

  setRemoteAuthToken('  tok-trim  ');
  assert.equal(getRemoteAuthToken(), 'tok-trim');
  clearRemoteAuthToken();
  setActiveSessionUserId(null);
  assert.equal(getRemoteAuthToken(), null);
});

test('remote cookie session helpers allow credentialed /auth/me and /admin-bootstrap on reload and clear on logoutRemoteApi', async () => {
  clearRemoteAuthToken();
  setActiveSessionUserId(null);

  const mockUser = {
    id: 'usr-owner-1',
    nama: 'Owner Shansus',
    email: 'shansusdzar@gmail.com',
    isOwner: true,
    divisi: 'Owner',
    akses: [],
    loginTerakhir: '2026-12-02T00:00:00.000Z',
  };

  const recorded: Array<{ url: string; credentials?: RequestCredentials; method?: string }> = [];
  const mockCookieFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    recorded.push({ url, credentials: init?.credentials, method: init?.method });

    if (url.endsWith('/auth/me')) {
      return new Response(JSON.stringify({ ok: true, user: mockUser }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/data/admin-bootstrap')) {
      return new Response(
        JSON.stringify({
          ok: true,
          data: {
            schemaVersion: 1,
            generatedAt: '2026-12-02T00:00:00.000Z',
            user: mockUser,
            projects: [],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.endsWith('/auth/logout')) {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ ok: false }), { status: 404 });
  };

  const meRes = await fetchRemoteCurrentUser({
    allowCookieSession: true,
    configOverride: { mode: 'remote', baseUrl: 'https://app.shansusdzar.workers.dev/api/data' },
    fetchImpl: mockCookieFetch,
  });
  assert.equal(meRes.ok, true);
  assert.equal(isRemoteSessionActive(), true);
  assert.equal(getActiveSessionUserId(), 'usr-owner-1');
  assert.equal(recorded[0]?.credentials, 'include');

  const bootRes = await fetchAdminBootstrapBundle({
    allowCookieSession: true,
    configOverride: { mode: 'remote', baseUrl: 'https://app.shansusdzar.workers.dev/api/data' },
    fetchImpl: mockCookieFetch,
  });
  assert.equal(bootRes.ok, true);
  assert.equal(recorded[1]?.credentials, 'include');

  await logoutRemoteApi({
    configOverride: { mode: 'remote', baseUrl: 'https://app.shansusdzar.workers.dev/api/data' },
    fetchImpl: mockCookieFetch,
  });
  assert.equal(isRemoteSessionActive(), false);
  assert.equal(getActiveSessionUserId(), null);
  assert.equal(recorded[2]?.url, 'https://app.shansusdzar.workers.dev/api/auth/logout');
  assert.equal(recorded[2]?.method, 'POST');
  setRemoteCookieSessionActive(false);
});

test('resolveDataApiConfig routes hosted custom domains and subdomains to Cloudflare Worker while keeping local dev on /api/data', () => {
  assert.equal(resolveDataApiConfig(undefined, 'shansusdzar.com').baseUrl, 'https://app.shansusdzar.workers.dev/api/data');
  assert.equal(resolveDataApiConfig(undefined, 'www.shansusdzar.com').baseUrl, 'https://app.shansusdzar.workers.dev/api/data');
  assert.equal(resolveDataApiConfig(undefined, 'admin.shansusdzar.com').baseUrl, 'https://app.shansusdzar.workers.dev/api/data');
  assert.equal(resolveDataApiConfig(undefined, 'login.shansusdzar.com').baseUrl, 'https://app.shansusdzar.workers.dev/api/data');
  assert.equal(resolveDataApiConfig(undefined, 'shansusdzar.vercel.app').baseUrl, 'https://app.shansusdzar.workers.dev/api/data');
  assert.equal(resolveDataApiConfig(undefined, 'localhost').baseUrl, '/api/data');
  assert.equal(resolveDataApiConfig(undefined, '127.0.0.1').baseUrl, '/api/data');
  assert.equal(resolveDataApiConfig(undefined, 'ais-dev-demo.run.app').baseUrl, '/api/data');
});

test('fetchDataResource and fetchPublicBootstrapBundle emit explicit SQL table load success and failure logs', async () => {
  const originalInfo = console.info;
  const originalError = console.error;
  const infoLogs: string[] = [];
  const errorLogs: string[] = [];

  console.info = (...args: unknown[]) => {
    infoLogs.push(args.map(String).join(' '));
  };
  console.error = (...args: unknown[]) => {
    errorLogs.push(args.map(String).join(' '));
  };

  try {
    const okPortfolioFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ ok: true, data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    await fetchDataResource({
      resource: 'portfolio',
      configOverride: { mode: 'remote', baseUrl: 'https://app.shansusdzar.workers.dev/api/data' },
      fetchImpl: okPortfolioFetch,
      localFallback: () => [],
    });
    assert.ok(infoLogs.includes('Berhasil Load Data portofolio_proyek'));

    const notFoundProductsFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ ok: false, error: 'Not Found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });

    await fetchDataResource({
      resource: 'products',
      configOverride: { mode: 'remote', baseUrl: 'https://shansusdzar.com/api/data' },
      fetchImpl: notFoundProductsFetch,
      localFallback: () => ({ daftarProduk: [] }),
    });
    assert.ok(errorLogs.some((line) => line.includes('Gagal Mengambil Data meta_katalog')));
    assert.ok(errorLogs.some((line) => line.includes('Gagal Mengambil Data produk')));
  } finally {
    console.info = originalInfo;
    console.error = originalError;
  }
});

test('delta sync helpers handle notModified (JSON & HTTP 304), partial bootstrap merging, unchanged mutations, sync-state, and request coalescing', async () => {
  const session = await createSqlWorkerSession();
  try {
    // 1. Live Worker session sync-state + conditional + partial bootstrap
    const state = await fetchRemoteSyncState({
      configOverride: { mode: 'remote', baseUrl: 'http://127.0.0.1:3000/api/data' },
      fetchImpl: session.fetchImpl,
    });
    assert.ok(state && state.ok);
    assert.ok(state.publicVersion >= 1);

    const notModifiedRes = await fetchPublicBootstrapBundle({
      configOverride: { mode: 'remote', baseUrl: 'http://127.0.0.1:3000/api/data' },
      fetchImpl: session.fetchImpl,
      ifVersion: state.publicVersion,
      resourceVersions: state.resourceVersions,
    });
    assert.equal(notModifiedRes.source, 'remote');
    assert.equal(notModifiedRes.notModified, true);
    assert.equal(notModifiedRes.syncVersion, state.publicVersion);

    const partialRes = await fetchPublicBootstrapBundle({
      configOverride: { mode: 'remote', baseUrl: 'http://127.0.0.1:3000/api/data' },
      fetchImpl: session.fetchImpl,
      ifVersion: 0,
      resourceVersions: { ...state.resourceVersions, faqs: 0 },
    });
    assert.equal(partialRes.source, 'remote');
    assert.equal(partialRes.partial, true);
    assert.deepEqual(partialRes.changedResources, ['faqs']);
    assert.ok(Array.isArray(partialRes.data.faqs));
  } finally {
    session.close();
  }

  // 2. HTTP 304 response & unchanged mutation flag handling
  const mock304Fetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('/bootstrap')) {
      return new Response(null, { status: 304, headers: { 'X-Sync-Version': '12' } });
    }
    return new Response(JSON.stringify({ ok: true, unchanged: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  const boot304 = await fetchPublicBootstrapBundle({
    configOverride: { mode: 'remote', baseUrl: 'https://workers.example/api/data' },
    fetchImpl: mock304Fetch,
    ifVersion: 12,
  });
  assert.equal(boot304.source, 'remote');
  assert.equal(boot304.notModified, true);
  assert.equal(boot304.syncVersion, 12);

  const noopMut = await updateDataResource({
    resource: 'faqs',
    itemId: 'faq-1',
    payload: { id: 'faq-1' },
    configOverride: { mode: 'remote', baseUrl: 'https://workers.example/api/data' },
    fetchImpl: mock304Fetch,
    authorizationToken: 'tok-test',
  });
  assert.equal(noopMut.ok, true);
  assert.equal(noopMut.unchanged, true);

  // 3. In-flight request coalescing shares single globalThis.fetch invocation
  const originalFetch = globalThis.fetch;
  let globalFetchCount = 0;
  (globalThis as { fetch: typeof fetch }).fetch = async () => {
    globalFetchCount += 1;
    await new Promise((r) => setTimeout(r, 20));
    return new Response(
      JSON.stringify({
        ok: true,
        publicVersion: 5,
        resourceVersions: { products: 5 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };
  try {
    const [a, b, c] = await Promise.all([
      fetchRemoteSyncState({
        configOverride: { mode: 'remote', baseUrl: 'https://coalesce.example/api/data' },
      }),
      fetchRemoteSyncState({
        configOverride: { mode: 'remote', baseUrl: 'https://coalesce.example/api/data' },
      }),
      fetchRemoteSyncState({
        configOverride: { mode: 'remote', baseUrl: 'https://coalesce.example/api/data' },
      }),
    ]);
    assert.equal(globalFetchCount, 1);
    assert.equal(a?.publicVersion, 5);
    assert.equal(b?.publicVersion, 5);
    assert.equal(c?.publicVersion, 5);
  } finally {
    globalThis.fetch = originalFetch;
  }
});



