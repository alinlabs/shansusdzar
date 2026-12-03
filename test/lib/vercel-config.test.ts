import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import worker, { isAllowedOrigin } from '../../cloudflare/worker.js';
import { createSqliteD1Database } from '../../src/server/sqlite-d1';
import { TEST_AUTH_SECRET } from '../helpers/sql-test-fixtures';

interface VercelConfig {
  framework?: string;
  buildCommand?: string;
  outputDirectory?: string;
  rewrites?: Array<{ source: string; destination: string }>;
  headers?: Array<{
    source: string;
    headers: Array<{ key: string; value: string }>;
  }>;
}

function readVercelConfig(): VercelConfig {
  const raw = fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8');
  return JSON.parse(raw) as VercelConfig;
}

function resolveVercelRewriteDestination(
  config: VercelConfig,
  requestPath: string
): string | null {
  for (const rule of config.rewrites ?? []) {
    if (rule.source === '/api') {
      if (requestPath === '/api') return rule.destination;
      continue;
    }
    if (rule.source === '/api/(.*)') {
      const m = requestPath.match(/^\/api\/(.*)$/);
      if (m) return rule.destination.replace('$1', m[1]);
      continue;
    }
    const regex = new RegExp(`^${rule.source}$`);
    if (regex.test(requestPath)) {
      return rule.destination;
    }
  }
  return null;
}

test('vercel.json proxies /api and /api/* to Cloudflare Worker before SPA fallback and prevents 404 on deep routes', () => {
  const config = readVercelConfig();
  assert.equal(config.framework, 'vite');
  assert.equal(config.buildCommand, 'npm run build');
  assert.equal(config.outputDirectory, 'dist');

  const rewrites = config.rewrites ?? [];
  assert.ok(rewrites.length >= 3);
  assert.equal(rewrites[0].source, '/api');
  assert.equal(rewrites[0].destination, 'https://app.shansusdzar.workers.dev/api');
  assert.equal(rewrites[1].source, '/api/(.*)');
  assert.equal(rewrites[1].destination, 'https://app.shansusdzar.workers.dev/api/$1');

  // API endpoints must resolve to Cloudflare Worker, never /index.html
  assert.equal(
    resolveVercelRewriteDestination(config, '/api'),
    'https://app.shansusdzar.workers.dev/api'
  );
  assert.equal(
    resolveVercelRewriteDestination(config, '/api/data/bootstrap'),
    'https://app.shansusdzar.workers.dev/api/data/bootstrap'
  );
  assert.equal(
    resolveVercelRewriteDestination(config, '/api/data/products'),
    'https://app.shansusdzar.workers.dev/api/data/products'
  );
  assert.equal(
    resolveVercelRewriteDestination(config, '/api/auth/login'),
    'https://app.shansusdzar.workers.dev/api/auth/login'
  );
  assert.equal(
    resolveVercelRewriteDestination(config, '/api/health'),
    'https://app.shansusdzar.workers.dev/api/health'
  );
  assert.equal(
    resolveVercelRewriteDestination(config, '/api/cdn/imagekit-auth'),
    'https://app.shansusdzar.workers.dev/api/cdn/imagekit-auth'
  );
  assert.equal(
    resolveVercelRewriteDestination(config, '/api/email/send-otp'),
    'https://app.shansusdzar.workers.dev/api/email/send-otp'
  );

  // SPA deep routes must rewrite to /index.html
  for (const spaPath of [
    '/',
    '/produk',
    '/produk/kitchen-set',
    '/produk/custom',
    '/portofolio',
    '/portofolio/kitchen-set',
    '/berita',
    '/tips-interior',
    '/faq',
    '/tentang',
    '/pesanan',
    '/admin',
    '/admin/login',
    '/admin/dashboard',
  ]) {
    assert.equal(
      resolveVercelRewriteDestination(config, spaPath),
      '/index.html',
      `SPA route ${spaPath} should rewrite to /index.html`
    );
  }

  // Static files & asset directories must bypass SPA fallback so Vercel serves them directly
  for (const staticPath of [
    '/assets/index-abc123.js',
    '/ilustrasi/konsultasi.webp',
    '/images/hero-interior-studio.webp',
    '/produk/gambar/kitchen-set.webp',
    '/sample-produk/gambar/kitchen-set-real.webp',
    '/sample-produk/3d/kitchen.glb',
    '/manifest.webmanifest',
    '/manifest-admin.webmanifest',
    '/manifest-admin-subdomain.webmanifest',
    '/sw.js',
    '/version.json',
    '/robots.txt',
    '/sitemap.xml',
    '/llms.txt',
    '/llms-full.txt',
    '/google7e3d514d6d7f4cf8.html',
    '/.well-known/security.txt',
  ]) {
    assert.equal(
      resolveVercelRewriteDestination(config, staticPath),
      null,
      `Static path ${staticPath} should NOT be rewritten to /index.html`
    );
  }

  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  assert.match(
    indexHtml,
    /<meta\s+name="google-site-verification"\s+content="dp3pBb8xk5-zHaNB6ZRrp2xNIomA3SQ_394XTpIpOeo"\s*\/>/
  );
  assert.match(
    indexHtml,
    /https:\/\/www\.googletagmanager\.com\/gtm\.js\?id=GTM-KNM4PTTF/
  );
  assert.equal(indexHtml.includes('shansusdzar.vercel.app'), false);
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'public/google7e3d514d6d7f4cf8.html')),
    true
  );

  const rootHeaders = (config.headers ?? []).find((h) => h.source === '/(.*)')?.headers ?? [];
  const cspHeader = rootHeaders.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
  assert.match(cspHeader, /https:\/\/www\.googletagmanager\.com/);

  // Ensure manifest-admin-subdomain.webmanifest header is configured
  const manifestHeaderRule = (config.headers ?? []).find((h) =>
    h.source.includes('manifest-admin-subdomain')
  );
  assert.ok(manifestHeaderRule);

  // Ensure sitemap.xml and robots/llms headers exist
  const sitemapHeaderRule = (config.headers ?? []).find((h) => h.source === '/sitemap.xml');
  assert.ok(sitemapHeaderRule);
  assert.equal(
    sitemapHeaderRule.headers.find((h) => h.key === 'Content-Type')?.value,
    'application/xml; charset=utf-8'
  );
  const txtHeaderRule = (config.headers ?? []).find((h) => h.source.includes('llms'));
  assert.ok(txtHeaderRule);
});

