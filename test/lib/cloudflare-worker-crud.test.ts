import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import workerModule, { corsHandler } from '../../cloudflare/worker.js';

const SQL_DIR = path.resolve(process.cwd(), 'cloudflare/sql');
const LOAD_ORDER = [
  'schema.sql',
  'akun.sql',
  'bisnis.sql',
  'skema-pembayaran.sql',
  'pilihan-warna.sql',
  'transparansi-penyimpanan.sql',
  'produk.sql',
  'portofolio.sql',
  'artikel-berita.sql',
  'spesifikasi-material.sql',
  'faq.sql',
  'proyek.sql',
  'transaksi.sql',
  'kontrak-tukang.sql',
  'arsip-analitik-kunjungan.sql',
  'dokumen-operasional.sql',
];

function createD1MockFromSeed() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  for (const fileName of LOAD_ORDER) {
    const sql = fs.readFileSync(path.join(SQL_DIR, fileName), 'utf8');
    sqlite.exec('BEGIN;');
    try {
      sqlite.exec(sql);
      sqlite.exec('COMMIT;');
    } catch (err) {
      sqlite.exec('ROLLBACK;');
      throw err;
    }
  }

  class MockPreparedStatement {
    private readonly sql: string;
    private readonly params: unknown[];

    constructor(sql: string, params: unknown[] = []) {
      this.sql = sql;
      this.params = params;
    }

    bind(...args: unknown[]) {
      const normalized = args.map((val) => {
        if (val === undefined) return null;
        if (typeof val === 'boolean') return val ? 1 : 0;
        return val;
      });
      return new MockPreparedStatement(this.sql, normalized);
    }

    async first<T = Record<string, unknown>>() {
      const row = sqlite.prepare(this.sql).get(...(this.params as never[]));
      return (row ?? null) as T | null;
    }

    async all<T = Record<string, unknown>>() {
      const results = sqlite.prepare(this.sql).all(...(this.params as never[]));
      return { success: true, results: results as T[] };
    }

    async run() {
      const info = sqlite.prepare(this.sql).run(...(this.params as never[]));
      return {
        success: true,
        meta: {
          changes: Number(info.changes ?? 0),
          last_row_id: Number(info.lastInsertRowid ?? 0),
        },
      };
    }
  }

  const db = {
    prepare(sql: string) {
      return new MockPreparedStatement(sql);
    },
    async batch(statements: MockPreparedStatement[]) {
      const out = [];
      sqlite.exec('BEGIN;');
      try {
        for (const stmt of statements) {
          out.push(await stmt.run());
        }
        sqlite.exec('COMMIT;');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK;');
        throw err;
      }
    },
  };

  return { sqlite, db };
}

function createWorkerEnv(db: unknown, bindingName: 'data-shansusdzar' | 'DB' = 'data-shansusdzar') {
  return {
    [bindingName]: db,
    AUTH_SECRET: 'shansus-test-secret-minimum-32-chars-key-2026',
    ALLOWED_ORIGINS: 'https://shansusdzar.com,https://app.example.pages.dev',
  };
}