test('cloudflare/worker.js allows *.vercel.app origins and serves non-empty public & admin data from schema.sql + seed.sql', async () => {
  assert.equal(isAllowedOrigin('https://shansusdzar.vercel.app', {}), true);
  assert.equal(isAllowedOrigin('https://shansusdzar-git-main-team.vercel.app', {}), true);
  assert.equal(isAllowedOrigin('https://shansusdzar.com', {}), true);
  assert.equal(isAllowedOrigin('https://evil.example.com', {}), false);

  const db = createSqliteD1Database({ sqlitePath: ':memory:' });
  const env = {
    DB: db,
    AUTH_SECRET: TEST_AUTH_SECRET,
    NODE_ENV: 'production',
  };

  try {
    // 1. CORS preflight from Vercel deployment
    const preflightRes = await worker.fetch(
      new Request('https://app.shansusdzar.workers.dev/api/data/bootstrap', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://shansusdzar.vercel.app',
          'Access-Control-Request-Method': 'GET',
        },
      }),
      env
    );
    assert.equal(preflightRes.status, 204);
    assert.equal(
      preflightRes.headers.get('Access-Control-Allow-Origin'),
      'https://shansusdzar.vercel.app'
    );

    // 2. Public bootstrap via Vercel origin returns complete non-empty datasets
    const bootstrapRes = await worker.fetch(
      new Request('https://app.shansusdzar.workers.dev/api/data/bootstrap', {
        method: 'GET',
        headers: {
          Origin: 'https://shansusdzar.vercel.app',
        },
      }),
      env
    );
    assert.equal(bootstrapRes.status, 200);
    const bootstrapJson = (await bootstrapRes.json()) as {
      ok: boolean;
      data: {
        business: Record<string, unknown>;
        home: { tahapanProses?: unknown[] };
        about: { anggotaTim?: unknown[]; sorotanWorkshop?: unknown[] };
        operational: { areaJangkauanSurvei?: unknown[] };
        products: { daftarProduk?: unknown[] };
        portfolio: unknown[];
        news: unknown[];
        materials: unknown[];
        faqs: unknown[];
        paymentScheme: unknown[];
        colors: { daftarWarna?: unknown[] };
        storageTransparency: unknown[];
        monthlyArchive: unknown[];
      };
    };

    assert.equal(bootstrapJson.ok, true);
    assert.ok(bootstrapJson.data.business.namaMerek);
    assert.equal(bootstrapJson.data.home.tahapanProses?.length, 6);
    assert.equal(bootstrapJson.data.about.anggotaTim?.length, 6);
    assert.equal(bootstrapJson.data.about.sorotanWorkshop?.length, 4);
    assert.equal(bootstrapJson.data.operational.areaJangkauanSurvei?.length, 5);
    assert.equal(bootstrapJson.data.products.daftarProduk?.length, 20);
    assert.equal(bootstrapJson.data.portfolio.length, 20);
    assert.equal(bootstrapJson.data.news.length, 9);
    assert.equal(bootstrapJson.data.materials.length, 5);
    assert.equal(bootstrapJson.data.faqs.length, 8);
    assert.equal(bootstrapJson.data.paymentScheme.length, 4);
    assert.equal(bootstrapJson.data.colors.daftarWarna?.length, 8);
    assert.equal(bootstrapJson.data.storageTransparency.length, 5);
    assert.equal(bootstrapJson.data.monthlyArchive.length, 0);

    // 3. POST request from Vercel preview origin passes CORS & CSRF guard
    const setupRes = await worker.fetch(
      new Request('https://app.shansusdzar.workers.dev/api/auth/setup-password', {
        method: 'POST',
        headers: {
          Origin: 'https://shansusdzar-git-main.vercel.app',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'shansusdzar@gmail.com',
          password: 'TestPassword#2026',
        }),
      }),
      env
    );
    assert.equal(setupRes.status, 200);
    const setupJson = (await setupRes.json()) as { ok: boolean; token?: string };
    assert.equal(setupJson.ok, true);
    assert.ok(setupJson.token);
  } finally {
    db.close();
  }
});