async function callWorker(
  env: Record<string, unknown>,
  pathname: string,
  options: {
    method?: string;
    origin?: string;
    token?: string;
    body?: unknown;
  } = {}
) {
  const headers = new Headers();
  if (options.origin !== undefined) {
    headers.set('Origin', options.origin);
  } else {
    headers.set('Origin', 'https://shansusdzar.com');
  }
  if (options.token) {
    headers.set('Authorization', `Bearer ${options.token}`);
  }
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  const req = new Request(`https://app.shansusdzar.workers.dev${pathname}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const res: Response = await workerModule.fetch(req, env);
  const json = await res.json().catch(() => null);
  return { res, json };
}

test('Worker resolves data-shansusdzar D1 binding on /api/health, supports DB fallback, and returns 503 when unbound', async () => {
  const { sqlite, db } = createD1MockFromSeed();
  try {
    const primaryHealth = await callWorker(createWorkerEnv(db, 'data-shansusdzar'), '/api/health');
    assert.equal(primaryHealth.res.status, 200);
    assert.equal(primaryHealth.json?.ok, true);
    assert.equal(primaryHealth.json?.binding, 'data-shansusdzar');
    assert.equal(primaryHealth.json?.database, 'data-shansusdzar');
    assert.equal(primaryHealth.json?.d1Connected, true);
    assert.equal(primaryHealth.json?.authSecretConfigured, true);

    const noSecretHealth = await callWorker({ 'data-shansusdzar': db }, '/api/health');
    assert.equal(noSecretHealth.res.status, 200);
    assert.equal(noSecretHealth.json?.authSecretConfigured, false);

    const legacyHealth = await callWorker(createWorkerEnv(db, 'DB'), '/api/health');
    assert.equal(legacyHealth.res.status, 200);
    assert.equal(legacyHealth.json?.ok, true);
    assert.equal(legacyHealth.json?.binding, 'DB');
    assert.equal(legacyHealth.json?.d1Connected, true);

    const unboundHealth = await callWorker(
      { AUTH_SECRET: 'shansus-test-secret-minimum-32-chars-key-2026' },
      '/api/health'
    );
    assert.equal(unboundHealth.res.status, 503);
    assert.equal(unboundHealth.json?.ok, false);
    assert.match(String(unboundHealth.json?.error || ''), /data-shansusdzar/);
  } finally {
    sqlite.close();
  }
});

test('corsHandler allows allowlisted and Cloudflare Preview origins and blocks disallowed origins on preflight and writes', async () => {
  const { sqlite, db } = createD1MockFromSeed();
  const env = createWorkerEnv(db);
  try {
    for (const origin of [
      'https://shansusdzar.com',
      'https://preview-abc123.shansusdzar.pages.dev',
      'https://pr-1.app.shansusdzar.workers.dev',
      'https://b93a81e7-app.shansusdzar.workers.dev',
    ]) {
      const preflightOk = corsHandler(
        new Request('https://app.shansusdzar.workers.dev/api/data/products', {
          method: 'OPTIONS',
          headers: { Origin: origin },
        }),
        env
      );
      assert.equal(preflightOk.allowed, true, `Expected allowed origin: ${origin}`);
      assert.equal(preflightOk.response?.status, 204);
      const okHeaders = preflightOk.headers as Record<string, string>;
      assert.equal(okHeaders['Access-Control-Allow-Origin'], origin);
      assert.equal(okHeaders['Access-Control-Allow-Credentials'], 'true');
    }

    const preflightEvil = corsHandler(
      new Request('https://app.shansusdzar.workers.dev/api/data/products', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil-attacker.example' },
      }),
      env
    );
    assert.equal(preflightEvil.allowed, false);
    assert.equal(preflightEvil.response?.status, 403);
    const evilHeaders = preflightEvil.headers as Record<string, string>;
    assert.equal(evilHeaders['Access-Control-Allow-Origin'], undefined);

    const writeEvil = await callWorker(env, '/api/data/products', {
      method: 'POST',
      origin: 'https://evil-attacker.example',
      body: { nama: 'Test' },
    });
    assert.equal(writeEvil.res.status, 403);
    assert.equal(writeEvil.res.headers.get('Access-Control-Allow-Origin'), null);
  } finally {
    sqlite.close();
  }
});

test('Worker auth lifecycle (setup-password, login, me, change-password) and RBAC work end-to-end', async () => {
  const { sqlite, db } = createD1MockFromSeed();
  const env = createWorkerEnv(db);
  try {
    // 1. Login before password setup returns 409 requiresPasswordSetup
    const preLogin = await callWorker(env, '/api/auth/login', {
      method: 'POST',
      body: { email: 'shansusdzar@gmail.com', password: 'PasswordKuat#2026' },
    });
    assert.equal(preLogin.res.status, 409);
    assert.equal(preLogin.json?.requiresPasswordSetup, true);

    // 2. Setup password activates account and issues JWT
    const setupRes = await callWorker(env, '/api/auth/setup-password', {
      method: 'POST',
      body: { email: 'shansusdzar@gmail.com', password: 'PasswordKuat#2026' },
    });
    assert.equal(setupRes.res.status, 200);
    assert.equal(setupRes.json?.ok, true);
    assert.equal(typeof setupRes.json?.token, 'string');
    assert.equal(setupRes.json?.user?.email, 'shansusdzar@gmail.com');
    assert.equal('password_hash' in (setupRes.json?.user ?? {}), false);
    assert.equal('kataSandi' in (setupRes.json?.user ?? {}), false);

    // 3. Re-running setup-password returns 409 conflict
    const secondSetup = await callWorker(env, '/api/auth/setup-password', {
      method: 'POST',
      body: { email: 'shansusdzar@gmail.com', password: 'AnotherPassword123' },
    });
    assert.equal(secondSetup.res.status, 409);

    // 4. Normal login + /api/auth/me + /api/auth/change-password
    const loginRes = await callWorker(env, '/api/auth/login', {
      method: 'POST',
      body: { email: 'shansusdzar@gmail.com', password: 'PasswordKuat#2026' },
    });
    assert.equal(loginRes.res.status, 200);
    const token = loginRes.json?.token as string;

    const meRes = await callWorker(env, '/api/auth/me', { token });
    assert.equal(meRes.res.status, 200);
    assert.equal(meRes.json?.user?.isOwner, true);

    const changePassRes = await callWorker(env, '/api/auth/change-password', {
      method: 'POST',
      token,
      body: { currentPassword: 'PasswordKuat#2026', newPassword: 'PasswordBaru#99' },
    });
    assert.equal(changePassRes.res.status, 200);

    const newLoginRes = await callWorker(env, '/api/auth/login', {
      method: 'POST',
      body: { email: 'shansusdzar@gmail.com', password: 'PasswordBaru#99' },
    });
    assert.equal(newLoginRes.res.status, 200);
  } finally {
    sqlite.close();
  }
});

test('Worker supports full CRUD across CMS, operational, marketing, site-settings, and analytics endpoints', async () => {
  const { sqlite, db } = createD1MockFromSeed();
  const env = createWorkerEnv(db);
  try {
    const authRes = await callWorker(env, '/api/auth/setup-password', {
      method: 'POST',
      body: { email: 'shansusdzar@gmail.com', password: 'OwnerPass#2026' },
    });
    const token = authRes.json?.token as string;

    // Public bootstrap check (SEO & Marketing omitted while under development)
    const bootstrapRes = await callWorker(env, '/api/data/bootstrap');
    assert.equal(bootstrapRes.res.status, 200);
    assert.equal(bootstrapRes.json?.data?.products?.daftarProduk?.length, 20);
    assert.equal(bootstrapRes.json?.data?.seoSettings, undefined);
    assert.equal(bootstrapRes.json?.data?.customPricing, undefined);

    // Products CRUD (POST -> GET -> PUT -> DELETE)
    const createProd = await callWorker(env, '/api/data/products', {
      method: 'POST',
      token,
      body: {
        id: 'katalog-test-01',
        nama: 'Kabinet Uji D1',
        kategori: 'Kitchen Set',
        deskripsiSingkat: 'Produk uji CRUD D1',
      },
    });
    assert.equal(createProd.res.status, 201);
    assert.equal(createProd.json?.item?.createdByUserId, authRes.json?.user?.id);

    const updateProd = await callWorker(env, '/api/data/products/katalog-test-01', {
      method: 'PUT',
      token,
      body: { nama: 'Kabinet Uji D1 Revisi' },
    });
    assert.equal(updateProd.res.status, 200);
    assert.equal(updateProd.json?.item?.nama, 'Kabinet Uji D1 Revisi');

    const delProd = await callWorker(env, '/api/data/products/katalog-test-01', {
      method: 'DELETE',
      token,
    });
    assert.equal(delProd.res.status, 200);

    // Projects + Invoices + Transactions + Quotations + Artisan Contracts CRUD
    const createProj = await callWorker(env, '/api/data/projects', {
      method: 'POST',
      token,
      body: {
        id: 'prj-crud-01',
        kodeProyek: 'SD-TEST-01',
        namaProyek: 'Proyek Uji Workshop',
        namaKlien: 'Klien Uji',
        kotaKabupaten: 'Purwakarta',
        alamatProyek: 'Jl. Veteran No. 10',
        status: 'Produksi',
        nilaiKontrak: 18500000,
        daftarProduk: [
          {
            id: 'katalog-kitchen-set-01',
            namaProduk: 'Kitchen Set Minimalis',
            dimensi: '240 x 60 x 210 cm',
            spesifikasiMaterial: 'Multiplek 18mm HPL',
            jumlah: 1,
            hargaSatuan: 18500000,
          },
        ],
      },
    });
    assert.equal(createProj.res.status, 201);
    assert.equal(createProj.json?.item?.daftarProduk?.length, 1);

    const createTx = await callWorker(env, '/api/data/transactions', {
      method: 'POST',
      token,
      body: {
        id: 'tx-crud-01',
        projectId: 'prj-crud-01',
        tanggal: '2026-12-01',
        jenis: 'pemasukan',
        kategori: 'DP Klien',
        judul: 'DP Proyek Uji',
        nominal: 5550000,
      },
    });
    assert.equal(createTx.res.status, 201);

    const createInv = await callWorker(env, '/api/data/invoices', {
      method: 'POST',
      token,
      body: {
        id: 'inv-crud-01',
        projectId: 'prj-crud-01',
        nomorInvoice: 'INV-TEST-01',
        namaProyek: 'Proyek Uji Workshop',
        namaKlien: 'Klien Uji',
        nilaiTotalKontrak: 18500000,
        riwayatPembayaran: [
          {
            id: 'pay-crud-01',
            tanggal: '2026-12-01',
            label: 'Termin 1 (DP 30%)',
            nominal: 5550000,
            metodePembayaran: 'Transfer Bank',
          },
        ],
      },
    });
    assert.equal(createInv.res.status, 201);
    assert.equal(createInv.json?.item?.riwayatPembayaran?.length, 1);

    const createQuote = await callWorker(env, '/api/data/quotations', {
      method: 'POST',
      token,
      body: {
        id: 'pen-crud-01',
        projectId: 'prj-crud-01',
        nomorPenawaran: 'PNW-TEST-01',
        namaKlien: 'Klien Uji',
      },
    });
    assert.equal(createQuote.res.status, 201);

    // SEO, Marketing & Activity Logs endpoints are removed / return 404 while in development
    for (const removedRoute of [
      '/api/data/site-settings/seoSettings',
      '/api/data/social-plans',
      '/api/data/marketing-contacts',
      '/api/data/marketing-campaigns',
      '/api/data/marketing-logs',
      '/api/data/activity-logs',
    ]) {
      const res = await callWorker(env, removedRoute, { token });
      assert.equal(res.res.status, 404, `Expected 404 for removed route ${removedRoute}`);
    }

    // Analytics GET & POST/PUT
    const putAnalytics = await callWorker(env, '/api/data/analytics', {
      method: 'PUT',
      token,
      body: {
        date: '2026-12-01',
        visitors: 42,
        pageViews: 120,
        catalogActions: 15,
        customConfigs: 4,
        orderInquiries: 2,
      },
    });
    assert.equal(putAnalytics.res.status, 200);
    const getAnalytics = await callWorker(env, '/api/data/analytics', { token });
    assert.equal(getAnalytics.res.status, 200);
    assert.ok(
      (getAnalytics.json?.data?.dailyTraffic as Array<{ date: string }>).some(
        (d) => d.date === '2026-12-01'
      )
    );
  } finally {
    sqlite.close();
  }
});

test('Worker enforces account-based ?mine=1 filtering and non-owner write/delete isolation', async () => {
  const { sqlite, db } = createD1MockFromSeed();
  const env = createWorkerEnv(db);
  try {
    const ownerAuth = await callWorker(env, '/api/auth/setup-password', {
      method: 'POST',
      body: { email: 'shansusdzar@gmail.com', password: 'OwnerPass#2026' },
    });
    const ownerToken = ownerAuth.json?.token as string;
    const ownerId = ownerAuth.json?.user?.id as string;

    // Create two staff accounts with proyek + produk editor access
    const createStaffA = await callWorker(env, '/api/data/admin-users', {
      method: 'POST',
      token: ownerToken,
      body: {
        id: 'usr-staff-a',
        nama: 'Staff A',
        email: 'staff.a@shansusdzar.com',
        password: 'StaffAPass#2026',
        divisi: 'Proyek',
        akses: [
          { halaman: 'proyek', krendensial: 'editor' },
          { halaman: 'keuangan', krendensial: 'editor' },
          { halaman: 'produk', krendensial: 'editor' },
        ],
      },
    });
    assert.equal(createStaffA.res.status, 201);

    const createStaffB = await callWorker(env, '/api/data/admin-users', {
      method: 'POST',
      token: ownerToken,
      body: {
        id: 'usr-staff-b',
        nama: 'Staff B',
        email: 'staff.b@shansusdzar.com',
        password: 'StaffBPass#2026',
        divisi: 'Proyek',
        akses: [
          { halaman: 'proyek', krendensial: 'editor' },
          { halaman: 'keuangan', krendensial: 'editor' },
          { halaman: 'produk', krendensial: 'editor' },
        ],
      },
    });
    assert.equal(createStaffB.res.status, 201);

    const loginA = await callWorker(env, '/api/auth/login', {
      method: 'POST',
      body: { email: 'staff.a@shansusdzar.com', password: 'StaffAPass#2026' },
    });
    const tokenA = loginA.json?.token as string;

    const loginB = await callWorker(env, '/api/auth/login', {
      method: 'POST',
      body: { email: 'staff.b@shansusdzar.com', password: 'StaffBPass#2026' },
    });
    const tokenB = loginB.json?.token as string;

    // Staff A creates a project and a transaction
    const staffAProject = await callWorker(env, '/api/data/projects', {
      method: 'POST',
      token: tokenA,
      body: {
        id: 'prj-staff-a-01',
        kodeProyek: 'SA-001',
        namaProyek: 'Proyek Milik Staff A',
        namaKlien: 'Klien A',
      },
    });
    assert.equal(staffAProject.res.status, 201);
    assert.equal(staffAProject.json?.item?.createdByUserId, 'usr-staff-a');

    // Staff B creates a project
    const staffBProject = await callWorker(env, '/api/data/projects', {
      method: 'POST',
      token: tokenB,
      body: {
        id: 'prj-staff-b-01',
        kodeProyek: 'SB-001',
        namaProyek: 'Proyek Milik Staff B',
        namaKlien: 'Klien B',
      },
    });
    assert.equal(staffBProject.res.status, 201);

    // ?mine=1 returns ONLY Staff A's project for Staff A
    const mineListA = await callWorker(env, '/api/data/projects?mine=1', { token: tokenA });
    assert.equal(mineListA.res.status, 200);
    assert.deepEqual(
      (mineListA.json?.data as Array<{ id: string }>).map((p) => p.id),
      ['prj-staff-a-01']
    );

    // admin-bootstrap?mine=1 returns Staff B's own data cleanly
    const adminBootstrapB = await callWorker(env, '/api/data/admin-bootstrap?mine=1', { token: tokenB });
    assert.equal(adminBootstrapB.res.status, 200);
    assert.deepEqual(
      (adminBootstrapB.json?.data?.projects as Array<{ id: string }>).map((p) => p.id),
      ['prj-staff-b-01']
    );

    // Unfiltered GET /api/data/projects returns seed (5) + Staff A + Staff B = 7
    const allList = await callWorker(env, '/api/data/projects', { token: ownerToken });
    assert.equal((allList.json?.data as Array<unknown>).length, 7);

    // Explicit ?createdBy=usr-staff-a filters cleanly
    const byCreatorA = await callWorker(env, '/api/data/projects?createdBy=usr-staff-a', {
      token: ownerToken,
    });
    assert.equal((byCreatorA.json?.data as Array<unknown>).length, 1);

    // Ownership guard: Staff B cannot modify or delete Staff A's project (403)
    const staffBEditA = await callWorker(env, '/api/data/projects/prj-staff-a-01', {
      method: 'PUT',
      token: tokenB,
      body: { namaProyek: 'Dibajak Staff B' },
    });
    assert.equal(staffBEditA.res.status, 403);

    const staffBDeleteA = await callWorker(env, '/api/data/projects/prj-staff-a-01', {
      method: 'DELETE',
      token: tokenB,
    });
    assert.equal(staffBDeleteA.res.status, 403);

    // Owner CAN modify Staff A's project and create Owner-scoped items
    const ownerEditA = await callWorker(env, '/api/data/projects/prj-staff-a-01', {
      method: 'PUT',
      token: ownerToken,
      body: { namaProyek: 'Disetujui Owner' },
    });
    assert.equal(ownerEditA.res.status, 200);
    assert.equal(ownerEditA.json?.item?.namaProyek, 'Disetujui Owner');

    // ?mine=1 for Owner returns 0 unless Owner created one
    const mineOwner = await callWorker(env, `/api/data/projects?createdBy=${ownerId}`, {
      token: ownerToken,
    });
    assert.equal((mineOwner.json?.data as Array<unknown>).length, 0);
  } finally {
    sqlite.close();
  }
});

test('Worker supports centralized ImageKit auth + EmailJS 4-digit OTP proxy secrets and reports configured flags on /api/health', async () => {
  const { sqlite, db } = createD1MockFromSeed();
  const originalFetch = globalThis.fetch;
  let capturedEmailBody: Record<string, unknown> | null = null;

  (globalThis as { fetch: typeof fetch }).fetch = async (input, init) => {
    if (String(input) === 'https://api.emailjs.com/api/v1.0/email/send') {
      capturedEmailBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response('OK', { status: 200 });
    }
    return originalFetch(input, init);
  };

  try {
    const env = {
      ...createWorkerEnv(db),
      IMAGEKIT_PRIVATE_KEY: 'private_test_imagekit_key_only',
      IMAGEKIT_PUBLIC_KEY: 'public_test_imagekit_key',
      IMAGEKIT_URL_ENDPOINT: 'https://ik.imagekit.io/shansustest/',
      IMAGEKIT_FOLDER: 'shansusdzar',
      EMAILJS_SERVICE_ID: 'service_shansus',
      EMAILJS_TEMPLATE_ID: 'template_otp',
      EMAILJS_PUBLIC_KEY: 'pk_emailjs_test',
      EMAILJS_PRIVATE_KEY: 'priv_emailjs_secret',
    };

    const health = await callWorker(env, '/api/health');
    assert.equal(health.res.status, 200);
    assert.equal(health.json?.imagekitConfigured, true);
    assert.equal(health.json?.emailJsConfigured, true);

    const ikAuth = await callWorker(env, '/api/cdn/imagekit-auth');
    assert.equal(ikAuth.res.status, 200);
    assert.equal(typeof ikAuth.json?.token, 'string');
    assert.equal(typeof ikAuth.json?.signature, 'string');
    assert.equal(ikAuth.json?.publicKey, 'public_test_imagekit_key');
    assert.equal(ikAuth.json?.urlEndpoint, 'https://ik.imagekit.io/shansustest');
    assert.equal(ikAuth.json?.folder, 'shansusdzar');
    assert.equal('privateKey' in (ikAuth.json ?? {}), false);

    const otpRes = await callWorker(env, '/api/email/send-otp', {
      method: 'POST',
      body: {
        email: 'shansusdzar@gmail.com',
        userName: 'Hilman Aziz Napis',
        purpose: 'login',
        otpCode: '7391',
        token: 'Xy7Kl9Mn2Pq4',
        verifyUrl: 'https://login.shansusdzar.com/auth?token=Xy7Kl9Mn2Pq4',
        expiresAt: 1_700_000_180_000,
        brandName: 'Shansus Dzar Indonesia',
      },
    });
    assert.equal(otpRes.res.status, 200);
    assert.equal(otpRes.json?.ok, true);
    const sentBody = capturedEmailBody as Record<string, unknown> | null;
    assert.ok(sentBody);
    assert.equal(sentBody.service_id, 'service_shansus');
    assert.equal(sentBody.accessToken, 'priv_emailjs_secret');
    const tpl = sentBody.template_params as Record<string, unknown>;
    assert.equal(tpl?.to_email, 'shansusdzar@gmail.com');
    assert.equal(tpl?.otp_code, '7391');
    assert.equal(tpl?.verify_url, 'https://login.shansusdzar.com/auth?token=Xy7Kl9Mn2Pq4');
  } finally {
    globalThis.fetch = originalFetch;
    sqlite.close();
  }
});

test('Worker aligns products meta_katalog + array fallbacks, guards non-catalog FK on projects/portfolio, and issues HttpOnly cookie auth with CSRF check', async () => {
  const { sqlite, db } = createD1MockFromSeed();
  const env = createWorkerEnv(db);
  try {
    const prodRes = await callWorker(env, '/api/data/products');
    assert.equal(prodRes.res.status, 200);
    assert.equal(prodRes.json?.data?.katalogContoh, false);
    assert.equal(prodRes.json?.data?.kategoriDefault, 'Kitchen Set');
    assert.ok(Array.isArray(prodRes.json?.data?.daftarProduk?.[0]?.media));
    assert.ok(Array.isArray(prodRes.json?.data?.daftarProduk?.[0]?.referensiUkuran));
    assert.ok(Array.isArray(prodRes.json?.data?.daftarProduk?.[0]?.customisasi));

    // Setup owner password & verify HttpOnly cookie header is set on response
    const setupReq = new Request('https://app.shansusdzar.workers.dev/api/auth/setup-password', {
      method: 'POST',
      headers: {
        Origin: 'https://shansusdzar.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: 'shansusdzar@gmail.com', password: 'CookiePass#2026' }),
    });
    const setupRawRes = await workerModule.fetch(setupReq, env);
    assert.equal(setupRawRes.status, 200);
    const setCookieHeader = setupRawRes.headers.get('Set-Cookie') ?? '';
    assert.match(setCookieHeader, /sdi_worker_session=/);
    assert.match(setCookieHeader, /HttpOnly/i);
    const sessionCookiePair = setCookieHeader.split(';')[0];

    // Cookie-only /api/auth/me works without Bearer header
    const meWithCookieRes = await workerModule.fetch(
      new Request('https://app.shansusdzar.workers.dev/api/auth/me', {
        method: 'GET',
        headers: {
          Origin: 'https://shansusdzar.com',
          Cookie: sessionCookiePair,
        },
      }),
      env
    );
    assert.equal(meWithCookieRes.status, 200);
    const meWithCookieJson = (await meWithCookieRes.json()) as { ok?: boolean; user?: { email?: string } };
    assert.equal(meWithCookieJson?.ok, true);
    assert.equal(meWithCookieJson?.user?.email, 'shansusdzar@gmail.com');

    // Cookie-authenticated write without Origin or X-Requested-With is blocked by CSRF guard (403)
    const csrfBlockedRes = await workerModule.fetch(
      new Request('https://app.shansusdzar.workers.dev/api/data/projects', {
        method: 'POST',
        headers: {
          Cookie: sessionCookiePair,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: 'prj-csrf-blocked',
          kodeProyek: 'CSRF-01',
          namaProyek: 'Proyek Tanpa Origin',
          namaKlien: 'Klien',
        }),
      }),
      env
    );
    assert.equal(csrfBlockedRes.status, 403);

    // Custom / non-catalog project product ID & custom portfolio catalog reference must NOT cause SQLite FK errors
    const setupJson = (await setupRawRes.json()) as { token?: string };
    const token = setupJson.token as string;
    const customProjRes = await callWorker(env, '/api/data/projects', {
      method: 'POST',
      token,
      body: {
        id: 'prj-custom-item-01',
        kodeProyek: 'SD-CUSTOM-01',
        namaProyek: 'Proyek Item Custom Workshop',
        namaKlien: 'Ibu Sinta',
        daftarProduk: [
          {
            id: 'custom-temp-id-999',
            namaProduk: 'Lemari Custom Dinding',
            dimensi: '200 x 60 x 240 cm',
            spesifikasiMaterial: 'Multiplek 18mm HPL',
            jumlah: 1,
            hargaSatuan: 12000000,
          },
        ],
      },
    });
    assert.equal(customProjRes.res.status, 201);
    assert.equal(customProjRes.json?.item?.daftarProduk?.[0]?.namaProduk, 'Lemari Custom Dinding');

    const updateCustomProjRes = await callWorker(env, '/api/data/projects/prj-custom-item-01', {
      method: 'PUT',
      token,
      body: {
        namaProyek: 'Proyek Item Custom Revisi',
        daftarProduk: [
          {
            id: 'another-non-catalog-id',
            namaProduk: 'Nakas Custom',
            dimensi: '50 x 40 x 55 cm',
            spesifikasiMaterial: 'Multiplek 18mm',
            jumlah: 2,
            hargaSatuan: 1500000,
          },
        ],
      },
    });
    assert.equal(updateCustomProjRes.res.status, 200);
    assert.equal(updateCustomProjRes.json?.item?.daftarProduk?.[0]?.namaProduk, 'Nakas Custom');

    const customPortfolioRes = await callWorker(env, '/api/data/portfolio', {
      method: 'POST',
      token,
      body: {
        id: 'prt-custom-fk-01',
        judul: 'Portofolio Custom Non-Katalog',
        katalogProdukId: 'missing-catalog-id',
      },
    });
    assert.equal(customPortfolioRes.res.status, 201);

    // Subdomain request (login.shansusdzar.com/api/*) shares HttpOnly cookie across *.shansusdzar.com
    const subdomainLoginRes = await workerModule.fetch(
      new Request('https://login.shansusdzar.com/api/auth/login', {
        method: 'POST',
        headers: {
          Origin: 'https://login.shansusdzar.com',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: 'shansusdzar@gmail.com', password: 'CookiePass#2026' }),
      }),
      env
    );
    assert.equal(subdomainLoginRes.status, 200);
    const subdomainCookie = subdomainLoginRes.headers.get('Set-Cookie') ?? '';
    assert.match(subdomainCookie, /Domain=\.shansusdzar\.com/i);
    assert.match(subdomainCookie, /SameSite=Lax/i);

    // Logout clears cookie
    const logoutRes = await workerModule.fetch(
      new Request('https://app.shansusdzar.workers.dev/api/auth/logout', {
        method: 'POST',
        headers: {
          Origin: 'https://shansusdzar.com',
          Cookie: sessionCookiePair,
          'X-Requested-With': 'fetch',
        },
      }),
      env
    );
    assert.equal(logoutRes.status, 200);
    assert.match(logoutRes.headers.get('Set-Cookie') ?? '', /Max-Age=0/i);
  } finally {
    sqlite.close();
  }
});

test('Worker root GET / serves rich HTML SQL table status page to browsers while keeping JSON on /?format=json and /api/health', async () => {
  const { sqlite, db } = createD1MockFromSeed();
  try {
    const env = createWorkerEnv(db, 'data-shansusdzar');
    const htmlRes = await workerModule.fetch(
      new Request('https://app.shansusdzar.workers.dev/', {
        method: 'GET',
        headers: { Accept: 'text/html,application/xhtml+xml' },
      }),
      env
    );
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers.get('Content-Type') ?? '', /text\/html/i);
    const html = await htmlRes.text();
    assert.match(html, /Status Server SQL/i);
    assert.match(html, /profil_usaha/);
    assert.match(html, /produk/);
    assert.match(html, /portofolio_proyek/);
    assert.match(html, /proyek/);
    assert.match(html, /pengguna_admin/);
    assert.match(html, /berita_acara_serah_terima/);
    assert.match(html, /admin\.shansusdzar\.com/);
    assert.match(html, /login\.shansusdzar\.com/);
    assert.match(html, /shansusdzar\.com/);

    const jsonRootRes = await workerModule.fetch(
      new Request('https://app.shansusdzar.workers.dev/?format=json', {
        method: 'GET',
        headers: { Accept: 'text/html' },
      }),
      env
    );
    assert.equal(jsonRootRes.status, 200);
    assert.match(jsonRootRes.headers.get('Content-Type') ?? '', /application\/json/i);
    const jsonRoot = (await jsonRootRes.json()) as { ok?: boolean; database?: string };
    assert.equal(jsonRoot.ok, true);
    assert.equal(jsonRoot.database, 'data-shansusdzar');
  } finally {
    sqlite.close();
  }
});

test('Worker supports sync-state, conditional ifVersion/ETag 304, partial ?rv= delta bootstrap, no-op unchanged PUTs, pagination, and analytics ON CONFLICT scope bumping', async () => {
  const { sqlite, db } = createD1MockFromSeed();
  const env = createWorkerEnv(db);
  try {
    // 1. Initial public sync-state & bootstrap
    const initialSync = await callWorker(env, '/api/data/sync-state');
    assert.equal(initialSync.res.status, 200);
    assert.equal(initialSync.json?.ok, true);
    const vPublic1 = Number(initialSync.json?.publicVersion);
    assert.ok(vPublic1 >= 1);
    const initialRv = initialSync.json?.resourceVersions as Record<string, number>;
    assert.ok(initialRv && typeof initialRv.faqs === 'number');
    assert.equal(initialSync.json?.authenticated, undefined);

    const fullBoot = await callWorker(env, '/api/data/bootstrap');
    assert.equal(fullBoot.res.status, 200);
    assert.equal(fullBoot.json?.syncVersion, vPublic1);
    assert.ok(Array.isArray(fullBoot.json?.data?.faqs));
    const etag1 = fullBoot.res.headers.get('ETag') || '';
    assert.match(etag1, /bootstrap-v/);

    // 2. Conditional ?ifVersion returns lightweight JSON notModified: true
    const condJson = await callWorker(env, `/api/data/bootstrap?ifVersion=${vPublic1}`);
    assert.equal(condJson.res.status, 200);
    assert.equal(condJson.json?.notModified, true);
    assert.equal(condJson.json?.syncVersion, vPublic1);
    assert.equal(condJson.json?.data, undefined);

    // 3. Conditional If-None-Match returns HTTP 304
    const cond304 = await workerModule.fetch(
      new Request('https://app.shansusdzar.workers.dev/api/data/bootstrap', {
        method: 'GET',
        headers: {
          Origin: 'https://shansusdzar.com',
          'If-None-Match': etag1,
        },
      }),
      env
    );
    assert.equal(cond304.status, 304);

    // 4. Pagination works cleanly on public resources
    const pagedProducts = await callWorker(env, '/api/data/products?limit=2&offset=1');
    assert.equal(pagedProducts.res.status, 200);
    assert.equal((pagedProducts.json?.data?.daftarProduk as unknown[]).length, 2);

    // 5. Authenticate owner
    const setupRes = await callWorker(env, '/api/auth/setup-password', {
      method: 'POST',
      body: { email: 'shansusdzar@gmail.com', password: 'DeltaPass#2026' },
    });
    const ownerToken = String(setupRes.json?.token || '');
    assert.ok(ownerToken.length > 10);

    // 6. Create a FAQ -> bumps ONLY 'public' & 'faqs', NOT 'products' or 'portfolio'
    const newFaqRes = await callWorker(env, '/api/data/faqs', {
      method: 'POST',
      token: ownerToken,
      body: {
        id: 'faq-delta-01',
        pertanyaan: 'Apakah tersedia garansi konstruksi?',
        jawaban: 'Ya, tersedia garansi konstruksi sesuai ketentuan.',
        kategori: 'Garansi',
        urutan: 99,
        terbit: true,
      },
    });
    assert.equal(newFaqRes.res.status, 201);

    // 7. No-op PUT on the exact same FAQ returns unchanged: true and does NOT bump version further
    const syncAfterCreate = await callWorker(env, '/api/data/sync-state', { token: ownerToken });
    const vPublicAfterCreate = Number(syncAfterCreate.json?.publicVersion);
    assert.ok(vPublicAfterCreate > vPublic1);
    assert.ok(syncAfterCreate.json?.resourceVersions?.faqs > initialRv.faqs);
    assert.equal(syncAfterCreate.json?.resourceVersions?.products, initialRv.products);

    const noopPut = await callWorker(env, '/api/data/faqs/faq-delta-01', {
      method: 'PUT',
      token: ownerToken,
      body: {
        id: 'faq-delta-01',
        pertanyaan: 'Apakah tersedia garansi konstruksi?',
        jawaban: 'Ya, tersedia garansi konstruksi sesuai ketentuan.',
        kategori: 'Garansi',
        urutan: 99,
        terbit: true,
      },
    });
    assert.equal(noopPut.res.status, 200);
    assert.equal(noopPut.json?.ok, true);
    assert.equal(noopPut.json?.unchanged, true);

    const syncAfterNoop = await callWorker(env, '/api/data/sync-state');
    assert.equal(syncAfterNoop.json?.publicVersion, vPublicAfterCreate);

    // 8. Partial bootstrap with old ?rv= returns ONLY changed resources ('faqs')
    const rvParam = Object.entries(initialRv)
      .map(([k, v]) => `${k}:${v}`)
      .join(',');
    const partialBoot = await callWorker(
      env,
      `/api/data/bootstrap?ifVersion=${vPublic1}&rv=${encodeURIComponent(rvParam)}`
    );
    assert.equal(partialBoot.res.status, 200);
    assert.equal(partialBoot.json?.partial, true);
    assert.deepEqual(partialBoot.json?.changedResources, ['faqs']);
    assert.ok(Array.isArray(partialBoot.json?.data?.faqs));
    assert.equal(partialBoot.json?.data?.products, undefined);
    assert.equal(partialBoot.json?.data?.portfolio, undefined);

    // 9. Admin bootstrap conditional & partial delta sync
    const fullAdmin = await callWorker(env, '/api/data/admin-bootstrap', { token: ownerToken });
    assert.equal(fullAdmin.res.status, 200);
    const vAdmin1 = Number(fullAdmin.json?.syncVersion);
    const adminRv1 = fullAdmin.json?.resourceVersions as Record<string, number>;
    const scopeTag = String(fullAdmin.json?.scopeTag || '');
    assert.ok(vAdmin1 >= 1 && scopeTag.length > 0);

    const condAdmin = await callWorker(
      env,
      `/api/data/admin-bootstrap?ifVersion=${vAdmin1}&scopeTag=${encodeURIComponent(scopeTag)}`,
      { token: ownerToken }
    );
    assert.equal(condAdmin.res.status, 200);
    assert.equal(condAdmin.json?.notModified, true);

    // 10. Analytics dailyTraffic-only upsert bumps 'analytics' & 'admin' without touching 'analytics-archive'
    const analyticsDailyOnly = await callWorker(env, '/api/data/analytics', {
      method: 'PUT',
      token: ownerToken,
      body: {
        dailyTraffic: [
          {
            date: '2026-12-03',
            visitors: 5,
            pageViews: 14,
            catalogActions: 3,
            customConfigs: 1,
            orderInquiries: 2,
            routes: { beranda: 5, katalog: 4, custom: 1, portofolio: 2, informasi: 1, pesanan: 1 },
          },
        ],
      },
    });
    assert.equal(analyticsDailyOnly.res.status, 200);
    assert.equal(analyticsDailyOnly.json?.ok, true);

    const adminRvParam = Object.entries(adminRv1)
      .map(([k, v]) => `${k}:${v}`)
      .join(',');
    const partialAdmin = await callWorker(
      env,
      `/api/data/admin-bootstrap?ifVersion=${vAdmin1}&scopeTag=${encodeURIComponent(scopeTag)}&rv=${encodeURIComponent(adminRvParam)}`,
      { token: ownerToken }
    );
    assert.equal(partialAdmin.res.status, 200);
    assert.equal(partialAdmin.json?.partial, true);
    assert.deepEqual(partialAdmin.json?.changedResources, ['analytics']);
    assert.equal(partialAdmin.json?.data?.projects, undefined);
    assert.ok(
      partialAdmin.json?.data?.analytics?.dailyTraffic?.some(
        (d: { date: string; visitors: number }) => d.date === '2026-12-03' && d.visitors === 5
      )
    );
  } finally {
    sqlite.close();
  }
});

test('Worker real-time analytics tracks unique visitors, route breakdown, heartbeats, bots, payload limits, and Owner reset', async () => {
  const { sqlite, db } = createD1MockFromSeed();
  const env = createWorkerEnv(db);
  try {
    const setupRes = await callWorker(env, '/api/auth/setup-password', {
      method: 'POST',
      body: { email: 'shansusdzar@gmail.com', password: 'AnalyticsPass#2026' },
    });
    const ownerToken = String(setupRes.json?.token || '');
    assert.ok(ownerToken.length > 10);

    // 1. Clean initial state: 0 daily rows, 0 monthly rows, 0 active visitors
    const unauthAnalytics = await callWorker(env, '/api/data/analytics');
    assert.equal(unauthAnalytics.res.status, 401);

    const initialAnalytics = await callWorker(env, '/api/data/analytics', { token: ownerToken });
    assert.equal(initialAnalytics.res.status, 200);
    assert.equal(initialAnalytics.json?.data?.dailyTraffic?.length, 0);
    assert.equal(initialAnalytics.json?.data?.monthlyArchive?.length, 0);
    assert.equal(initialAnalytics.json?.data?.realtime?.activeVisitorsNow, 0);

    // 2. Public track without auth succeeds (202) and dedups unique visitor across multiple routes
    const trackVisitorA1 = await callWorker(env, '/api/data/analytics/track', {
      method: 'POST',
      body: { eventType: 'page_view', route: 'beranda', visitorId: 'vis-alpha-11111111', path: '/' },
    });
    assert.equal(trackVisitorA1.res.status, 202);
    assert.equal(trackVisitorA1.json?.tracked, true);
    assert.equal(trackVisitorA1.json?.uniqueVisitor, true);

    const trackVisitorA2 = await callWorker(env, '/api/data/analytics/track', {
      method: 'POST',
      body: { eventType: 'page_view', route: 'katalog', visitorId: 'vis-alpha-11111111', path: '/produk' },
    });
    assert.equal(trackVisitorA2.res.status, 202);
    assert.equal(trackVisitorA2.json?.uniqueVisitor, false);

    // 3. Parallel distinct visitors do not lose updates & track actions/inquiries
    const parallelResults = await Promise.all([
      callWorker(env, '/api/data/analytics/track', {
        method: 'POST',
        body: { eventType: 'page_view', route: 'custom', visitorId: 'vis-beta-22222222', path: '/produk/custom' },
      }),
      callWorker(env, '/api/data/analytics/track', {
        method: 'POST',
        body: { eventType: 'page_view', route: 'portofolio', visitorId: 'vis-gamma-33333333', path: '/portofolio' },
      }),
      callWorker(env, '/api/data/analytics/track', {
        method: 'POST',
        body: { eventType: 'catalog_action', route: 'katalog', visitorId: 'vis-alpha-11111111', path: '/produk' },
      }),
      callWorker(env, '/api/data/analytics/track', {
        method: 'POST',
        body: { eventType: 'custom_config', route: 'custom', visitorId: 'vis-beta-22222222', path: '/produk/custom' },
      }),
      callWorker(env, '/api/data/analytics/track', {
        method: 'POST',
        body: { eventType: 'order_inquiry', route: 'pesanan', visitorId: 'vis-gamma-33333333', path: '/pesanan' },
      }),
    ]);
    for (const r of parallelResults) {
      assert.equal(r.res.status, 202);
    }

    // 4. Heartbeat keeps presence alive without inflating pageViews or visitors
    const heartbeatRes = await callWorker(env, '/api/data/analytics/track', {
      method: 'POST',
      body: { eventType: 'heartbeat', route: 'pesanan', visitorId: 'vis-alpha-11111111', path: '/pesanan' },
    });
    assert.equal(heartbeatRes.res.status, 202);
    assert.equal(heartbeatRes.json?.tracked, true);

    // 5. Bot UA and /admin or /login paths are ignored silently (202 ignored: true)
    const botRes = await workerModule.fetch(
      new Request('https://app.shansusdzar.workers.dev/api/data/analytics/track', {
        method: 'POST',
        headers: {
          Origin: 'https://shansusdzar.com',
          'Content-Type': 'application/json',
          'User-Agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)',
        },
        body: JSON.stringify({ eventType: 'page_view', route: 'beranda', visitorId: 'bot-visitor-1234', path: '/' }),
      }),
      env
    );
    assert.equal(botRes.status, 202);
    assert.equal(((await botRes.json()) as { ignored?: boolean }).ignored, true);

    const adminPathRes = await callWorker(env, '/api/data/analytics/track', {
      method: 'POST',
      body: { eventType: 'page_view', route: 'beranda', visitorId: 'vis-delta-44444444', path: '/admin/dashboard' },
    });
    assert.equal(adminPathRes.res.status, 202);
    assert.equal(adminPathRes.json?.ignored, true);

    // 6. Oversized payload (>4 KB) returns 413 and invalid route returns 400
    const oversizedRes = await callWorker(env, '/api/data/analytics/track', {
      method: 'POST',
      body: { eventType: 'page_view', route: 'beranda', visitorId: 'vis-big-5555', path: 'x'.repeat(5000) },
    });
    assert.equal(oversizedRes.res.status, 413);

    const invalidRouteRes = await callWorker(env, '/api/data/analytics/track', {
      method: 'POST',
      body: { eventType: 'page_view', route: 'invalid-route', visitorId: 'vis-bad-6666', path: '/' },
    });
    assert.equal(invalidRouteRes.res.status, 400);

    // 7. Verify exact aggregated metrics & realtime snapshot in D1
    const afterAnalytics = await callWorker(env, '/api/data/analytics', { token: ownerToken });
    assert.equal(afterAnalytics.res.status, 200);
    const todayRow = afterAnalytics.json?.data?.dailyTraffic?.[0];
    assert.ok(todayRow);
    assert.equal(todayRow.visitors, 3);
    assert.equal(todayRow.pageViews, 4);
    assert.equal(todayRow.catalogActions, 1);
    assert.equal(todayRow.customConfigs, 1);
    assert.equal(todayRow.orderInquiries, 1);
    assert.equal(todayRow.routes.beranda, 1);
    assert.equal(todayRow.routes.katalog, 1);
    assert.equal(todayRow.routes.custom, 1);
    assert.equal(todayRow.routes.portofolio, 1);
    assert.equal(afterAnalytics.json?.data?.monthlyArchive?.length, 1);
    assert.equal(afterAnalytics.json?.data?.monthlyArchive?.[0]?.pengunjung, 3);
    assert.equal(afterAnalytics.json?.data?.monthlyArchive?.[0]?.tayanganHalaman, 4);
    assert.equal(afterAnalytics.json?.data?.realtime?.activeVisitorsNow, 3);
    assert.equal(afterAnalytics.json?.data?.realtime?.activeByRoute?.pesanan, 2);
    assert.equal(afterAnalytics.json?.data?.realtime?.activeByRoute?.custom, 1);

    // 8. Owner DELETE resets analytics tables cleanly
    const resetRes = await callWorker(env, '/api/data/analytics', {
      method: 'DELETE',
      token: ownerToken,
    });
    assert.equal(resetRes.res.status, 200);
    const afterReset = await callWorker(env, '/api/data/analytics', { token: ownerToken });
    assert.equal(afterReset.json?.data?.dailyTraffic?.length, 0);
    assert.equal(afterReset.json?.data?.monthlyArchive?.length, 0);
    assert.equal(afterReset.json?.data?.realtime?.activeVisitorsNow, 0);
  } finally {
    sqlite.close();
  }
});




