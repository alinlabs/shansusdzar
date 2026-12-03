/**
 * Shansus Dzar Indonesia — Cloudflare Worker + D1 API Gateway
 * Endpoint Worker: https://app.shansusdzar.workers.dev/
 * Binding D1: env["data-shansusdzar"] (fallback: env.DB) | database: data-shansusdzar | id: aab8b61d-c080-45f4-bc57-ec1b984559b1
 *
 * File ini berdiri sendiri (zero-dependency ES Module) sehingga bisa langsung
 * di-deploy lewat `wrangler deploy` atau disalin langsung ke Cloudflare Worker Dashboard.
 */

export const D1_BINDING_NAME = 'data-shansusdzar';

export function resolveD1Binding(env) {
  if (!env || typeof env !== 'object') return null;
  return env[D1_BINDING_NAME] || env.DB || null;
}

const getDb = resolveD1Binding;

const SCHEMA_VERSION = 1;
const REDACTED_PASSWORD_HASH_MARKER = '__REQUIRE_SCRYPT_PASSWORD_HASH__';
const PBKDF2_ITERATIONS = 100000;
const AUTH_TOKEN_TTL_SECONDS = 24 * 60 * 60;
const WORKER_SESSION_COOKIE_NAME = 'sdi_worker_session';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://shansusdzar.com',
  'https://www.shansusdzar.com',
  'https://admin.shansusdzar.com',
  'https://login.shansusdzar.com',
  'https://shansusdzar.vercel.app',
  'https://app.shansusdzar.workers.dev',
];

const VERCEL_APP_RE = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.vercel\.app$/i;
const PAGES_DEV_RE = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.pages\.dev$/i;
const WORKERS_PREVIEW_RE = /^https:\/\/[a-z0-9-]+(?:-|\.)app\.shansusdzar\.workers\.dev$/i;
const RUN_APP_RE = /^https:\/\/[a-z0-9-]+(?:-[a-z0-9-]+)*(?:\.[a-z0-9-]+)?\.run\.app$/i;
const LOCAL_DEV_RE = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i;

const LEVEL_RANK = { hide: 0, view: 1, editor: 2 };
const ALL_ACCESS_PAGES = [
  'proyek',
  'keuangan',
  'produk',
  'portofolio',
  'berita',
  'material',
  'faq',
  'profil-usaha',
  'pengguna',
];

// ---------------------------------------------------------------------------
// CORS Handler
// ---------------------------------------------------------------------------

export function isAllowedOrigin(origin, env) {
  if (!origin || typeof origin !== 'string') return false;
  const clean = origin.trim().replace(/\/+$/, '');
  if (!clean) return false;

  const envOrigins = String(env?.ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const allowSet = new Set([...DEFAULT_ALLOWED_ORIGINS, ...envOrigins]);
  if (allowSet.has(clean)) return true;
  if (VERCEL_APP_RE.test(clean)) return true;
  if (PAGES_DEV_RE.test(clean)) return true;
  if (WORKERS_PREVIEW_RE.test(clean)) return true;
  if (RUN_APP_RE.test(clean)) return true;
  if (LOCAL_DEV_RE.test(clean)) return true;
  return false;
}

export function buildCorsHeaders(origin, env) {
  const headers = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, If-None-Match',
    'Access-Control-Expose-Headers': 'ETag, X-Sync-Version, X-Partial-Sync',
    'Access-Control-Max-Age': '86400',
  };

  if (origin && isAllowedOrigin(origin, env)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}

export function corsHandler(request, env) {
  const origin = request.headers.get('Origin') || '';
  const hasOrigin = Boolean(origin.trim());
  const originAllowed = !hasOrigin || isAllowedOrigin(origin, env);
  const corsHeaders = buildCorsHeaders(origin, env);

  if (request.method.toUpperCase() === 'OPTIONS') {
    if (!originAllowed) {
      return {
        allowed: false,
        headers: corsHeaders,
        response: jsonResponse(
          { ok: false, error: 'Origin tidak diizinkan oleh kebijakan CORS.' },
          403,
          corsHeaders,
          true
        ),
      };
    }
    return {
      allowed: true,
      headers: corsHeaders,
      response: new Response(null, { status: 204, headers: corsHeaders }),
    };
  }

  if (!originAllowed && request.method.toUpperCase() !== 'GET' && request.method.toUpperCase() !== 'HEAD') {
    return {
      allowed: false,
      headers: corsHeaders,
      response: jsonResponse(
        { ok: false, error: 'Origin permintaan tulis tidak diizinkan.' },
        403,
        corsHeaders,
        true
      ),
    };
  }

  return {
    allowed: originAllowed,
    headers: corsHeaders,
    response: null,
  };
}

// ---------------------------------------------------------------------------
// JSON, Sync Version, Edge Cache & Optimization Helpers
// ---------------------------------------------------------------------------

function jsonResponse(payload, status = 200, corsHeaders = {}, isPrivate = false, extraHeaders = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': isPrivate ? 'no-store' : 'public, max-age=0, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
    ...corsHeaders,
  });
  for (const [k, v] of Object.entries(extraHeaders || {})) {
    if (v !== undefined && v !== null) {
      headers.append(k, String(v));
    }
  }
  return new Response(JSON.stringify(payload), {
    status,
    headers,
  });
}

function notModifiedResponse(corsHeaders = {}, isPrivate = false, extraHeaders = {}) {
  const headers = new Headers({
    'Cache-Control': isPrivate ? 'no-store' : 'public, max-age=0, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
    ...corsHeaders,
  });
  for (const [k, v] of Object.entries(extraHeaders || {})) {
    if (v !== undefined && v !== null) {
      headers.append(k, String(v));
    }
  }
  return new Response(null, { status: 304, headers });
}

const PUBLIC_RESOURCE_SCOPES = [
  'business',
  'products',
  'portfolio',
  'news',
  'materials',
  'faqs',
  'payment-scheme',
  'colors',
  'storage-transparency',
  'analytics-archive',
];

const ADMIN_RESOURCE_SCOPES = [
  'projects',
  'transactions',
  'artisan-contracts',
  'invoices',
  'quotations',
  'work-orders',
  'delivery-orders',
  'agreements',
  'handover-certificates',
  'analytics',
  'admin-users',
  'payment-scheme',
];

const SCHEMA_READY_DBS = new WeakSet();

async function ensureSyncSchemaReady(db) {
  if (!db || SCHEMA_READY_DBS.has(db)) return;
  SCHEMA_READY_DBS.add(db);
  try {
    await db.batch([
      db.prepare(
        `CREATE TABLE IF NOT EXISTS sinkronisasi_versi (
          scope TEXT PRIMARY KEY,
          version INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL
        )`
      ),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_surat_penawaran_project ON surat_penawaran(project_id)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_surat_spk_project ON surat_perintah_kerja(project_id)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_surat_jalan_project ON surat_jalan(project_id)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_surat_pks_project ON surat_perjanjian_kerja(project_id)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_bast_project ON berita_acara_serah_terima(project_id)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_produk_lower_id ON produk(LOWER(id))'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_produk_lower_slug ON produk(LOWER(slug))'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_portofolio_lower_id ON portofolio_proyek(LOWER(id))'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_portofolio_lower_slug ON portofolio_proyek(LOWER(slug))'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_berita_lower_id ON artikel_berita(LOWER(id))'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_berita_lower_slug ON artikel_berita(LOWER(slug))'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_material_lower_id ON spesifikasi_material(LOWER(id))'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_faq_lower_id ON daftar_faq(LOWER(id))'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_palet_lower_id ON palet_warna(LOWER(id))'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_tahap_skema_lower_id ON tahap_skema_pembayaran(LOWER(id))'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_pengguna_admin_lower_email ON pengguna_admin(LOWER(email))'),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS sesi_aktif_analitik (
          session_hash TEXT PRIMARY KEY,
          tanggal_wib TEXT NOT NULL,
          rute_terakhir TEXT NOT NULL,
          pertama_terlihat_ms INTEGER NOT NULL,
          terlihat_terakhir_ms INTEGER NOT NULL
        )`
      ),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_sesi_analitik_tanggal ON sesi_aktif_analitik(tanggal_wib)'),
      db.prepare('CREATE INDEX IF NOT EXISTS idx_sesi_analitik_last_seen ON sesi_aktif_analitik(terlihat_terakhir_ms)'),
    ]);
  } catch {
    // Tetap lanjutkan jika environment mock atau D1 read-only tidak mendukung DDL batch.
  }
}

function buildBumpSyncStatements(db, scopes) {
  const uniqueScopes = Array.from(new Set((scopes || []).filter(Boolean)));
  if (uniqueScopes.length === 0) return [];
  const nowIso = new Date().toISOString();
  return uniqueScopes.map((scope) =>
    db
      .prepare(
        `INSERT INTO sinkronisasi_versi (scope, version, updated_at)
         VALUES (?, 2, ?)
         ON CONFLICT(scope) DO UPDATE SET
           version = sinkronisasi_versi.version + 1,
           updated_at = excluded.updated_at`
      )
      .bind(scope, nowIso)
  );
}

async function readSingleSyncVersion(db, scope) {
  try {
    const row = await db
      .prepare('SELECT version FROM sinkronisasi_versi WHERE scope = ? LIMIT 1')
      .bind(scope)
      .first();
    const num = Number(row?.version);
    return Number.isFinite(num) && num >= 1 ? Math.floor(num) : 1;
  } catch {
    return 1;
  }
}

async function readSyncVersionsMap(db, scopes) {
  const uniqueScopes = Array.from(new Set((scopes || []).filter(Boolean)));
  const out = {};
  for (const s of uniqueScopes) out[s] = 1;
  if (uniqueScopes.length === 0) return out;
  try {
    const placeholders = uniqueScopes.map(() => '?').join(', ');
    const res = await db
      .prepare(`SELECT scope, version FROM sinkronisasi_versi WHERE scope IN (${placeholders})`)
      .bind(...uniqueScopes)
      .all();
    for (const row of res?.results || []) {
      const s = String(row?.scope || '').trim();
      const v = Number(row?.version);
      if (s && Number.isFinite(v) && v >= 1) {
        out[s] = Math.floor(v);
      }
    }
  } catch {
    // fallback default version 1
  }
  return out;
}

function parseClientResourceVersionsParam(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const parsed = {};
  let hasAny = false;
  for (const pair of raw.split(',')) {
    const sep = pair.indexOf(':');
    if (sep <= 0) continue;
    const key = pair.slice(0, sep).trim();
    const ver = Number(pair.slice(sep + 1).trim());
    if (key && Number.isFinite(ver) && ver >= 0) {
      parsed[key] = Math.floor(ver);
      hasAny = true;
    }
  }
  return hasAny ? parsed : null;
}

function chunkArray(items, chunkSize = 90) {
  const out = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    out.push(items.slice(i, i + chunkSize));
  }
  return out;
}

function parsePagination(url, defaultLimit = 0, maxLimit = 500) {
  if (!url?.searchParams) return { enabled: false, limit: 0, offset: 0 };
  const rawLimit = url.searchParams.get('limit');
  const rawOffset = url.searchParams.get('offset');
  if (rawLimit === null && rawOffset === null && defaultLimit <= 0) {
    return { enabled: false, limit: 0, offset: 0 };
  }
  const parsedLimit = Number(rawLimit);
  const limit =
    Number.isFinite(parsedLimit) && parsedLimit > 0
      ? Math.min(maxLimit, Math.floor(parsedLimit))
      : defaultLimit > 0
        ? defaultLimit
        : maxLimit;
  const parsedOffset = Number(rawOffset);
  const offset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? Math.floor(parsedOffset) : 0;
  return { enabled: true, limit, offset };
}

function isDeepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (typeof a !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!isDeepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a).filter((k) => a[k] !== undefined);
  const keysB = Object.keys(b).filter((k) => b[k] !== undefined);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || !isDeepEqual(a[key], b[key])) {
      return false;
    }
  }
  return true;
}

function getEdgeCache() {
  try {
    return typeof caches !== 'undefined' && caches?.default ? caches.default : null;
  } catch {
    return null;
  }
}

function buildEdgeCacheRequest(cacheKeyPath) {
  return new Request(`https://cache.shansusdzar.internal${cacheKeyPath}`, { method: 'GET' });
}

async function readEdgeCachedJson(cacheKeyPath, corsHeaders, extraHeaders = {}) {
  const cache = getEdgeCache();
  if (!cache) return null;
  try {
    const matched = await cache.match(buildEdgeCacheRequest(cacheKeyPath));
    if (!matched) return null;
    const headers = new Headers(matched.headers);
    for (const [k, v] of Object.entries(corsHeaders || {})) {
      headers.set(k, String(v));
    }
    for (const [k, v] of Object.entries(extraHeaders || {})) {
      if (v !== undefined && v !== null) headers.set(k, String(v));
    }
    return new Response(matched.body, { status: matched.status, headers });
  } catch {
    return null;
  }
}

function writeEdgeCachedResponse(ctx, cacheKeyPath, response) {
  const cache = getEdgeCache();
  if (!cache || !response || response.status !== 200) return;
  try {
    const cloned = response.clone();
    const cacheHeaders = new Headers(cloned.headers);
    cacheHeaders.set('Cache-Control', 'public, max-age=86400');
    const cacheable = new Response(cloned.body, { status: 200, headers: cacheHeaders });
    const putPromise = cache.put(buildEdgeCacheRequest(cacheKeyPath), cacheable).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(putPromise);
    }
  } catch {
    // Abaikan kegagalan cache edge non-kritis
  }
}

function checkConditionalVersion(request, url, currentVersion, etagValue) {
  const ifNoneMatch = (request?.headers?.get('If-None-Match') || '').trim();
  const ifVersionParam = url?.searchParams?.get('ifVersion');
  const parsedIfVersion = ifVersionParam !== null ? Number(ifVersionParam) : NaN;
  const matchesQuery = Number.isFinite(parsedIfVersion) && Math.floor(parsedIfVersion) === currentVersion;
  const matchesEtag =
    Boolean(ifNoneMatch) &&
    (ifNoneMatch === etagValue ||
      ifNoneMatch === `W/${etagValue}` ||
      ifNoneMatch.split(',').some((tag) => tag.trim().replace(/^W\//, '') === etagValue));
  return {
    matched: matchesQuery || matchesEtag,
    preferJson: matchesQuery || url?.searchParams?.has('ifVersion'),
  };
}

function sortOrderIndexHint() {
  return undefined;
}

function parseCookieHeader(request, name) {
  const rawCookie = request.headers.get('Cookie') || '';
  if (!rawCookie) return '';
  const prefix = `${name}=`;
  for (const segment of rawCookie.split(';')) {
    const trimmed = segment.trim();
    if (!trimmed.startsWith(prefix)) continue;
    const val = trimmed.slice(prefix.length).trim();
    try {
      return decodeURIComponent(val);
    } catch {
      return val;
    }
  }
  return '';
}

function isHttpsRequest(request) {
  const forwardedProto = (request.headers.get('x-forwarded-proto') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (forwardedProto === 'https') return true;
  if (forwardedProto === 'http') return false;
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return false;
  }
}

function resolveWorkerSessionCookieDomain(request) {
  const rawHost = String(
    request?.headers?.get('X-Forwarded-Host') ||
      request?.headers?.get('Host') ||
      (() => {
        try {
          return request?.url ? new URL(request.url).host : '';
        } catch {
          return '';
        }
      })()
  )
    .split(',')[0]
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '');
  if (rawHost === 'shansusdzar.com' || rawHost.endsWith('.shansusdzar.com')) {
    return '.shansusdzar.com';
  }
  return '';
}

function buildWorkerSessionCookieHeader(request, token, maxAgeSeconds = AUTH_TOKEN_TTL_SECONDS) {
  const encoded = encodeURIComponent(String(token || ''));
  const cookieDomain = resolveWorkerSessionCookieDomain(request);
  const parts = [
    `${WORKER_SESSION_COOKIE_NAME}=${encoded}`,
    'Path=/',
    ...(cookieDomain ? [`Domain=${cookieDomain}`] : []),
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    'HttpOnly',
  ];
  if (isHttpsRequest(request)) {
    if (cookieDomain) {
      parts.push('SameSite=Lax', 'Secure');
    } else {
      parts.push('SameSite=None', 'Secure', 'Partitioned');
    }
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function isTrustedCookieWriteCsrf(request, env) {
  const origin = (request.headers.get('Origin') || '').trim();
  if (origin) {
    if (isAllowedOrigin(origin, env)) return true;
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const requestHost = (
        request.headers.get('X-Forwarded-Host') ||
        request.headers.get('Host') ||
        new URL(request.url).host
      ).toLowerCase();
      return Boolean(originHost && requestHost && originHost === requestHost);
    } catch {
      return false;
    }
  }
  return request.headers.get('X-Requested-With') === 'fetch';
}

async function readJsonBody(request) {
  try {
    const text = await request.text();
    if (!text.trim()) return null;
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseJsonSafe(raw, fallback) {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function slugifyText(raw) {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function genId(prefix) {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `${prefix}-${rand}`;
}

function toBase64Url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < arr.length; i += 1) {
    bin += String.fromCharCode(arr[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// ---------------------------------------------------------------------------
// Password Hashing (PBKDF2-SHA256) & Stateless Signed Bearer Tokens (HMAC-SHA256)
// ---------------------------------------------------------------------------

async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS },
    keyMaterial,
    256
  );
  return `$pbkdf2-sha256$${PBKDF2_ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(bits)}`;
}

async function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string' || !storedHash.startsWith('$pbkdf2-sha256$')) {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 5) return false;
  const iterations = Number(parts[2]);
  if (!Number.isFinite(iterations) || iterations < 10000) return false;
  try {
    const salt = fromBase64Url(parts[3]);
    const expected = parts[4];
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
      keyMaterial,
      256
    );
    return timingSafeEqualStr(toBase64Url(bits), expected);
  } catch {
    return false;
  }
}

async function signAuthToken(payload, authSecret) {
  const headerB64 = toBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const data = `${headerB64}.${payloadB64}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(authSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return `${data}.${toBase64Url(sig)}`;
}

async function verifyAuthToken(token, authSecret) {
  if (!token || !authSecret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const data = `${parts[0]}.${parts[1]}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(authSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const expectedSig = toBase64Url(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))
  );
  if (!timingSafeEqualStr(parts[2], expectedSig)) return null;
  try {
    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[1])));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!decoded || typeof decoded.sub !== 'string' || typeof decoded.exp !== 'number') return null;
    if (decoded.exp < nowSec) return null;
    return decoded;
  } catch {
    return null;
  }
}

function sanitizeAccessRules(rawAkses, isOwner) {
  if (isOwner) {
    return ALL_ACCESS_PAGES.map((halaman) => ({ halaman, krendensial: 'editor' }));
  }
  const byPage = new Map();
  if (Array.isArray(rawAkses)) {
    for (const rule of rawAkses) {
      if (!rule || typeof rule !== 'object') continue;
      const page = typeof rule.halaman === 'string' ? rule.halaman.trim() : '';
      const level =
        typeof rule.krendensial === 'string'
          ? rule.krendensial.trim()
          : typeof rule.kredensial === 'string'
            ? rule.kredensial.trim()
            : '';
      if (ALL_ACCESS_PAGES.includes(page) && level in LEVEL_RANK) {
        byPage.set(page, level);
      }
    }
  }
  return ALL_ACCESS_PAGES.map((halaman) => ({
    halaman,
    krendensial: byPage.get(halaman) || 'hide',
  }));
}

function hydrateAdminUserRow(row) {
  if (!row) return null;
  const isOwner = Boolean(row.is_owner);
  const akses = sanitizeAccessRules(parseJsonSafe(row.akses_json, []), isOwner);
  return {
    id: row.id,
    nama: row.nama,
    email: row.email,
    isOwner,
    divisi: row.divisi,
    akses,
    loginTerakhir: row.login_terakhir ?? null,
    hasPasswordConfigured:
      typeof row.password_hash === 'string' &&
      row.password_hash.trim().length > 0 &&
      row.password_hash !== REDACTED_PASSWORD_HASH_MARKER,
  };
}

function hasRbacPermission(user, page, minLevel = 'view') {
  if (!user) return false;
  if (user.isOwner) return true;
  if (!page) return true;
  const rule = (user.akses || []).find((item) => item.halaman === page);
  const level = rule ? rule.krendensial : 'hide';
  return (LEVEL_RANK[level] || 0) >= (LEVEL_RANK[minLevel] || 1);
}

async function authenticateRequest(request, env) {
  const authHeader = request.headers.get('Authorization') || '';
  let token = '';
  let usedCookieSession = false;

  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    token = parseCookieHeader(request, WORKER_SESSION_COOKIE_NAME);
    usedCookieSession = Boolean(token);
  }

  if (!token) {
    return { authenticated: false, status: 401, error: 'Token otorisasi Bearer atau sesi cookie diperlukan.' };
  }

  const method = request.method.toUpperCase();
  if (usedCookieSession && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    if (!isTrustedCookieWriteCsrf(request, env)) {
      return {
        authenticated: false,
        status: 403,
        error: 'Permintaan tulis cookie ditolak oleh validasi CSRF.',
      };
    }
  }

  const authSecret = String(env?.AUTH_SECRET || '').trim();
  if (!authSecret) {
    return {
      authenticated: false,
      status: 503,
      error: 'AUTH_SECRET belum dikonfigurasi pada Cloudflare Worker.',
    };
  }
  const claims = await verifyAuthToken(token, authSecret);
  if (!claims) {
    return { authenticated: false, status: 401, error: 'Sesi token tidak valid atau kedaluwarsa.' };
  }
  const userRow = await getDb(env).prepare(
    'SELECT id, nama, email, password_hash, is_owner, divisi, akses_json, login_terakhir FROM pengguna_admin WHERE id = ? LIMIT 1'
  )
    .bind(claims.sub)
    .first();
  if (!userRow) {
    return { authenticated: false, status: 401, error: 'Akun pengelola tidak ditemukan.' };
  }
  return {
    authenticated: true,
    user: hydrateAdminUserRow(userRow),
  };
}

async function requireAdminPermission(request, env, page, minLevel = 'view') {
  const auth = await authenticateRequest(request, env);
  if (!auth.authenticated) {
    return { ok: false, status: auth.status, error: auth.error };
  }
  if (page && !hasRbacPermission(auth.user, page, minLevel)) {
    return {
      ok: false,
      status: 403,
      error: `Akun Anda tidak memiliki izin ${minLevel} pada modul ${page}.`,
    };
  }
  return { ok: true, user: auth.user };
}

async function requireAdminAnyPermission(request, env, pages, minLevel = 'view') {
  const auth = await authenticateRequest(request, env);
  if (!auth.authenticated) {
    return { ok: false, status: auth.status, error: auth.error };
  }
  const allowed = pages.some((page) => hasRbacPermission(auth.user, page, minLevel));
  if (!allowed) {
    return {
      ok: false,
      status: 403,
      error: `Akun Anda tidak memiliki izin ${minLevel} pada modul ini.`,
    };
  }
  return { ok: true, user: auth.user };
}

function canModifyOwnedRecord(user, row) {
  if (!user) return false;
  if (user.isOwner) return true;
  const ownerId =
    row && typeof row.created_by_user_id === 'string' ? row.created_by_user_id.trim() : '';
  if (!ownerId) return true;
  return ownerId === user.id;
}

function resolveAccountFilterUserId(url, authUser) {
  const mine = url.searchParams.get('mine');
  if (mine === '1' || mine === 'true') {
    return authUser ? authUser.id : null;
  }
  const createdBy = (url.searchParams.get('createdBy') || '').trim();
  return createdBy || null;
}

async function resolvePublicAccountFilter(request, env, url) {
  const mine = url.searchParams.get('mine');
  if (mine === '1' || mine === 'true') {
    const auth = await authenticateRequest(request, env);
    if (!auth.authenticated) {
      return { ok: false, status: auth.status, error: auth.error, userId: null };
    }
    return { ok: true, userId: auth.user.id };
  }
  const createdBy = (url.searchParams.get('createdBy') || '').trim();
  return { ok: true, userId: createdBy || null };
}

// ---------------------------------------------------------------------------
// Row Hydrators (SQL Row -> Frontend JSON Contract)
// ---------------------------------------------------------------------------

function hydrateProductRow(row) {
  return {
    id: row.id,
    slug: row.slug,
    nama: row.nama,
    kategori: row.kategori,
    deskripsiSingkat: row.deskripsi_singkat,
    gambarSampul: row.gambar_sampul || '',
    '3d': row.model_3d || '',
    media: parseJsonSafe(row.media_json, []),
    pilihanWarna: parseJsonSafe(row.pilihan_warna_json, []),
    referensiUkuran: parseJsonSafe(row.referensi_ukuran_json, []),
    meterLari: Boolean(row.meter_lari),
    promo: row.promo || '',
    customisasi: parseJsonSafe(row.customisasi_json, []),
    include: parseJsonSafe(row.include_json, []),
    harga: row.harga_json ? parseJsonSafe(row.harga_json, null) : null,
    createdByUserId: row.created_by_user_id ?? null,
  };
}

function hydratePortfolioRow(row) {
  return {
    id: row.id,
    produkId: row.produk_id || undefined,
    slug: row.slug,
    judul: row.judul,
    kategori: row.kategori,
    cakupan: row.cakupan,
    lokasi: row.lokasi,
    tahun: row.tahun,
    durasi: row.durasi,
    dimensi: parseJsonSafe(row.dimensi_json, []),
    referensiHarga: row.referensi_harga ?? null,
    catatanMaterial: row.catatan_material,
    catatanFinishing: row.catatan_finishing,
    materialDigunakan: parseJsonSafe(row.material_digunakan_json, []),
    deskripsi: row.deskripsi,
    tantangan: row.tantangan,
    solusi: row.solusi,
    gambarUtama: row.gambar_utama,
    galeriGambar: parseJsonSafe(row.galeri_gambar_json, []),
    teksAlt: row.teks_alt,
    tampilDiBeranda: Boolean(row.tampil_di_beranda),
    ulasan: row.ulasan_json ? parseJsonSafe(row.ulasan_json, null) : null,
    createdByUserId: row.created_by_user_id ?? null,
  };
}

function hydrateNewsRow(row) {
  return {
    id: row.id,
    slug: row.slug,
    judul: row.judul,
    kategori: row.kategori,
    ringkasan: row.ringkasan,
    isi: parseJsonSafe(row.isi_json, []),
    gambarSampul: row.gambar_sampul,
    teksAltSampul: row.teks_alt_sampul,
    tanggalTerbit: row.tanggal_terbit,
    judulSeo: row.judul_seo,
    deskripsiSeo: row.deskripsi_seo,
    kataKunciSeo: parseJsonSafe(row.kata_kunci_seo_json, []),
    unggulan: Boolean(row.unggulan),
    createdByUserId: row.created_by_user_id ?? null,
  };
}

function hydrateMaterialRow(row) {
  return {
    id: row.id,
    nama: row.nama,
    kategori: row.kategori,
    ketahananLembap: Number(row.ketahanan_lembap),
    peringkatKeawetan: Number(row.peringkat_keawetan),
    keterjangkauan: Number(row.keterjangkauan),
    terbuatDari: row.terbuat_dari || '',
    kelebihan: parseJsonSafe(row.kelebihan_json, []),
    gambarReferensi: row.gambar_referensi || '',
    cocokUntuk: parseJsonSafe(row.cocok_untuk_json, []),
    ringkasan: row.ringkasan,
    tipsPerawatan: row.tips_perawatan,
    createdByUserId: row.created_by_user_id ?? null,
  };
}

function hydrateFaqRow(row) {
  return {
    id: row.id,
    kategori: row.kategori,
    pertanyaan: row.pertanyaan,
    jawaban: row.jawaban,
    urutan: Number(row.urutan),
    terbit: Boolean(row.terbit),
    createdByUserId: row.created_by_user_id ?? null,
  };
}

function hydratePaymentStageRow(row) {
  return {
    id: row.id,
    urutan: Number(row.urutan),
    nama: row.nama,
    tahap: row.tahap,
    persentase: Number(row.persentase),
    ketentuan: row.ketentuan,
    keterangan: row.ketentuan,
  };
}

function hydrateColorRow(row) {
  return {
    id: row.id,
    nama: row.nama,
    hex: row.hex,
    catatanNuansa: row.catatan_nuansa || '',
  };
}

function hydrateStorageRow(row) {
  return {
    namaKunci: row.nama_kunci,
    tujuan: row.tujuan,
    kategori: row.kategori,
    masaSimpan: row.masa_simpan,
  };
}

function hydrateTransactionRow(row) {
  return {
    id: row.id,
    projectId: row.project_id ?? undefined,
    tanggal: row.tanggal,
    jenis: row.jenis,
    kategori: row.kategori,
    judul: row.judul,
    referensiProyek: row.referensi_proyek,
    pihakTerkait: row.pihak_terkait,
    metodePembayaran: row.metode_pembayaran,
    nominal: Number(row.nominal),
    status: row.status,
    catatan: row.catatan || '',
    dibuatPada: row.dibuat_pada,
    createdByUserId: row.created_by_user_id ?? null,
  };
}

function hydrateContractRow(row) {
  return {
    id: row.id,
    projectId: row.project_id ?? undefined,
    nomorKontrak: row.nomor_kontrak,
    tanggalKontrak: row.tanggal_kontrak || '',
    kotaPenandatanganan: row.kota_penandatanganan || 'Purwakarta',
    status: row.status,
    namaProyek: row.nama_proyek,
    namaKlien: row.nama_klien || '',
    lokasiProyek: row.lokasi_proyek,
    nilaiProyek: Number(row.nilai_proyek),
    persentaseKontrak: Number(row.persentase_kontrak),
    nilaiKontrakTukang: Number(row.nilai_kontrak_tukang),
    perusahaan: row.perusahaan,
    namaPemilik: row.nama_pemilik,
    jabatanPemilik: row.jabatan_pemilik,
    teleponPemilik: row.telepon_pemilik,
    alamatWorkshop: row.alamat_workshop,
    namaPerwakilanTukang: row.nama_perwakilan_tukang,
    jabatanPerwakilanTukang: row.jabatan_perwakilan_tukang,
    teleponPerwakilanTukang: row.telepon_perwakilan_tukang,
    nomorIdentitasTukang: row.nomor_identitas_tukang || '',
    alamatPerwakilanTukang: row.alamat_perwakilan_tukang || '',
    tanggalMulai: row.tanggal_mulai,
    tanggalTargetSelesai: row.tanggal_target_selesai,
    syaratKetentuan: row.syarat_ketentuan || '',
    catatanTambahan: row.catatan_tambahan || '',
    createdByUserId: row.created_by_user_id ?? null,
  };
}

function hydrateProjectProductRow(row) {
  return {
    id: row.product_id || '',
    namaProduk: row.nama_produk || '',
    dimensi: row.dimensi,
    customisasi: row.customisasi || '',
    material: row.material || '',
    finishing: row.finishing || '',
    kodeWarna: row.kode_warna || '',
    tambahan: parseJsonSafe(row.tambahan_json, []),
    spesifikasiMaterial: row.spesifikasi_material,
    spesifikasiManual: Boolean(row.spesifikasi_manual),
    ...(row.satuan ? { satuan: row.satuan } : {}),
    jumlah: Number(row.jumlah),
    hargaSatuan: Number(row.harga_satuan),
    hargaManual: Boolean(row.harga_manual),
  };
}

async function fetchHydratedBusiness(db) {
  const [profile, banksRes, home, stepsRes, about, teamRes, highlightsRes, operational] =
    await Promise.all([
      db.prepare('SELECT * FROM profil_usaha WHERE id = ? LIMIT 1').bind('default').first(),
      db.prepare('SELECT * FROM rekening_bank ORDER BY sort_order ASC, id ASC').all(),
      db.prepare('SELECT * FROM konten_beranda WHERE id = ? LIMIT 1').bind('default').first(),
      db.prepare('SELECT * FROM tahapan_proses ORDER BY sort_order ASC, id ASC').all(),
      db.prepare('SELECT * FROM konten_tentang WHERE id = ? LIMIT 1').bind('default').first(),
      db.prepare('SELECT * FROM anggota_tim ORDER BY sort_order ASC, id ASC').all(),
      db.prepare('SELECT * FROM sorotan_workshop ORDER BY sort_order ASC, id ASC').all(),
      db.prepare('SELECT * FROM info_operasional WHERE id = ? LIMIT 1').bind('default').first(),
    ]);

  if (!profile && !home && !about && !operational) {
    return null;
  }

  return {
    profilUsaha: profile
      ? {
          namaMerek: profile.nama_merek,
          drafSlogan: profile.draf_slogan,
          alamat: parseJsonSafe(profile.alamat_json, {}),
          whatsapp: parseJsonSafe(profile.whatsapp_json, {}),
          mediaSosial: parseJsonSafe(profile.media_sosial_json, {}),
          rekeningBank: parseJsonSafe(profile.rekening_utama_json, {}),
          daftarRekeningBank: (banksRes.results || []).map((b) => ({
            id: b.id,
            namaBank: b.nama_bank,
            namaLengkapBank: b.nama_lengkap_bank,
            kodeBank: b.kode_bank || '',
            nomorRekening: b.nomor_rekening,
            atasNama: b.atas_nama,
            cabang: b.cabang || '',
            logoUrl: b.logo_url || '',
            aktif: Boolean(b.aktif),
          })),
          drafPemilik: parseJsonSafe(profile.draf_pemilik_json, {}),
        }
      : {},
    beranda: home
      ? {
          labelHero: home.label_hero,
          judulHero: home.judul_hero,
          judulHeroBarisDua: home.judul_hero_baris_dua,
          deskripsiHero: home.deskripsi_hero,
          deskripsiHeroBarisDua: home.deskripsi_hero_baris_dua,
          mediaHero: parseJsonSafe(home.media_hero_json, {}),
          labelPortofolio: home.label_portofolio,
          judulPortofolio: home.judul_portofolio,
          labelUnggulan: home.label_unggulan,
          judulUnggulan: home.judul_unggulan,
          labelProses: home.label_proses,
          judulProses: home.judul_proses,
          deskripsiProses: home.deskripsi_proses || '',
          labelTestimoni: home.label_testimoni,
          judulTestimoni: home.judul_testimoni,
          tahapanProses: (stepsRes.results || []).map((st) => ({
            id: st.id,
            nomor: st.nomor,
            judul: st.judul,
            deskripsi: st.deskripsi,
            detail: st.detail || '',
            gambar: st.gambar || '',
            teksAltGambar: st.teks_alt_gambar || '',
          })),
        }
      : {},
    tentang: about
      ? {
          pengantar: about.pengantar,
          gambarWorkshop: about.gambar_workshop || '',
          teksAltWorkshop: about.teks_alt_workshop || '',
          daftarParagraf: parseJsonSafe(about.daftar_paragraf_json, []),
          pernyataanVisi: about.pernyataan_visi,
          daftarMisi: parseJsonSafe(about.daftar_misi_json, []),
          anggotaTim: (teamRes.results || []).map((tm) => ({
            id: tm.id,
            nama: tm.nama,
            inisial: tm.inisial,
            jabatan: tm.jabatan,
            fotoProfil: tm.foto_profil || '',
            teksAltFoto: tm.teks_alt_foto || '',
          })),
          sorotanWorkshop: (highlightsRes.results || []).map((hl) => ({
            id: hl.id,
            nilai: hl.nilai,
            label: hl.label,
            detail: hl.detail,
          })),
        }
      : {},
    operasional: operational
      ? {
          jamOperasional: operational.jam_operasional,
          catatanJadwalSurvei: operational.catatan_jadwal_survei,
          estimasiWaktuProduksi: operational.estimasi_waktu_produksi,
          ringkasanGaransi: operational.ringkasan_garansi,
          areaJangkauanSurvei: parseJsonSafe(operational.area_jangkauan_survei_json, []),
        }
      : {},
  };
}

// ---------------------------------------------------------------------------
// CRUD Handlers per Resource
// ---------------------------------------------------------------------------

async function handleProductsCrud(request, env, itemKey, url, corsHeaders, ctx) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const target = decodeURIComponent(itemKey).trim().toLowerCase();
      const row = await db.prepare(
        'SELECT * FROM produk WHERE LOWER(id) = ? OR LOWER(slug) = ? LIMIT 1'
      )
        .bind(target, target)
        .first();
      if (!row) {
        return jsonResponse({ ok: false, error: 'Produk tidak ditemukan.' }, 404, corsHeaders, true);
      }
      return jsonResponse({ ok: true, resource: 'products', item: hydrateProductRow(row) }, 200, corsHeaders);
    }

    const filterResult = await resolvePublicAccountFilter(request, env, url);
    if (!filterResult.ok) {
      return jsonResponse({ ok: false, error: filterResult.error }, filterResult.status, corsHeaders, true);
    }
    const kategori = (url.searchParams.get('kategori') || '').trim();
    const paging = parsePagination(url);
    const ver = await readSingleSyncVersion(db, 'products');
    const etag = `"products-v${ver}"`;
    const isUnfilteredPublic = !filterResult.userId && !kategori && !paging.enabled;

    if (isUnfilteredPublic) {
      const cond = checkConditionalVersion(request, url, ver, etag);
      if (cond.matched) {
        return cond.preferJson
          ? jsonResponse({ ok: true, resource: 'products', notModified: true, syncVersion: ver }, 200, corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver })
          : notModifiedResponse(corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver });
      }
      const cached = await readEdgeCachedJson(`/api/data/products?v=${ver}`, corsHeaders, { ETag: etag, 'X-Sync-Version': ver });
      if (cached) return cached;
    }

    const clauses = [];
    const bindings = [];
    if (kategori) {
      clauses.push('kategori = ?');
      bindings.push(kategori);
    }
    if (filterResult.userId) {
      clauses.push('created_by_user_id = ?');
      bindings.push(filterResult.userId);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limitSql = paging.enabled ? ' LIMIT ? OFFSET ?' : '';
    const queryBindings = paging.enabled ? [...bindings, paging.limit, paging.offset] : bindings;
    const [res, metaRow] = await Promise.all([
      db.prepare(`SELECT * FROM produk ${whereSql} ORDER BY sort_order ASC, id ASC${limitSql}`)
        .bind(...queryBindings)
        .all(),
      db.prepare('SELECT * FROM meta_katalog WHERE id = ? LIMIT 1').bind('default').first(),
    ]);

    const response = jsonResponse(
      {
        ok: true,
        resource: 'products',
        syncVersion: ver,
        data: {
          versiSkema: Number(metaRow?.versi_skema ?? 6),
          katalogContoh: Boolean(metaRow?.katalog_contoh),
          catatan: metaRow?.catatan || '',
          diperbaruiPada: metaRow?.diperbarui_pada || '',
          kategoriDefault: 'Kitchen Set',
          daftarProduk: (res.results || []).map(hydrateProductRow),
        },
      },
      200,
      corsHeaders,
      Boolean(filterResult.userId),
      { ETag: etag, 'X-Sync-Version': ver }
    );
    if (isUnfilteredPublic) {
      writeEdgeCachedResponse(ctx, `/api/data/products?v=${ver}`, response);
    }
    return response;
  }

  const guard = await requireAdminPermission(request, env, 'produk', 'editor');
  if (!guard.ok) {
    return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);
  }

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.nama || '').trim()) {
      return jsonResponse({ ok: false, error: 'Nama produk wajib diisi.' }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId('katalog');
    const slug = String(body.slug || '').trim() || slugifyText(body.nama) || id;
    const countRow = await db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM produk').first();
    const sortOrder = Number.isFinite(Number(body.sortOrder))
      ? Number(body.sortOrder)
      : Number(countRow?.max_ord || 0) + 1;

    const createdItem = {
      id,
      slug,
      nama: String(body.nama).trim(),
      kategori: String(body.kategori || 'Lainnya').trim(),
      deskripsiSingkat: String(body.deskripsiSingkat || '').trim(),
      gambarSampul: String(body.gambarSampul || '').trim(),
      '3d': String(body['3d'] || body.model3d || '').trim(),
      media: Array.isArray(body.media) ? body.media : [],
      pilihanWarna: Array.isArray(body.pilihanWarna) ? body.pilihanWarna : [],
      referensiUkuran: Array.isArray(body.referensiUkuran) ? body.referensiUkuran : [],
      meterLari: Boolean(body.meterLari),
      promo: String(body.promo || ''),
      customisasi: Array.isArray(body.customisasi) ? body.customisasi : [],
      include: Array.isArray(body.include) ? body.include : [],
      harga: body.harga ?? null,
      createdByUserId: guard.user.id,
    };

    await db.batch([
      db.prepare(
        `INSERT INTO produk (
          id, slug, nama, kategori, deskripsi_singkat, gambar_sampul, model_3d,
          media_json, pilihan_warna_json, referensi_ukuran_json, meter_lari,
          promo, customisasi_json, include_json, harga_json, sort_order, created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        createdItem.id,
        createdItem.slug,
        createdItem.nama,
        createdItem.kategori,
        createdItem.deskripsiSingkat,
        createdItem.gambarSampul,
        createdItem['3d'],
        JSON.stringify(createdItem.media),
        JSON.stringify(createdItem.pilihanWarna),
        JSON.stringify(createdItem.referensiUkuran),
        createdItem.meterLari ? 1 : 0,
        createdItem.promo,
        JSON.stringify(createdItem.customisasi),
        JSON.stringify(createdItem.include),
        createdItem.harga ? JSON.stringify(createdItem.harga) : null,
        sortOrder,
        guard.user.id
      ),
      ...buildBumpSyncStatements(db, ['public', 'products']),
    ]);

    return jsonResponse({ ok: true, item: createdItem }, 201, corsHeaders, true);
  }

  if (!itemKey) {
    return jsonResponse({ ok: false, error: 'ID atau slug produk diperlukan.' }, 400, corsHeaders, true);
  }
  const target = decodeURIComponent(itemKey).trim().toLowerCase();
  const existing = await db.prepare(
    'SELECT * FROM produk WHERE LOWER(id) = ? OR LOWER(slug) = ? LIMIT 1'
  )
    .bind(target, target)
    .first();
  if (!existing) {
    return jsonResponse({ ok: false, error: 'Produk tidak ditemukan.' }, 404, corsHeaders, true);
  }
  if (!canModifyOwnedRecord(guard.user, existing)) {
    return jsonResponse(
      { ok: false, error: 'Anda tidak memiliki izin mengubah atau menghapus data milik akun lain.' },
      403,
      corsHeaders,
      true
    );
  }

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) {
      return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    }
    const currentItem = hydrateProductRow(existing);
    const merged = { ...currentItem, ...body };
    const nextSlug = String(body.slug || merged.slug || slugifyText(merged.nama) || existing.id).trim();
    const nextItem = {
      id: existing.id,
      slug: nextSlug,
      nama: String(merged.nama || '').trim(),
      kategori: String(merged.kategori || '').trim(),
      deskripsiSingkat: String(merged.deskripsiSingkat || '').trim(),
      gambarSampul: String(merged.gambarSampul || '').trim(),
      '3d': String(merged['3d'] || body.model3d || '').trim(),
      media: Array.isArray(merged.media) ? merged.media : [],
      pilihanWarna: Array.isArray(merged.pilihanWarna) ? merged.pilihanWarna : [],
      referensiUkuran: Array.isArray(merged.referensiUkuran) ? merged.referensiUkuran : [],
      meterLari: Boolean(merged.meterLari),
      promo: String(merged.promo || ''),
      customisasi: Array.isArray(merged.customisasi) ? merged.customisasi : [],
      include: Array.isArray(merged.include) ? merged.include : [],
      harga: merged.harga ?? null,
      createdByUserId: currentItem.createdByUserId,
    };

    if (isDeepEqual(currentItem, nextItem)) {
      return jsonResponse({ ok: true, unchanged: true, item: currentItem }, 200, corsHeaders, true);
    }

    await db.batch([
      db.prepare(
        `UPDATE produk SET
          slug = ?, nama = ?, kategori = ?, deskripsi_singkat = ?, gambar_sampul = ?,
          model_3d = ?, media_json = ?, pilihan_warna_json = ?, referensi_ukuran_json = ?,
          meter_lari = ?, promo = ?, customisasi_json = ?, include_json = ?, harga_json = ?
        WHERE id = ?`
      ).bind(
        nextItem.slug,
        nextItem.nama,
        nextItem.kategori,
        nextItem.deskripsiSingkat,
        nextItem.gambarSampul,
        nextItem['3d'],
        JSON.stringify(nextItem.media),
        JSON.stringify(nextItem.pilihanWarna),
        JSON.stringify(nextItem.referensiUkuran),
        nextItem.meterLari ? 1 : 0,
        nextItem.promo,
        JSON.stringify(nextItem.customisasi),
        JSON.stringify(nextItem.include),
        nextItem.harga ? JSON.stringify(nextItem.harga) : null,
        existing.id
      ),
      ...buildBumpSyncStatements(db, ['public', 'products']),
    ]);

    return jsonResponse({ ok: true, item: nextItem }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await db.batch([
      db.prepare('UPDATE portofolio_proyek SET produk_id = NULL WHERE produk_id = ?').bind(existing.id),
      db.prepare('UPDATE produk_proyek SET product_id = NULL WHERE product_id = ?').bind(existing.id),
      db.prepare('DELETE FROM produk WHERE id = ?').bind(existing.id),
      ...buildBumpSyncStatements(db, ['public', 'products', 'portfolio', 'admin', 'projects']),
    ]);
    return jsonResponse({ ok: true, deletedId: existing.id }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handlePortfolioCrud(request, env, itemKey, url, corsHeaders, ctx) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const target = decodeURIComponent(itemKey).trim().toLowerCase();
      const row = await db.prepare(
        'SELECT * FROM portofolio_proyek WHERE LOWER(id) = ? OR LOWER(slug) = ? LIMIT 1'
      )
        .bind(target, target)
        .first();
      if (!row) {
        return jsonResponse({ ok: false, error: 'Portofolio tidak ditemukan.' }, 404, corsHeaders, true);
      }
      return jsonResponse({ ok: true, resource: 'portfolio', item: hydratePortfolioRow(row) }, 200, corsHeaders);
    }

    const filterResult = await resolvePublicAccountFilter(request, env, url);
    if (!filterResult.ok) {
      return jsonResponse({ ok: false, error: filterResult.error }, filterResult.status, corsHeaders, true);
    }
    const paging = parsePagination(url);
    const ver = await readSingleSyncVersion(db, 'portfolio');
    const etag = `"portfolio-v${ver}"`;
    const isUnfilteredPublic = !filterResult.userId && !paging.enabled;
    if (isUnfilteredPublic) {
      const cond = checkConditionalVersion(request, url, ver, etag);
      if (cond.matched) {
        return cond.preferJson
          ? jsonResponse({ ok: true, resource: 'portfolio', notModified: true, syncVersion: ver }, 200, corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver })
          : notModifiedResponse(corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver });
      }
      const cached = await readEdgeCachedJson(`/api/data/portfolio?v=${ver}`, corsHeaders, { ETag: etag, 'X-Sync-Version': ver });
      if (cached) return cached;
    }

    const clauses = [];
    const bindings = [];
    if (filterResult.userId) {
      clauses.push('created_by_user_id = ?');
      bindings.push(filterResult.userId);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limitSql = paging.enabled ? ' LIMIT ? OFFSET ?' : '';
    const queryBindings = paging.enabled ? [...bindings, paging.limit, paging.offset] : bindings;
    const res = await db.prepare(
      `SELECT * FROM portofolio_proyek ${whereSql} ORDER BY sort_order ASC, id ASC${limitSql}`
    )
      .bind(...queryBindings)
      .all();
    const response = jsonResponse(
      { ok: true, resource: 'portfolio', syncVersion: ver, data: (res.results || []).map(hydratePortfolioRow) },
      200,
      corsHeaders,
      Boolean(filterResult.userId),
      { ETag: etag, 'X-Sync-Version': ver }
    );
    if (isUnfilteredPublic) {
      writeEdgeCachedResponse(ctx, `/api/data/portfolio?v=${ver}`, response);
    }
    return response;
  }

  const guard = await requireAdminPermission(request, env, 'portofolio', 'editor');
  if (!guard.ok) {
    return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);
  }

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.judul || '').trim()) {
      return jsonResponse({ ok: false, error: 'Judul portofolio wajib diisi.' }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId('pf');
    const slug = String(body.slug || '').trim() || slugifyText(body.judul) || id;
    const requestedProductId = body.produkId ? String(body.produkId).trim() : '';
    const [countRow, validProductRow] = await Promise.all([
      db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM portofolio_proyek').first(),
      requestedProductId
        ? db.prepare('SELECT id FROM produk WHERE id = ? LIMIT 1').bind(requestedProductId).first()
        : Promise.resolve(null),
    ]);
    const sortOrder = Number(countRow?.max_ord || 0) + 1;
    const resolvedProductId = validProductRow?.id || null;

    const createdItem = {
      id,
      produkId: resolvedProductId || undefined,
      slug,
      judul: String(body.judul).trim(),
      kategori: String(body.kategori || 'Interior').trim(),
      cakupan: String(body.cakupan || '').trim(),
      lokasi: String(body.lokasi || '').trim(),
      tahun: String(body.tahun || new Date().getFullYear()).trim(),
      durasi: String(body.durasi || '').trim(),
      dimensi: Array.isArray(body.dimensi) ? body.dimensi : [],
      referensiHarga: body.referensiHarga !== undefined && body.referensiHarga !== null ? Number(body.referensiHarga) : null,
      catatanMaterial: String(body.catatanMaterial || ''),
      catatanFinishing: String(body.catatanFinishing || ''),
      materialDigunakan: Array.isArray(body.materialDigunakan) ? body.materialDigunakan : [],
      deskripsi: String(body.deskripsi || ''),
      tantangan: String(body.tantangan || ''),
      solusi: String(body.solusi || ''),
      gambarUtama: String(body.gambarUtama || ''),
      galeriGambar: Array.isArray(body.galeriGambar) ? body.galeriGambar : [],
      teksAlt: String(body.teksAlt || body.judul),
      tampilDiBeranda: Boolean(body.tampilDiBeranda),
      ulasan: body.ulasan || null,
      createdByUserId: guard.user.id,
    };

    await db.batch([
      db.prepare(
        `INSERT INTO portofolio_proyek (
          id, produk_id, slug, judul, kategori, cakupan, lokasi, tahun, durasi,
          dimensi_json, referensi_harga, catatan_material, catatan_finishing,
          material_digunakan_json, deskripsi, tantangan, solusi, gambar_utama,
          galeri_gambar_json, teks_alt, tampil_di_beranda, ulasan_json, sort_order, created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        createdItem.id,
        resolvedProductId,
        createdItem.slug,
        createdItem.judul,
        createdItem.kategori,
        createdItem.cakupan,
        createdItem.lokasi,
        createdItem.tahun,
        createdItem.durasi,
        JSON.stringify(createdItem.dimensi),
        createdItem.referensiHarga,
        createdItem.catatanMaterial,
        createdItem.catatanFinishing,
        JSON.stringify(createdItem.materialDigunakan),
        createdItem.deskripsi,
        createdItem.tantangan,
        createdItem.solusi,
        createdItem.gambarUtama,
        JSON.stringify(createdItem.galeriGambar),
        createdItem.teksAlt,
        createdItem.tampilDiBeranda ? 1 : 0,
        createdItem.ulasan ? JSON.stringify(createdItem.ulasan) : null,
        sortOrder,
        guard.user.id
      ),
      ...buildBumpSyncStatements(db, ['public', 'portfolio']),
    ]);

    return jsonResponse({ ok: true, item: createdItem }, 201, corsHeaders, true);
  }

  if (!itemKey) {
    return jsonResponse({ ok: false, error: 'ID portofolio diperlukan.' }, 400, corsHeaders, true);
  }
  const target = decodeURIComponent(itemKey).trim().toLowerCase();
  const existing = await db.prepare(
    'SELECT * FROM portofolio_proyek WHERE LOWER(id) = ? OR LOWER(slug) = ? LIMIT 1'
  )
    .bind(target, target)
    .first();
  if (!existing) {
    return jsonResponse({ ok: false, error: 'Portofolio tidak ditemukan.' }, 404, corsHeaders, true);
  }
  if (!canModifyOwnedRecord(guard.user, existing)) {
    return jsonResponse(
      { ok: false, error: 'Anda tidak memiliki izin mengubah atau menghapus data milik akun lain.' },
      403,
      corsHeaders,
      true
    );
  }

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const currentItem = hydratePortfolioRow(existing);
    const merged = { ...currentItem, ...body };
    const nextSlug = String(body.slug || merged.slug || slugifyText(merged.judul) || existing.id).trim();
    const requestedProductId = merged.produkId ? String(merged.produkId).trim() : '';
    const validProductRow = requestedProductId
      ? requestedProductId === currentItem.produkId
        ? { id: currentItem.produkId }
        : await db.prepare('SELECT id FROM produk WHERE id = ? LIMIT 1').bind(requestedProductId).first()
      : null;
    const resolvedProductId = validProductRow?.id || null;

    const nextItem = {
      id: existing.id,
      produkId: resolvedProductId || undefined,
      slug: nextSlug,
      judul: String(merged.judul || '').trim(),
      kategori: String(merged.kategori || '').trim(),
      cakupan: String(merged.cakupan || '').trim(),
      lokasi: String(merged.lokasi || '').trim(),
      tahun: String(merged.tahun || '').trim(),
      durasi: String(merged.durasi || '').trim(),
      dimensi: Array.isArray(merged.dimensi) ? merged.dimensi : [],
      referensiHarga: merged.referensiHarga !== undefined && merged.referensiHarga !== null ? Number(merged.referensiHarga) : null,
      catatanMaterial: String(merged.catatanMaterial || ''),
      catatanFinishing: String(merged.catatanFinishing || ''),
      materialDigunakan: Array.isArray(merged.materialDigunakan) ? merged.materialDigunakan : [],
      deskripsi: String(merged.deskripsi || ''),
      tantangan: String(merged.tantangan || ''),
      solusi: String(merged.solusi || ''),
      gambarUtama: String(merged.gambarUtama || ''),
      galeriGambar: Array.isArray(merged.galeriGambar) ? merged.galeriGambar : [],
      teksAlt: String(merged.teksAlt || ''),
      tampilDiBeranda: Boolean(merged.tampilDiBeranda),
      ulasan: merged.ulasan || null,
      createdByUserId: currentItem.createdByUserId,
    };

    if (isDeepEqual(currentItem, nextItem)) {
      return jsonResponse({ ok: true, unchanged: true, item: currentItem }, 200, corsHeaders, true);
    }

    await db.batch([
      db.prepare(
        `UPDATE portofolio_proyek SET
          produk_id = ?, slug = ?, judul = ?, kategori = ?, cakupan = ?, lokasi = ?,
          tahun = ?, durasi = ?, dimensi_json = ?, referensi_harga = ?, catatan_material = ?,
          catatan_finishing = ?, material_digunakan_json = ?, deskripsi = ?, tantangan = ?,
          solusi = ?, gambar_utama = ?, galeri_gambar_json = ?, teks_alt = ?,
          tampil_di_beranda = ?, ulasan_json = ?
        WHERE id = ?`
      ).bind(
        resolvedProductId,
        nextItem.slug,
        nextItem.judul,
        nextItem.kategori,
        nextItem.cakupan,
        nextItem.lokasi,
        nextItem.tahun,
        nextItem.durasi,
        JSON.stringify(nextItem.dimensi),
        nextItem.referensiHarga,
        nextItem.catatanMaterial,
        nextItem.catatanFinishing,
        JSON.stringify(nextItem.materialDigunakan),
        nextItem.deskripsi,
        nextItem.tantangan,
        nextItem.solusi,
        nextItem.gambarUtama,
        JSON.stringify(nextItem.galeriGambar),
        nextItem.teksAlt,
        nextItem.tampilDiBeranda ? 1 : 0,
        nextItem.ulasan ? JSON.stringify(nextItem.ulasan) : null,
        existing.id
      ),
      ...buildBumpSyncStatements(db, ['public', 'portfolio']),
    ]);
    return jsonResponse({ ok: true, item: nextItem }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM portofolio_proyek WHERE id = ?').bind(existing.id),
      ...buildBumpSyncStatements(db, ['public', 'portfolio']),
    ]);
    return jsonResponse({ ok: true, deletedId: existing.id }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleNewsCrud(request, env, itemKey, url, corsHeaders, ctx) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const target = decodeURIComponent(itemKey).trim().toLowerCase();
      const row = await db.prepare(
        'SELECT * FROM artikel_berita WHERE LOWER(id) = ? OR LOWER(slug) = ? LIMIT 1'
      )
        .bind(target, target)
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Berita tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'news', item: hydrateNewsRow(row) }, 200, corsHeaders);
    }
    const filterResult = await resolvePublicAccountFilter(request, env, url);
    if (!filterResult.ok) {
      return jsonResponse({ ok: false, error: filterResult.error }, filterResult.status, corsHeaders, true);
    }
    const paging = parsePagination(url);
    const ver = await readSingleSyncVersion(db, 'news');
    const etag = `"news-v${ver}"`;
    const isUnfilteredPublic = !filterResult.userId && !paging.enabled;
    if (isUnfilteredPublic) {
      const cond = checkConditionalVersion(request, url, ver, etag);
      if (cond.matched) {
        return cond.preferJson
          ? jsonResponse({ ok: true, resource: 'news', notModified: true, syncVersion: ver }, 200, corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver })
          : notModifiedResponse(corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver });
      }
      const cached = await readEdgeCachedJson(`/api/data/news?v=${ver}`, corsHeaders, { ETag: etag, 'X-Sync-Version': ver });
      if (cached) return cached;
    }

    const clauses = [];
    const bindings = [];
    if (filterResult.userId) {
      clauses.push('created_by_user_id = ?');
      bindings.push(filterResult.userId);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limitSql = paging.enabled ? ' LIMIT ? OFFSET ?' : '';
    const queryBindings = paging.enabled ? [...bindings, paging.limit, paging.offset] : bindings;
    const res = await db.prepare(
      `SELECT * FROM artikel_berita ${whereSql} ORDER BY tanggal_terbit DESC, id ASC${limitSql}`
    )
      .bind(...queryBindings)
      .all();
    const response = jsonResponse(
      { ok: true, resource: 'news', syncVersion: ver, data: (res.results || []).map(hydrateNewsRow) },
      200,
      corsHeaders,
      Boolean(filterResult.userId),
      { ETag: etag, 'X-Sync-Version': ver }
    );
    if (isUnfilteredPublic) {
      writeEdgeCachedResponse(ctx, `/api/data/news?v=${ver}`, response);
    }
    return response;
  }

  const guard = await requireAdminPermission(request, env, 'berita', 'editor');
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.judul || '').trim()) {
      return jsonResponse({ ok: false, error: 'Judul berita wajib diisi.' }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId('brt');
    const slug = String(body.slug || '').trim() || slugifyText(body.judul) || id;
    const createdItem = {
      id,
      slug,
      judul: String(body.judul).trim(),
      kategori: String(body.kategori || 'Tips Interior').trim(),
      ringkasan: String(body.ringkasan || ''),
      isi: Array.isArray(body.isi) ? body.isi : [],
      gambarSampul: String(body.gambarSampul || ''),
      teksAltSampul: String(body.teksAltSampul || body.judul),
      tanggalTerbit: String(body.tanggalTerbit || new Date().toISOString().slice(0, 10)),
      judulSeo: String(body.judulSeo || body.judul),
      deskripsiSeo: String(body.deskripsiSeo || body.ringkasan || ''),
      kataKunciSeo: Array.isArray(body.kataKunciSeo) ? body.kataKunciSeo : [],
      unggulan: Boolean(body.unggulan),
      createdByUserId: guard.user.id,
    };

    await db.batch([
      db.prepare(
        `INSERT INTO artikel_berita (
          id, slug, judul, kategori, ringkasan, isi_json, gambar_sampul,
          teks_alt_sampul, tanggal_terbit, judul_seo, deskripsi_seo, kata_kunci_seo_json,
          unggulan, created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        createdItem.id,
        createdItem.slug,
        createdItem.judul,
        createdItem.kategori,
        createdItem.ringkasan,
        JSON.stringify(createdItem.isi),
        createdItem.gambarSampul,
        createdItem.teksAltSampul,
        createdItem.tanggalTerbit,
        createdItem.judulSeo,
        createdItem.deskripsiSeo,
        JSON.stringify(createdItem.kataKunciSeo),
        createdItem.unggulan ? 1 : 0,
        guard.user.id
      ),
      ...buildBumpSyncStatements(db, ['public', 'news']),
    ]);
    return jsonResponse({ ok: true, item: createdItem }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID berita diperlukan.' }, 400, corsHeaders, true);
  const target = decodeURIComponent(itemKey).trim().toLowerCase();
  const existing = await db.prepare(
    'SELECT * FROM artikel_berita WHERE LOWER(id) = ? OR LOWER(slug) = ? LIMIT 1'
  )
    .bind(target, target)
    .first();
  if (!existing) return jsonResponse({ ok: false, error: 'Berita tidak ditemukan.' }, 404, corsHeaders, true);
  if (!canModifyOwnedRecord(guard.user, existing)) {
    return jsonResponse(
      { ok: false, error: 'Anda tidak memiliki izin mengubah atau menghapus data milik akun lain.' },
      403,
      corsHeaders,
      true
    );
  }

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const currentItem = hydrateNewsRow(existing);
    const merged = { ...currentItem, ...body };
    const nextSlug = String(body.slug || merged.slug || slugifyText(merged.judul) || existing.id).trim();
    const nextItem = {
      id: existing.id,
      slug: nextSlug,
      judul: String(merged.judul || '').trim(),
      kategori: String(merged.kategori || '').trim(),
      ringkasan: String(merged.ringkasan || ''),
      isi: Array.isArray(merged.isi) ? merged.isi : [],
      gambarSampul: String(merged.gambarSampul || ''),
      teksAltSampul: String(merged.teksAltSampul || ''),
      tanggalTerbit: String(merged.tanggalTerbit || ''),
      judulSeo: String(merged.judulSeo || ''),
      deskripsiSeo: String(merged.deskripsiSeo || ''),
      kataKunciSeo: Array.isArray(merged.kataKunciSeo) ? merged.kataKunciSeo : [],
      unggulan: Boolean(merged.unggulan),
      createdByUserId: currentItem.createdByUserId,
    };
    if (isDeepEqual(currentItem, nextItem)) {
      return jsonResponse({ ok: true, unchanged: true, item: currentItem }, 200, corsHeaders, true);
    }

    await db.batch([
      db.prepare(
        `UPDATE artikel_berita SET
          slug = ?, judul = ?, kategori = ?, ringkasan = ?, isi_json = ?, gambar_sampul = ?,
          teks_alt_sampul = ?, tanggal_terbit = ?, judul_seo = ?, deskripsi_seo = ?,
          kata_kunci_seo_json = ?, unggulan = ?
        WHERE id = ?`
      ).bind(
        nextItem.slug,
        nextItem.judul,
        nextItem.kategori,
        nextItem.ringkasan,
        JSON.stringify(nextItem.isi),
        nextItem.gambarSampul,
        nextItem.teksAltSampul,
        nextItem.tanggalTerbit,
        nextItem.judulSeo,
        nextItem.deskripsiSeo,
        JSON.stringify(nextItem.kataKunciSeo),
        nextItem.unggulan ? 1 : 0,
        existing.id
      ),
      ...buildBumpSyncStatements(db, ['public', 'news']),
    ]);
    return jsonResponse({ ok: true, item: nextItem }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM artikel_berita WHERE id = ?').bind(existing.id),
      ...buildBumpSyncStatements(db, ['public', 'news']),
    ]);
    return jsonResponse({ ok: true, deletedId: existing.id }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleMaterialsCrud(request, env, itemKey, url, corsHeaders, ctx) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const target = decodeURIComponent(itemKey).trim().toLowerCase();
      const row = await db.prepare('SELECT * FROM spesifikasi_material WHERE LOWER(id) = ? LIMIT 1')
        .bind(target)
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Material tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'materials', item: hydrateMaterialRow(row) }, 200, corsHeaders);
    }
    const filterResult = await resolvePublicAccountFilter(request, env, url);
    if (!filterResult.ok) {
      return jsonResponse({ ok: false, error: filterResult.error }, filterResult.status, corsHeaders, true);
    }
    const paging = parsePagination(url);
    const ver = await readSingleSyncVersion(db, 'materials');
    const etag = `"materials-v${ver}"`;
    const isUnfilteredPublic = !filterResult.userId && !paging.enabled;
    if (isUnfilteredPublic) {
      const cond = checkConditionalVersion(request, url, ver, etag);
      if (cond.matched) {
        return cond.preferJson
          ? jsonResponse({ ok: true, resource: 'materials', notModified: true, syncVersion: ver }, 200, corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver })
          : notModifiedResponse(corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver });
      }
      const cached = await readEdgeCachedJson(`/api/data/materials?v=${ver}`, corsHeaders, { ETag: etag, 'X-Sync-Version': ver });
      if (cached) return cached;
    }

    const clauses = [];
    const bindings = [];
    if (filterResult.userId) {
      clauses.push('created_by_user_id = ?');
      bindings.push(filterResult.userId);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limitSql = paging.enabled ? ' LIMIT ? OFFSET ?' : '';
    const queryBindings = paging.enabled ? [...bindings, paging.limit, paging.offset] : bindings;
    const res = await db.prepare(
      `SELECT * FROM spesifikasi_material ${whereSql} ORDER BY sort_order ASC, id ASC${limitSql}`
    )
      .bind(...queryBindings)
      .all();
    const response = jsonResponse(
      { ok: true, resource: 'materials', syncVersion: ver, data: (res.results || []).map(hydrateMaterialRow) },
      200,
      corsHeaders,
      Boolean(filterResult.userId),
      { ETag: etag, 'X-Sync-Version': ver }
    );
    if (isUnfilteredPublic) {
      writeEdgeCachedResponse(ctx, `/api/data/materials?v=${ver}`, response);
    }
    return response;
  }

  const guard = await requireAdminPermission(request, env, 'material', 'editor');
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.nama || '').trim()) {
      return jsonResponse({ ok: false, error: 'Nama material wajib diisi.' }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId('mat');
    const kategori = body.kategori === 'finishing' ? 'finishing' : 'papan';
    const countRow = await db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM spesifikasi_material').first();
    const createdItem = {
      id,
      nama: String(body.nama).trim(),
      kategori,
      ketahananLembap: Number(body.ketahananLembap ?? 80),
      peringkatKeawetan: Number(body.peringkatKeawetan ?? 80),
      keterjangkauan: Number(body.keterjangkauan ?? 80),
      terbuatDari: String(body.terbuatDari || ''),
      kelebihan: Array.isArray(body.kelebihan) ? body.kelebihan : [],
      gambarReferensi: String(body.gambarReferensi || ''),
      cocokUntuk: Array.isArray(body.cocokUntuk) ? body.cocokUntuk : [],
      ringkasan: String(body.ringkasan || ''),
      tipsPerawatan: String(body.tipsPerawatan || ''),
      createdByUserId: guard.user.id,
    };
    await db.batch([
      db.prepare(
        `INSERT INTO spesifikasi_material (
          id, nama, kategori, ketahanan_lembap, peringkat_keawetan, keterjangkauan,
          terbuat_dari, kelebihan_json, gambar_referensi, cocok_untuk_json,
          ringkasan, tips_perawatan, sort_order, created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        createdItem.id,
        createdItem.nama,
        createdItem.kategori,
        createdItem.ketahananLembap,
        createdItem.peringkatKeawetan,
        createdItem.keterjangkauan,
        createdItem.terbuatDari,
        JSON.stringify(createdItem.kelebihan),
        createdItem.gambarReferensi,
        JSON.stringify(createdItem.cocokUntuk),
        createdItem.ringkasan,
        createdItem.tipsPerawatan,
        Number(countRow?.max_ord || 0) + 1,
        guard.user.id
      ),
      ...buildBumpSyncStatements(db, ['public', 'materials']),
    ]);
    return jsonResponse({ ok: true, item: createdItem }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID material diperlukan.' }, 400, corsHeaders, true);
  const existing = await db.prepare('SELECT * FROM spesifikasi_material WHERE LOWER(id) = ? LIMIT 1')
    .bind(decodeURIComponent(itemKey).trim().toLowerCase())
    .first();
  if (!existing) return jsonResponse({ ok: false, error: 'Material tidak ditemukan.' }, 404, corsHeaders, true);
  if (!canModifyOwnedRecord(guard.user, existing)) {
    return jsonResponse(
      { ok: false, error: 'Anda tidak memiliki izin mengubah atau menghapus data milik akun lain.' },
      403,
      corsHeaders,
      true
    );
  }

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const currentItem = hydrateMaterialRow(existing);
    const merged = { ...currentItem, ...body };
    const kategori = merged.kategori === 'finishing' ? 'finishing' : 'papan';
    const nextItem = {
      id: existing.id,
      nama: String(merged.nama || '').trim(),
      kategori,
      ketahananLembap: Number(merged.ketahananLembap ?? 80),
      peringkatKeawetan: Number(merged.peringkatKeawetan ?? 80),
      keterjangkauan: Number(merged.keterjangkauan ?? 80),
      terbuatDari: String(merged.terbuatDari || ''),
      kelebihan: Array.isArray(merged.kelebihan) ? merged.kelebihan : [],
      gambarReferensi: String(merged.gambarReferensi || ''),
      cocokUntuk: Array.isArray(merged.cocokUntuk) ? merged.cocokUntuk : [],
      ringkasan: String(merged.ringkasan || ''),
      tipsPerawatan: String(merged.tipsPerawatan || ''),
      createdByUserId: currentItem.createdByUserId,
    };
    if (isDeepEqual(currentItem, nextItem)) {
      return jsonResponse({ ok: true, unchanged: true, item: currentItem }, 200, corsHeaders, true);
    }

    await db.batch([
      db.prepare(
        `UPDATE spesifikasi_material SET
          nama = ?, kategori = ?, ketahanan_lembap = ?, peringkat_keawetan = ?,
          keterjangkauan = ?, terbuat_dari = ?, kelebihan_json = ?, gambar_referensi = ?,
          cocok_untuk_json = ?, ringkasan = ?, tips_perawatan = ?
        WHERE id = ?`
      ).bind(
        nextItem.nama,
        nextItem.kategori,
        nextItem.ketahananLembap,
        nextItem.peringkatKeawetan,
        nextItem.keterjangkauan,
        nextItem.terbuatDari,
        JSON.stringify(nextItem.kelebihan),
        nextItem.gambarReferensi,
        JSON.stringify(nextItem.cocokUntuk),
        nextItem.ringkasan,
        nextItem.tipsPerawatan,
        existing.id
      ),
      ...buildBumpSyncStatements(db, ['public', 'materials']),
    ]);
    return jsonResponse({ ok: true, item: nextItem }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM spesifikasi_material WHERE id = ?').bind(existing.id),
      ...buildBumpSyncStatements(db, ['public', 'materials']),
    ]);
    return jsonResponse({ ok: true, deletedId: existing.id }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleFaqsCrud(request, env, itemKey, url, corsHeaders, ctx) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await db.prepare('SELECT * FROM daftar_faq WHERE LOWER(id) = ? LIMIT 1')
        .bind(decodeURIComponent(itemKey).trim().toLowerCase())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'FAQ tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'faqs', item: hydrateFaqRow(row) }, 200, corsHeaders);
    }
    const filterResult = await resolvePublicAccountFilter(request, env, url);
    if (!filterResult.ok) {
      return jsonResponse({ ok: false, error: filterResult.error }, filterResult.status, corsHeaders, true);
    }
    const paging = parsePagination(url);
    const ver = await readSingleSyncVersion(db, 'faqs');
    const etag = `"faqs-v${ver}"`;
    const isUnfilteredPublic = !filterResult.userId && !paging.enabled;
    if (isUnfilteredPublic) {
      const cond = checkConditionalVersion(request, url, ver, etag);
      if (cond.matched) {
        return cond.preferJson
          ? jsonResponse({ ok: true, resource: 'faqs', notModified: true, syncVersion: ver }, 200, corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver })
          : notModifiedResponse(corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver });
      }
      const cached = await readEdgeCachedJson(`/api/data/faqs?v=${ver}`, corsHeaders, { ETag: etag, 'X-Sync-Version': ver });
      if (cached) return cached;
    }

    const clauses = [];
    const bindings = [];
    if (filterResult.userId) {
      clauses.push('created_by_user_id = ?');
      bindings.push(filterResult.userId);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limitSql = paging.enabled ? ' LIMIT ? OFFSET ?' : '';
    const queryBindings = paging.enabled ? [...bindings, paging.limit, paging.offset] : bindings;
    const res = await db.prepare(`SELECT * FROM daftar_faq ${whereSql} ORDER BY urutan ASC, id ASC${limitSql}`)
      .bind(...queryBindings)
      .all();
    const response = jsonResponse(
      { ok: true, resource: 'faqs', syncVersion: ver, data: (res.results || []).map(hydrateFaqRow) },
      200,
      corsHeaders,
      Boolean(filterResult.userId),
      { ETag: etag, 'X-Sync-Version': ver }
    );
    if (isUnfilteredPublic) {
      writeEdgeCachedResponse(ctx, `/api/data/faqs?v=${ver}`, response);
    }
    return response;
  }

  const guard = await requireAdminPermission(request, env, 'faq', 'editor');
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.pertanyaan || '').trim()) {
      return jsonResponse({ ok: false, error: 'Pertanyaan FAQ wajib diisi.' }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId('faq');
    const countRow = await db.prepare('SELECT COALESCE(MAX(urutan), 0) AS max_ord FROM daftar_faq').first();
    const createdItem = {
      id,
      kategori: String(body.kategori || 'Umum').trim(),
      pertanyaan: String(body.pertanyaan).trim(),
      jawaban: String(body.jawaban || '').trim(),
      urutan: Number.isFinite(Number(body.urutan)) ? Number(body.urutan) : Number(countRow?.max_ord || 0) + 1,
      terbit: body.terbit !== false,
      createdByUserId: guard.user.id,
    };
    await db.batch([
      db.prepare(
        'INSERT INTO daftar_faq (id, kategori, pertanyaan, jawaban, urutan, terbit, created_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).bind(
        createdItem.id,
        createdItem.kategori,
        createdItem.pertanyaan,
        createdItem.jawaban,
        createdItem.urutan,
        createdItem.terbit ? 1 : 0,
        guard.user.id
      ),
      ...buildBumpSyncStatements(db, ['public', 'faqs']),
    ]);
    return jsonResponse({ ok: true, item: createdItem }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID FAQ diperlukan.' }, 400, corsHeaders, true);
  const existing = await db.prepare('SELECT * FROM daftar_faq WHERE LOWER(id) = ? LIMIT 1')
    .bind(decodeURIComponent(itemKey).trim().toLowerCase())
    .first();
  if (!existing) return jsonResponse({ ok: false, error: 'FAQ tidak ditemukan.' }, 404, corsHeaders, true);
  if (!canModifyOwnedRecord(guard.user, existing)) {
    return jsonResponse(
      { ok: false, error: 'Anda tidak memiliki izin mengubah atau menghapus data milik akun lain.' },
      403,
      corsHeaders,
      true
    );
  }

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const currentItem = hydrateFaqRow(existing);
    const merged = { ...currentItem, ...body };
    const nextItem = {
      id: existing.id,
      kategori: String(merged.kategori || 'Umum').trim(),
      pertanyaan: String(merged.pertanyaan || '').trim(),
      jawaban: String(merged.jawaban || '').trim(),
      urutan: Number(merged.urutan || 1),
      terbit: merged.terbit !== false,
      createdByUserId: currentItem.createdByUserId,
    };
    if (isDeepEqual(currentItem, nextItem)) {
      return jsonResponse({ ok: true, unchanged: true, item: currentItem }, 200, corsHeaders, true);
    }
    await db.batch([
      db.prepare(
        'UPDATE daftar_faq SET kategori = ?, pertanyaan = ?, jawaban = ?, urutan = ?, terbit = ? WHERE id = ?'
      ).bind(
        nextItem.kategori,
        nextItem.pertanyaan,
        nextItem.jawaban,
        nextItem.urutan,
        nextItem.terbit ? 1 : 0,
        existing.id
      ),
      ...buildBumpSyncStatements(db, ['public', 'faqs']),
    ]);
    return jsonResponse({ ok: true, item: nextItem }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM daftar_faq WHERE id = ?').bind(existing.id),
      ...buildBumpSyncStatements(db, ['public', 'faqs']),
    ]);
    return jsonResponse({ ok: true, deletedId: existing.id }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handlePaymentSchemeCrud(request, env, itemKey, url, corsHeaders, ctx) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await db.prepare('SELECT * FROM tahap_skema_pembayaran WHERE LOWER(id) = ? LIMIT 1')
        .bind(decodeURIComponent(itemKey).trim().toLowerCase())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Termin pembayaran tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'payment-scheme', item: hydratePaymentStageRow(row) }, 200, corsHeaders);
    }
    const ver = await readSingleSyncVersion(db, 'payment-scheme');
    const etag = `"payment-scheme-v${ver}"`;
    const cond = checkConditionalVersion(request, url, ver, etag);
    if (cond.matched) {
      return cond.preferJson
        ? jsonResponse({ ok: true, resource: 'payment-scheme', notModified: true, syncVersion: ver }, 200, corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver })
        : notModifiedResponse(corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver });
    }
    const cached = await readEdgeCachedJson(`/api/data/payment-scheme?v=${ver}`, corsHeaders, { ETag: etag, 'X-Sync-Version': ver });
    if (cached) return cached;

    const [meta, res] = await Promise.all([
      db.prepare('SELECT * FROM meta_skema_pembayaran WHERE id = ? LIMIT 1').bind('default').first(),
      db.prepare('SELECT * FROM tahap_skema_pembayaran ORDER BY urutan ASC, id ASC').all(),
    ]);
    const stages = (res.results || []).map(hydratePaymentStageRow);
    const response = jsonResponse(
      {
        ok: true,
        resource: 'payment-scheme',
        syncVersion: ver,
        data: {
          judul: meta?.judul || 'Skema Pembayaran',
          catatan:
            meta?.catatan ||
            'Pembayaran bertahap mengikuti progres nyata pengerjaan di workshop hingga serah terima.',
          tahapan: stages,
        },
      },
      200,
      corsHeaders,
      false,
      { ETag: etag, 'X-Sync-Version': ver }
    );
    writeEdgeCachedResponse(ctx, `/api/data/payment-scheme?v=${ver}`, response);
    return response;
  }

  const guard = await requireAdminPermission(request, env, 'keuangan', 'editor');
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (!itemKey && (method === 'PUT' || method === 'POST')) {
    const body = await readJsonBody(request);
    const list = Array.isArray(body?.tahapan) ? body.tahapan : Array.isArray(body) ? body : null;
    if (list) {
      const sum = list.reduce((acc, s) => acc + Number(s.persentase || 0), 0);
      if (Math.abs(sum - 100) > 0.01) {
        return jsonResponse({ ok: false, error: `Total persentase termin harus 100% (terukur ${sum}%).` }, 400, corsHeaders, true);
      }

      const [existingMeta, existingStagesRes] = await Promise.all([
        db.prepare('SELECT * FROM meta_skema_pembayaran WHERE id = ? LIMIT 1').bind('default').first(),
        db.prepare('SELECT * FROM tahap_skema_pembayaran ORDER BY urutan ASC, id ASC').all(),
      ]);
      const currentStages = (existingStagesRes.results || []).map(hydratePaymentStageRow);
      const nextStages = list.map((stage, idx) => {
        const id = String(stage.id || `termin-${idx + 1}`).trim();
        const tahap = String(stage.tahap || stage.nama || `Tahap ${idx + 1}`).trim();
        const nama = String(stage.nama || `Termin ${idx + 1} : ${tahap}`).trim();
        return {
          id,
          urutan: Number(stage.urutan ?? idx + 1),
          nama,
          tahap,
          persentase: Number(stage.persentase),
          ketentuan: String(stage.ketentuan || stage.keterangan || ''),
        };
      });

      const currentJudul = existingMeta?.judul || 'Skema Pembayaran';
      const currentCatatan = existingMeta?.catatan || '';
      const nextJudul = !Array.isArray(body) && body?.judul !== undefined ? String(body.judul || 'Skema Pembayaran') : currentJudul;
      const nextCatatan = !Array.isArray(body) && body?.catatan !== undefined ? String(body.catatan || '') : currentCatatan;
      const metaChanged = nextJudul !== currentJudul || nextCatatan !== currentCatatan;
      const stagesChanged = !isDeepEqual(currentStages, nextStages);

      if (!metaChanged && !stagesChanged) {
        return jsonResponse(
          {
            ok: true,
            unchanged: true,
            data: { judul: currentJudul, catatan: currentCatatan, tahapan: currentStages },
          },
          200,
          corsHeaders,
          true
        );
      }

      const nowIso = new Date().toISOString();
      const stmts = [];
      if (metaChanged) {
        stmts.push(
          db.prepare(
            `INSERT INTO meta_skema_pembayaran (id, judul, catatan, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               judul = excluded.judul,
               catatan = excluded.catatan,
               updated_at = excluded.updated_at`
          ).bind('default', nextJudul, nextCatatan, nowIso)
        );
      }
      if (stagesChanged) {
        stmts.push(db.prepare('DELETE FROM tahap_skema_pembayaran'));
        for (const st of nextStages) {
          stmts.push(
            db.prepare(
              'INSERT INTO tahap_skema_pembayaran (id, urutan, nama, tahap, persentase, ketentuan) VALUES (?, ?, ?, ?, ?, ?)'
            ).bind(st.id, st.urutan, st.nama, st.tahap, st.persentase, st.ketentuan)
          );
        }
      }
      stmts.push(...buildBumpSyncStatements(db, ['public', 'payment-scheme', 'admin']));
      await db.batch(stmts);
      return jsonResponse(
        {
          ok: true,
          data: { judul: nextJudul, catatan: nextCatatan, tahapan: nextStages },
        },
        200,
        corsHeaders,
        true
      );
    }
  }

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.tahap || body.nama || '').trim()) {
      return jsonResponse({ ok: false, error: 'Nama/tahap termin wajib diisi.' }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId('termin');
    const createdItem = {
      id,
      urutan: Number(body.urutan ?? 1),
      nama: String(body.nama || body.tahap).trim(),
      tahap: String(body.tahap || body.nama).trim(),
      persentase: Number(body.persentase ?? 0),
      ketentuan: String(body.ketentuan || body.keterangan || '').trim(),
    };
    await db.batch([
      db.prepare(
        'INSERT INTO tahap_skema_pembayaran (id, urutan, nama, tahap, persentase, ketentuan) VALUES (?, ?, ?, ?, ?, ?)'
      ).bind(
        createdItem.id,
        createdItem.urutan,
        createdItem.nama,
        createdItem.tahap,
        createdItem.persentase,
        createdItem.ketentuan
      ),
      ...buildBumpSyncStatements(db, ['public', 'payment-scheme', 'admin']),
    ]);
    return jsonResponse({ ok: true, item: createdItem }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID termin diperlukan.' }, 400, corsHeaders, true);
  const existing = await db.prepare('SELECT * FROM tahap_skema_pembayaran WHERE LOWER(id) = ? LIMIT 1')
    .bind(decodeURIComponent(itemKey).trim().toLowerCase())
    .first();
  if (!existing) return jsonResponse({ ok: false, error: 'Termin tidak ditemukan.' }, 404, corsHeaders, true);

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const currentItem = hydratePaymentStageRow(existing);
    const merged = { ...currentItem, ...body };
    const nextItem = {
      id: existing.id,
      urutan: Number(merged.urutan ?? 1),
      nama: String(merged.nama || '').trim(),
      tahap: String(merged.tahap || '').trim(),
      persentase: Number(merged.persentase ?? 0),
      ketentuan: String(merged.ketentuan || merged.keterangan || '').trim(),
    };
    if (isDeepEqual(currentItem, nextItem)) {
      return jsonResponse({ ok: true, unchanged: true, item: currentItem }, 200, corsHeaders, true);
    }
    await db.batch([
      db.prepare(
        'UPDATE tahap_skema_pembayaran SET urutan = ?, nama = ?, tahap = ?, persentase = ?, ketentuan = ? WHERE id = ?'
      ).bind(nextItem.urutan, nextItem.nama, nextItem.tahap, nextItem.persentase, nextItem.ketentuan, existing.id),
      ...buildBumpSyncStatements(db, ['public', 'payment-scheme', 'admin']),
    ]);
    return jsonResponse({ ok: true, item: nextItem }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM tahap_skema_pembayaran WHERE id = ?').bind(existing.id),
      ...buildBumpSyncStatements(db, ['public', 'payment-scheme', 'admin']),
    ]);
    return jsonResponse({ ok: true, deletedId: existing.id }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleColorsCrud(request, env, itemKey, url, corsHeaders, ctx) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await db.prepare('SELECT * FROM palet_warna WHERE LOWER(id) = ? LIMIT 1')
        .bind(decodeURIComponent(itemKey).trim().toLowerCase())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Warna tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'colors', item: hydrateColorRow(row) }, 200, corsHeaders);
    }
    const ver = await readSingleSyncVersion(db, 'colors');
    const etag = `"colors-v${ver}"`;
    const cond = checkConditionalVersion(request, url, ver, etag);
    if (cond.matched) {
      return cond.preferJson
        ? jsonResponse({ ok: true, resource: 'colors', notModified: true, syncVersion: ver }, 200, corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver })
        : notModifiedResponse(corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver });
    }
    const cached = await readEdgeCachedJson(`/api/data/colors?v=${ver}`, corsHeaders, { ETag: etag, 'X-Sync-Version': ver });
    if (cached) return cached;

    const res = await db.prepare('SELECT * FROM palet_warna ORDER BY sort_order ASC, id ASC').all();
    const response = jsonResponse(
      {
        ok: true,
        resource: 'colors',
        syncVersion: ver,
        data: {
          standarWarna: 'Palet Warna Shansus Dzar Indonesia',
          daftarWarna: (res.results || []).map(hydrateColorRow),
        },
      },
      200,
      corsHeaders,
      false,
      { ETag: etag, 'X-Sync-Version': ver }
    );
    writeEdgeCachedResponse(ctx, `/api/data/colors?v=${ver}`, response);
    return response;
  }

  const guard = await requireAdminPermission(request, env, 'produk', 'editor');
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.nama || '').trim() || !/^#[0-9A-Fa-f]{6}$/.test(String(body.hex || '').trim())) {
      return jsonResponse({ ok: false, error: 'Nama dan kode hex (#RRGGBB) wajib valid.' }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId('clr');
    const countRow = await db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM palet_warna').first();
    const createdItem = {
      id,
      nama: String(body.nama).trim(),
      hex: String(body.hex).trim(),
      catatanNuansa: String(body.catatanNuansa || ''),
    };
    await db.batch([
      db.prepare(
        'INSERT INTO palet_warna (id, nama, hex, catatan_nuansa, sort_order) VALUES (?, ?, ?, ?, ?)'
      ).bind(createdItem.id, createdItem.nama, createdItem.hex, createdItem.catatanNuansa, Number(countRow?.max_ord || 0) + 1),
      ...buildBumpSyncStatements(db, ['public', 'colors']),
    ]);
    return jsonResponse({ ok: true, item: createdItem }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID warna diperlukan.' }, 400, corsHeaders, true);
  const existing = await db.prepare('SELECT * FROM palet_warna WHERE LOWER(id) = ? LIMIT 1')
    .bind(decodeURIComponent(itemKey).trim().toLowerCase())
    .first();
  if (!existing) return jsonResponse({ ok: false, error: 'Warna tidak ditemukan.' }, 404, corsHeaders, true);

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const currentItem = hydrateColorRow(existing);
    const merged = { ...currentItem, ...body };
    const nextItem = {
      id: existing.id,
      nama: String(merged.nama).trim(),
      hex: String(merged.hex).trim(),
      catatanNuansa: String(merged.catatanNuansa || ''),
    };
    if (isDeepEqual(currentItem, nextItem)) {
      return jsonResponse({ ok: true, unchanged: true, item: currentItem }, 200, corsHeaders, true);
    }
    await db.batch([
      db.prepare('UPDATE palet_warna SET nama = ?, hex = ?, catatan_nuansa = ? WHERE id = ?')
        .bind(nextItem.nama, nextItem.hex, nextItem.catatanNuansa, existing.id),
      ...buildBumpSyncStatements(db, ['public', 'colors']),
    ]);
    return jsonResponse({ ok: true, item: nextItem }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM palet_warna WHERE id = ?').bind(existing.id),
      ...buildBumpSyncStatements(db, ['public', 'colors']),
    ]);
    return jsonResponse({ ok: true, deletedId: existing.id }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleBusinessCrud(request, env, url, corsHeaders, ctx) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    const ver = await readSingleSyncVersion(db, 'business');
    const etag = `"business-v${ver}"`;
    const cond = checkConditionalVersion(request, url, ver, etag);
    if (cond.matched) {
      return cond.preferJson
        ? jsonResponse({ ok: true, resource: 'business', notModified: true, syncVersion: ver }, 200, corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver })
        : notModifiedResponse(corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver });
    }
    const cached = await readEdgeCachedJson(`/api/data/business?v=${ver}`, corsHeaders, { ETag: etag, 'X-Sync-Version': ver });
    if (cached) return cached;

    const business = await fetchHydratedBusiness(db);
    if (!business) {
      return jsonResponse({ ok: false, error: 'Data profil bisnis belum tersedia.' }, 404, corsHeaders, true);
    }
    const response = jsonResponse(
      { ok: true, resource: 'business', syncVersion: ver, data: business },
      200,
      corsHeaders,
      false,
      { ETag: etag, 'X-Sync-Version': ver }
    );
    writeEdgeCachedResponse(ctx, `/api/data/business?v=${ver}`, response);
    return response;
  }

  const guard = await requireAdminPermission(request, env, 'profil-usaha', 'editor');
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method !== 'PUT' && method !== 'PATCH') {
    return jsonResponse({ ok: false, error: 'Metode tidak didukung untuk resource business.' }, 405, corsHeaders, true);
  }

  const body = await readJsonBody(request);
  if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);

  const currentBusiness = (await fetchHydratedBusiness(db)) || {
    profilUsaha: {},
    beranda: {},
    tentang: {},
    operasional: {},
  };
  const nextBusiness = {
    profilUsaha: currentBusiness.profilUsaha,
    beranda: currentBusiness.beranda,
    tentang: currentBusiness.tentang,
    operasional: currentBusiness.operasional,
  };

  const nowIso = new Date().toISOString();
  const stmts = [];

  if (body.profilUsaha) {
    const p = body.profilUsaha;
    const nextBanks = Array.isArray(p.daftarRekeningBank)
      ? p.daftarRekeningBank.map((bank) => ({
          id: String(bank.id || genId('bank')),
          namaBank: String(bank.namaBank || ''),
          namaLengkapBank: String(bank.namaLengkapBank || ''),
          kodeBank: String(bank.kodeBank || ''),
          nomorRekening: String(bank.nomorRekening || ''),
          atasNama: String(bank.atasNama || ''),
          cabang: String(bank.cabang || ''),
          logoUrl: String(bank.logoUrl || ''),
          aktif: bank.aktif !== false,
        }))
      : currentBusiness.profilUsaha?.daftarRekeningBank || [];

    const nextProfilMain = {
      namaMerek: String(p.namaMerek || 'Shansus Dzar Indonesia'),
      drafSlogan: String(p.drafSlogan || ''),
      alamat: p.alamat || {},
      whatsapp: p.whatsapp || {},
      mediaSosial: p.mediaSosial || {},
      rekeningBank: p.rekeningBank || {},
      drafPemilik: p.drafPemilik || {},
    };
    const currentProfilMain = {
      namaMerek: currentBusiness.profilUsaha?.namaMerek || 'Shansus Dzar Indonesia',
      drafSlogan: currentBusiness.profilUsaha?.drafSlogan || '',
      alamat: currentBusiness.profilUsaha?.alamat || {},
      whatsapp: currentBusiness.profilUsaha?.whatsapp || {},
      mediaSosial: currentBusiness.profilUsaha?.mediaSosial || {},
      rekeningBank: currentBusiness.profilUsaha?.rekeningBank || {},
      drafPemilik: currentBusiness.profilUsaha?.drafPemilik || {},
    };

    if (!isDeepEqual(currentProfilMain, nextProfilMain)) {
      stmts.push(
        db.prepare(
          `INSERT INTO profil_usaha (
            id, nama_merek, draf_slogan, alamat_json, whatsapp_json,
            media_sosial_json, rekening_utama_json, draf_pemilik_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            nama_merek = excluded.nama_merek,
            draf_slogan = excluded.draf_slogan,
            alamat_json = excluded.alamat_json,
            whatsapp_json = excluded.whatsapp_json,
            media_sosial_json = excluded.media_sosial_json,
            rekening_utama_json = excluded.rekening_utama_json,
            draf_pemilik_json = excluded.draf_pemilik_json,
            updated_at = excluded.updated_at`
        ).bind(
          'default',
          nextProfilMain.namaMerek,
          nextProfilMain.drafSlogan,
          JSON.stringify(nextProfilMain.alamat),
          JSON.stringify(nextProfilMain.whatsapp),
          JSON.stringify(nextProfilMain.mediaSosial),
          JSON.stringify(nextProfilMain.rekeningBank),
          JSON.stringify(nextProfilMain.drafPemilik),
          nowIso
        )
      );
    }

    if (
      Array.isArray(p.daftarRekeningBank) &&
      !isDeepEqual(currentBusiness.profilUsaha?.daftarRekeningBank || [], nextBanks)
    ) {
      stmts.push(db.prepare('DELETE FROM rekening_bank'));
      nextBanks.forEach((bank, idx) => {
        stmts.push(
          db.prepare(
            `INSERT INTO rekening_bank (
              id, business_id, nama_bank, nama_lengkap_bank, kode_bank,
              nomor_rekening, atas_nama, cabang, logo_url, aktif, sort_order
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            bank.id,
            'default',
            bank.namaBank,
            bank.namaLengkapBank,
            bank.kodeBank,
            bank.nomorRekening,
            bank.atasNama,
            bank.cabang,
            bank.logoUrl,
            bank.aktif ? 1 : 0,
            idx + 1
          )
        );
      });
    }
    nextBusiness.profilUsaha = { ...nextProfilMain, daftarRekeningBank: nextBanks };
  }

  if (body.beranda) {
    const b = body.beranda;
    const nextSteps = Array.isArray(b.tahapanProses)
      ? b.tahapanProses.map((step, idx) => ({
          id: String(step.id || genId('step')),
          nomor: String(step.nomor || String(idx + 1).padStart(2, '0')),
          judul: String(step.judul || ''),
          deskripsi: String(step.deskripsi || ''),
          detail: String(step.detail || ''),
          gambar: String(step.gambar || ''),
          teksAltGambar: String(step.teksAltGambar || ''),
        }))
      : currentBusiness.beranda?.tahapanProses || [];

    const nextBerandaMain = {
      labelHero: String(b.labelHero || ''),
      judulHero: String(b.judulHero || ''),
      judulHeroBarisDua: String(b.judulHeroBarisDua || ''),
      deskripsiHero: String(b.deskripsiHero || ''),
      deskripsiHeroBarisDua: String(b.deskripsiHeroBarisDua || ''),
      mediaHero: b.mediaHero || {},
      labelPortofolio: String(b.labelPortofolio || ''),
      judulPortofolio: String(b.judulPortofolio || ''),
      labelUnggulan: String(b.labelUnggulan || ''),
      judulUnggulan: String(b.judulUnggulan || ''),
      labelProses: String(b.labelProses || ''),
      judulProses: String(b.judulProses || ''),
      deskripsiProses: String(b.deskripsiProses || ''),
      labelTestimoni: String(b.labelTestimoni || ''),
      judulTestimoni: String(b.judulTestimoni || ''),
    };
    const currentBerandaMain = {
      labelHero: currentBusiness.beranda?.labelHero || '',
      judulHero: currentBusiness.beranda?.judulHero || '',
      judulHeroBarisDua: currentBusiness.beranda?.judulHeroBarisDua || '',
      deskripsiHero: currentBusiness.beranda?.deskripsiHero || '',
      deskripsiHeroBarisDua: currentBusiness.beranda?.deskripsiHeroBarisDua || '',
      mediaHero: currentBusiness.beranda?.mediaHero || {},
      labelPortofolio: currentBusiness.beranda?.labelPortofolio || '',
      judulPortofolio: currentBusiness.beranda?.judulPortofolio || '',
      labelUnggulan: currentBusiness.beranda?.labelUnggulan || '',
      judulUnggulan: currentBusiness.beranda?.judulUnggulan || '',
      labelProses: currentBusiness.beranda?.labelProses || '',
      judulProses: currentBusiness.beranda?.judulProses || '',
      deskripsiProses: currentBusiness.beranda?.deskripsiProses || '',
      labelTestimoni: currentBusiness.beranda?.labelTestimoni || '',
      judulTestimoni: currentBusiness.beranda?.judulTestimoni || '',
    };

    if (!isDeepEqual(currentBerandaMain, nextBerandaMain)) {
      stmts.push(
        db.prepare(
          `INSERT INTO konten_beranda (
            id, label_hero, judul_hero, judul_hero_baris_dua, deskripsi_hero,
            deskripsi_hero_baris_dua, media_hero_json, label_portofolio, judul_portofolio,
            label_unggulan, judul_unggulan, label_proses, judul_proses, deskripsi_proses,
            label_testimoni, judul_testimoni, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            label_hero = excluded.label_hero,
            judul_hero = excluded.judul_hero,
            judul_hero_baris_dua = excluded.judul_hero_baris_dua,
            deskripsi_hero = excluded.deskripsi_hero,
            deskripsi_hero_baris_dua = excluded.deskripsi_hero_baris_dua,
            media_hero_json = excluded.media_hero_json,
            label_portofolio = excluded.label_portofolio,
            judul_portofolio = excluded.judul_portofolio,
            label_unggulan = excluded.label_unggulan,
            judul_unggulan = excluded.judul_unggulan,
            label_proses = excluded.label_proses,
            judul_proses = excluded.judul_proses,
            deskripsi_proses = excluded.deskripsi_proses,
            label_testimoni = excluded.label_testimoni,
            judul_testimoni = excluded.judul_testimoni,
            updated_at = excluded.updated_at`
        ).bind(
          'default',
          nextBerandaMain.labelHero,
          nextBerandaMain.judulHero,
          nextBerandaMain.judulHeroBarisDua,
          nextBerandaMain.deskripsiHero,
          nextBerandaMain.deskripsiHeroBarisDua,
          JSON.stringify(nextBerandaMain.mediaHero),
          nextBerandaMain.labelPortofolio,
          nextBerandaMain.judulPortofolio,
          nextBerandaMain.labelUnggulan,
          nextBerandaMain.judulUnggulan,
          nextBerandaMain.labelProses,
          nextBerandaMain.judulProses,
          nextBerandaMain.deskripsiProses,
          nextBerandaMain.labelTestimoni,
          nextBerandaMain.judulTestimoni,
          nowIso
        )
      );
    }

    if (
      Array.isArray(b.tahapanProses) &&
      !isDeepEqual(currentBusiness.beranda?.tahapanProses || [], nextSteps)
    ) {
      stmts.push(db.prepare('DELETE FROM tahapan_proses'));
      nextSteps.forEach((step, idx) => {
        stmts.push(
          db.prepare(
            'INSERT INTO tahapan_proses (id, nomor, judul, deskripsi, detail, gambar, teks_alt_gambar, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
          ).bind(step.id, step.nomor, step.judul, step.deskripsi, step.detail, step.gambar, step.teksAltGambar, idx + 1)
        );
      });
    }
    nextBusiness.beranda = { ...nextBerandaMain, tahapanProses: nextSteps };
  }

  if (body.tentang) {
    const t = body.tentang;
    const nextTeam = Array.isArray(t.anggotaTim)
      ? t.anggotaTim.map((m) => ({
          id: String(m.id || genId('tim')),
          nama: String(m.nama || ''),
          inisial: String(m.inisial || ''),
          jabatan: String(m.jabatan || ''),
          fotoProfil: String(m.fotoProfil || ''),
          teksAltFoto: String(m.teksAltFoto || ''),
        }))
      : currentBusiness.tentang?.anggotaTim || [];
    const nextHighlights = Array.isArray(t.sorotanWorkshop)
      ? t.sorotanWorkshop.map((hl) => ({
          id: String(hl.id || genId('hl')),
          nilai: String(hl.nilai || ''),
          label: String(hl.label || ''),
          detail: String(hl.detail || ''),
        }))
      : currentBusiness.tentang?.sorotanWorkshop || [];

    const nextTentangMain = {
      pengantar: String(t.pengantar || ''),
      gambarWorkshop: String(t.gambarWorkshop || ''),
      teksAltWorkshop: String(t.teksAltWorkshop || ''),
      daftarParagraf: Array.isArray(t.daftarParagraf) ? t.daftarParagraf : [],
      pernyataanVisi: String(t.pernyataanVisi || ''),
      daftarMisi: Array.isArray(t.daftarMisi) ? t.daftarMisi : [],
    };
    const currentTentangMain = {
      pengantar: currentBusiness.tentang?.pengantar || '',
      gambarWorkshop: currentBusiness.tentang?.gambarWorkshop || '',
      teksAltWorkshop: currentBusiness.tentang?.teksAltWorkshop || '',
      daftarParagraf: currentBusiness.tentang?.daftarParagraf || [],
      pernyataanVisi: currentBusiness.tentang?.pernyataanVisi || '',
      daftarMisi: currentBusiness.tentang?.daftarMisi || [],
    };

    if (!isDeepEqual(currentTentangMain, nextTentangMain)) {
      stmts.push(
        db.prepare(
          `INSERT INTO konten_tentang (
            id, pengantar, gambar_workshop, teks_alt_workshop,
            daftar_paragraf_json, pernyataan_visi, daftar_misi_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            pengantar = excluded.pengantar,
            gambar_workshop = excluded.gambar_workshop,
            teks_alt_workshop = excluded.teks_alt_workshop,
            daftar_paragraf_json = excluded.daftar_paragraf_json,
            pernyataan_visi = excluded.pernyataan_visi,
            daftar_misi_json = excluded.daftar_misi_json,
            updated_at = excluded.updated_at`
        ).bind(
          'default',
          nextTentangMain.pengantar,
          nextTentangMain.gambarWorkshop,
          nextTentangMain.teksAltWorkshop,
          JSON.stringify(nextTentangMain.daftarParagraf),
          nextTentangMain.pernyataanVisi,
          JSON.stringify(nextTentangMain.daftarMisi),
          nowIso
        )
      );
    }
    if (
      Array.isArray(t.anggotaTim) &&
      !isDeepEqual(currentBusiness.tentang?.anggotaTim || [], nextTeam)
    ) {
      stmts.push(db.prepare('DELETE FROM anggota_tim'));
      nextTeam.forEach((m, idx) => {
        stmts.push(
          db.prepare(
            'INSERT INTO anggota_tim (id, nama, inisial, jabatan, foto_profil, teks_alt_foto, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
          ).bind(m.id, m.nama, m.inisial, m.jabatan, m.fotoProfil, m.teksAltFoto, idx + 1)
        );
      });
    }
    if (
      Array.isArray(t.sorotanWorkshop) &&
      !isDeepEqual(currentBusiness.tentang?.sorotanWorkshop || [], nextHighlights)
    ) {
      stmts.push(db.prepare('DELETE FROM sorotan_workshop'));
      nextHighlights.forEach((hl, idx) => {
        stmts.push(
          db.prepare(
            'INSERT INTO sorotan_workshop (id, nilai, label, detail, sort_order) VALUES (?, ?, ?, ?, ?)'
          ).bind(hl.id, hl.nilai, hl.label, hl.detail, idx + 1)
        );
      });
    }
    nextBusiness.tentang = { ...nextTentangMain, anggotaTim: nextTeam, sorotanWorkshop: nextHighlights };
  }

  if (body.operasional) {
    const op = body.operasional;
    const nextOp = {
      jamOperasional: String(op.jamOperasional || ''),
      catatanJadwalSurvei: String(op.catatanJadwalSurvei || ''),
      estimasiWaktuProduksi: String(op.estimasiWaktuProduksi || ''),
      ringkasanGaransi: String(op.ringkasanGaransi || ''),
      areaJangkauanSurvei: Array.isArray(op.areaJangkauanSurvei) ? op.areaJangkauanSurvei : [],
    };
    if (!isDeepEqual(currentBusiness.operasional || {}, nextOp)) {
      stmts.push(
        db.prepare(
          `INSERT INTO info_operasional (
            id, jam_operasional, catatan_jadwal_survei, estimasi_waktu_produksi,
            ringkasan_garansi, area_jangkauan_survei_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            jam_operasional = excluded.jam_operasional,
            catatan_jadwal_survei = excluded.catatan_jadwal_survei,
            estimasi_waktu_produksi = excluded.estimasi_waktu_produksi,
            ringkasan_garansi = excluded.ringkasan_garansi,
            area_jangkauan_survei_json = excluded.area_jangkauan_survei_json,
            updated_at = excluded.updated_at`
        ).bind(
          'default',
          nextOp.jamOperasional,
          nextOp.catatanJadwalSurvei,
          nextOp.estimasiWaktuProduksi,
          nextOp.ringkasanGaransi,
          JSON.stringify(nextOp.areaJangkauanSurvei),
          nowIso
        )
      );
    }
    nextBusiness.operasional = nextOp;
  }

  if (stmts.length === 0) {
    return jsonResponse({ ok: true, unchanged: true, data: currentBusiness }, 200, corsHeaders, true);
  }
  await db.batch([...stmts, ...buildBumpSyncStatements(db, ['public', 'business'])]);
  return jsonResponse({ ok: true, data: nextBusiness }, 200, corsHeaders, true);
}

async function handleStorageTransparencyCrud(request, env, itemKey, url, corsHeaders, ctx) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await db.prepare(
        'SELECT * FROM transparansi_penyimpanan WHERE LOWER(nama_kunci) = ? LIMIT 1'
      )
        .bind(decodeURIComponent(itemKey).trim().toLowerCase())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Entri transparansi tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'storage-transparency', item: hydrateStorageRow(row) }, 200, corsHeaders);
    }
    const ver = await readSingleSyncVersion(db, 'storage-transparency');
    const etag = `"storage-transparency-v${ver}"`;
    const cond = checkConditionalVersion(request, url, ver, etag);
    if (cond.matched) {
      return cond.preferJson
        ? jsonResponse({ ok: true, resource: 'storage-transparency', notModified: true, syncVersion: ver }, 200, corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver })
        : notModifiedResponse(corsHeaders, false, { ETag: etag, 'X-Sync-Version': ver });
    }
    const cached = await readEdgeCachedJson(`/api/data/storage-transparency?v=${ver}`, corsHeaders, { ETag: etag, 'X-Sync-Version': ver });
    if (cached) return cached;

    const res = await db.prepare('SELECT * FROM transparansi_penyimpanan ORDER BY sort_order ASC').all();
    const response = jsonResponse(
      { ok: true, resource: 'storage-transparency', syncVersion: ver, data: (res.results || []).map(hydrateStorageRow) },
      200,
      corsHeaders,
      false,
      { ETag: etag, 'X-Sync-Version': ver }
    );
    writeEdgeCachedResponse(ctx, `/api/data/storage-transparency?v=${ver}`, response);
    return response;
  }

  const guard = await requireAdminPermission(request, env, 'profil-usaha', 'editor');
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.namaKunci || '').trim()) {
      return jsonResponse({ ok: false, error: 'namaKunci wajib diisi.' }, 400, corsHeaders, true);
    }
    const countRow = await db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM transparansi_penyimpanan').first();
    const createdItem = {
      namaKunci: String(body.namaKunci).trim(),
      tujuan: String(body.tujuan || ''),
      kategori: String(body.kategori || 'Sistem'),
      masaSimpan: String(body.masaSimpan || 'Selama aplikasi digunakan'),
    };
    await db.batch([
      db.prepare(
        `INSERT INTO transparansi_penyimpanan (nama_kunci, tujuan, kategori, masa_simpan, sort_order)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(nama_kunci) DO UPDATE SET
           tujuan = excluded.tujuan,
           kategori = excluded.kategori,
           masa_simpan = excluded.masa_simpan`
      ).bind(
        createdItem.namaKunci,
        createdItem.tujuan,
        createdItem.kategori,
        createdItem.masaSimpan,
        Number(countRow?.max_ord || 0) + 1
      ),
      ...buildBumpSyncStatements(db, ['public', 'storage-transparency']),
    ]);
    return jsonResponse({ ok: true, item: createdItem }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'namaKunci diperlukan.' }, 400, corsHeaders, true);
  const decodedKey = decodeURIComponent(itemKey).trim();
  if (method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM transparansi_penyimpanan WHERE nama_kunci = ?').bind(decodedKey),
      ...buildBumpSyncStatements(db, ['public', 'storage-transparency']),
    ]);
    return jsonResponse({ ok: true, deletedId: decodedKey }, 200, corsHeaders, true);
  }

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const existing = await db.prepare('SELECT * FROM transparansi_penyimpanan WHERE nama_kunci = ? LIMIT 1')
      .bind(decodedKey)
      .first();
    if (!existing) return jsonResponse({ ok: false, error: 'Entri tidak ditemukan.' }, 404, corsHeaders, true);
    const currentItem = hydrateStorageRow(existing);
    const merged = { ...currentItem, ...body };
    const nextItem = {
      namaKunci: decodedKey,
      tujuan: String(merged.tujuan || ''),
      kategori: String(merged.kategori || ''),
      masaSimpan: String(merged.masaSimpan || ''),
    };
    if (isDeepEqual(currentItem, nextItem)) {
      return jsonResponse({ ok: true, unchanged: true, item: currentItem }, 200, corsHeaders, true);
    }
    await db.batch([
      db.prepare(
        'UPDATE transparansi_penyimpanan SET tujuan = ?, kategori = ?, masa_simpan = ? WHERE nama_kunci = ?'
      ).bind(nextItem.tujuan, nextItem.kategori, nextItem.masaSimpan, decodedKey),
      ...buildBumpSyncStatements(db, ['public', 'storage-transparency']),
    ]);
    return jsonResponse({ ok: true, item: nextItem }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleProjectsCrud(request, env, itemKey, url, corsHeaders) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  const minLevel = method === 'GET' || method === 'HEAD' ? 'view' : 'editor';
  const guard = await requireAdminPermission(request, env, 'proyek', minLevel);
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  const hydrateProjectsList = async (projectRows) => {
    if (projectRows.length === 0) return [];
    const projectIds = Array.from(new Set(projectRows.map((r) => String(r.id || '').trim()).filter(Boolean)));
    const byProject = new Map();
    if (projectIds.length > 0) {
      for (const batchIds of chunkArray(projectIds, 90)) {
        const placeholders = batchIds.map(() => '?').join(', ');
        const prodRes = await db
          .prepare(
            `SELECT * FROM produk_proyek WHERE project_id IN (${placeholders}) ORDER BY sort_order ASC, id ASC`
          )
          .bind(...batchIds)
          .all();
        for (const pRow of prodRes.results || []) {
          const list = byProject.get(pRow.project_id) || [];
          list.push(hydrateProjectProductRow(pRow));
          byProject.set(pRow.project_id, list);
        }
      }
    }
    return projectRows.map((row) => ({
      id: row.id,
      namaProyek: row.nama_proyek,
      jenisKlien: row.jenis_klien || 'pribadi',
      namaKlien: row.nama_klien,
      penanggungJawabKlien: row.penanggung_jawab_klien || '',
      jabatanKlien: row.jabatan_klien || '',
      teleponKlien: row.telepon_klien,
      alamat: row.alamat_json ? parseJsonSafe(row.alamat_json, null) : undefined,
      nilaiKontrak: Number(row.nilai_kontrak),
      tanggalMulai: row.tanggal_mulai,
      tanggalTargetSelesai: row.tanggal_target_selesai,
      status: row.status,
      dibuatPada: row.dibuat_pada,
      tanggalDokumen: row.tanggal_dokumen_json ? parseJsonSafe(row.tanggal_dokumen_json, null) : undefined,
      detailTeknis: row.detail_teknis_json ? parseJsonSafe(row.detail_teknis_json, null) : undefined,
      skemaPembayaran: row.skema_pembayaran_json ? parseJsonSafe(row.skema_pembayaran_json, null) : undefined,
      daftarProduk: byProject.get(row.id) || [],
      createdByUserId: row.created_by_user_id ?? null,
    }));
  };

  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await db.prepare('SELECT * FROM proyek WHERE id = ? LIMIT 1')
        .bind(decodeURIComponent(itemKey).trim())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Proyek tidak ditemukan.' }, 404, corsHeaders, true);
      const [hydrated] = await hydrateProjectsList([row]);
      return jsonResponse({ ok: true, resource: 'projects', item: hydrated }, 200, corsHeaders, true);
    }
    const status = (url.searchParams.get('status') || '').trim();
    const filterUser = resolveAccountFilterUserId(url, guard.user);
    const clauses = [];
    const bindings = [];
    if (status) {
      clauses.push('status = ?');
      bindings.push(status);
    }
    if (filterUser) {
      clauses.push('created_by_user_id = ?');
      bindings.push(filterUser);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const pagination = parsePagination(url);
    const limitSql = pagination.enabled ? ` LIMIT ${pagination.limit} OFFSET ${pagination.offset}` : '';
    const res = await db.prepare(`SELECT * FROM proyek ${whereSql} ORDER BY dibuat_pada DESC${limitSql}`)
      .bind(...bindings)
      .all();
    const items = await hydrateProjectsList(res.results || []);
    return jsonResponse(
      {
        ok: true,
        resource: 'projects',
        ...(pagination.enabled ? { pagination: { limit: pagination.limit, offset: pagination.offset } } : {}),
        data: items,
      },
      200,
      corsHeaders,
      true
    );
  }

  const loadValidCatalogProductIds = async (daftarProduk) => {
    const candidateIds = Array.from(
      new Set(
        (Array.isArray(daftarProduk) ? daftarProduk : [])
          .map((item) => (item?.id ? String(item.id).trim() : ''))
          .filter(Boolean)
      )
    );
    const validSet = new Set();
    if (candidateIds.length === 0) return validSet;
    for (const batchIds of chunkArray(candidateIds, 90)) {
      const placeholders = batchIds.map(() => '?').join(', ');
      const prodRes = await db.prepare(`SELECT id FROM produk WHERE id IN (${placeholders})`).bind(...batchIds).all();
      for (const row of prodRes.results || []) {
        const pid = String(row.id || '').trim();
        if (pid) validSet.add(pid);
      }
    }
    return validSet;
  };

  const normalizeProjectProductsList = (daftarProduk, validCatalogIds) =>
    (Array.isArray(daftarProduk) ? daftarProduk : []).map((item) => {
      const rawCatalogId = item?.id ? String(item.id).trim() : '';
      const catalogProductId = rawCatalogId && validCatalogIds.has(rawCatalogId) ? rawCatalogId : '';
      return {
        id: catalogProductId,
        namaProduk: String(item?.namaProduk || ''),
        dimensi: String(item?.dimensi || ''),
        customisasi: String(item?.customisasi || ''),
        material: String(item?.material || ''),
        finishing: String(item?.finishing || ''),
        kodeWarna: String(item?.kodeWarna || ''),
        tambahan: Array.isArray(item?.tambahan) ? item.tambahan : [],
        spesifikasiMaterial: String(item?.spesifikasiMaterial || ''),
        spesifikasiManual: Boolean(item?.spesifikasiManual),
        ...(item?.satuan ? { satuan: String(item.satuan) } : {}),
        jumlah: Math.max(1, Number(item?.jumlah || 1)),
        hargaSatuan: Math.max(0, Number(item?.hargaSatuan || 0)),
        hargaManual: Boolean(item?.hargaManual),
      };
    });

  const syncProjectProductsStmts = (projectId, normalizedProducts) => {
    const stmts = [db.prepare('DELETE FROM produk_proyek WHERE project_id = ?').bind(projectId)];
    normalizedProducts.forEach((item, idx) => {
      const catalogProductId = item.id || null;
      stmts.push(
        db.prepare(
          `INSERT INTO produk_proyek (
            id, project_id, product_id, sort_order, nama_produk, dimensi, customisasi,
            material, finishing, kode_warna, tambahan_json, spesifikasi_material,
            spesifikasi_manual, satuan, jumlah, harga_satuan, harga_manual
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          `${projectId}__${idx + 1}__${catalogProductId || genId('item')}`,
          projectId,
          catalogProductId,
          idx + 1,
          item.namaProduk,
          item.dimensi,
          item.customisasi,
          item.material,
          item.finishing,
          item.kodeWarna,
          JSON.stringify(item.tambahan || []),
          item.spesifikasiMaterial,
          item.spesifikasiManual ? 1 : 0,
          String(item.satuan || ''),
          item.jumlah,
          item.hargaSatuan,
          item.hargaManual ? 1 : 0
        )
      );
    });
    return stmts;
  };

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.namaProyek || '').trim()) {
      return jsonResponse({ ok: false, error: 'Nama proyek wajib diisi.' }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId('prj');
    const nowIso = new Date().toISOString();
    const validCatalogIds = await loadValidCatalogProductIds(body.daftarProduk);
    const normalizedProducts = normalizeProjectProductsList(body.daftarProduk, validCatalogIds);
    const createdItem = {
      id,
      namaProyek: String(body.namaProyek).trim(),
      jenisKlien: ['pribadi', 'perusahaan', 'instansi'].includes(body.jenisKlien) ? body.jenisKlien : 'pribadi',
      namaKlien: String(body.namaKlien || '').trim(),
      penanggungJawabKlien: String(body.penanggungJawabKlien || ''),
      jabatanKlien: String(body.jabatanKlien || ''),
      teleponKlien: String(body.teleponKlien || '').trim(),
      alamat: body.alamat ? parseJsonSafe(JSON.stringify(body.alamat), null) : undefined,
      nilaiKontrak: Math.max(0, Number(body.nilaiKontrak || 0)),
      tanggalMulai: String(body.tanggalMulai || nowIso.slice(0, 10)),
      tanggalTargetSelesai: String(body.tanggalTargetSelesai || nowIso.slice(0, 10)),
      status: ['Perencanaan', 'Produksi', 'Instalasi', 'Selesai'].includes(body.status)
        ? body.status
        : 'Perencanaan',
      dibuatPada: String(body.dibuatPada || nowIso),
      tanggalDokumen: body.tanggalDokumen ? parseJsonSafe(JSON.stringify(body.tanggalDokumen), null) : undefined,
      detailTeknis: body.detailTeknis ? parseJsonSafe(JSON.stringify(body.detailTeknis), null) : undefined,
      skemaPembayaran: body.skemaPembayaran ? parseJsonSafe(JSON.stringify(body.skemaPembayaran), null) : undefined,
      daftarProduk: normalizedProducts,
      createdByUserId: guard.user.id,
    };
    const stmts = [
      db.prepare(
        `INSERT INTO proyek (
          id, nama_proyek, jenis_klien, nama_klien, penanggung_jawab_klien, jabatan_klien,
          telepon_klien, alamat_json, nilai_kontrak, tanggal_mulai, tanggal_target_selesai,
          status, dibuat_pada, tanggal_dokumen_json, detail_teknis_json, skema_pembayaran_json,
          created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        createdItem.id,
        createdItem.namaProyek,
        createdItem.jenisKlien,
        createdItem.namaKlien,
        createdItem.penanggungJawabKlien,
        createdItem.jabatanKlien,
        createdItem.teleponKlien,
        createdItem.alamat ? JSON.stringify(createdItem.alamat) : null,
        createdItem.nilaiKontrak,
        createdItem.tanggalMulai,
        createdItem.tanggalTargetSelesai,
        createdItem.status,
        createdItem.dibuatPada,
        createdItem.tanggalDokumen ? JSON.stringify(createdItem.tanggalDokumen) : null,
        createdItem.detailTeknis ? JSON.stringify(createdItem.detailTeknis) : null,
        createdItem.skemaPembayaran ? JSON.stringify(createdItem.skemaPembayaran) : null,
        createdItem.createdByUserId
      ),
      ...syncProjectProductsStmts(id, normalizedProducts),
      ...buildBumpSyncStatements(db, ['admin', 'projects']),
    ];
    await db.batch(stmts);
    return jsonResponse({ ok: true, item: createdItem }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID proyek diperlukan.' }, 400, corsHeaders, true);
  const projectId = decodeURIComponent(itemKey).trim();
  const existing = await db.prepare('SELECT * FROM proyek WHERE id = ? LIMIT 1').bind(projectId).first();
  if (!existing) return jsonResponse({ ok: false, error: 'Proyek tidak ditemukan.' }, 404, corsHeaders, true);
  if (!canModifyOwnedRecord(guard.user, existing)) {
    return jsonResponse(
      { ok: false, error: 'Anda tidak memiliki izin mengubah atau menghapus data milik akun lain.' },
      403,
      corsHeaders,
      true
    );
  }

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const [current] = await hydrateProjectsList([existing]);
    const merged = { ...current, ...body };
    const hasDaftarProdukUpdate = Array.isArray(body.daftarProduk);
    const nextDaftarProduk = hasDaftarProdukUpdate
      ? normalizeProjectProductsList(body.daftarProduk, await loadValidCatalogProductIds(body.daftarProduk))
      : current.daftarProduk;

    const nextItem = {
      id: projectId,
      namaProyek: String(merged.namaProyek || '').trim(),
      jenisKlien: ['pribadi', 'perusahaan', 'instansi'].includes(merged.jenisKlien) ? merged.jenisKlien : 'pribadi',
      namaKlien: String(merged.namaKlien || '').trim(),
      penanggungJawabKlien: String(merged.penanggungJawabKlien || ''),
      jabatanKlien: String(merged.jabatanKlien || ''),
      teleponKlien: String(merged.teleponKlien || ''),
      alamat: merged.alamat ? parseJsonSafe(JSON.stringify(merged.alamat), null) : undefined,
      nilaiKontrak: Math.max(0, Number(merged.nilaiKontrak || 0)),
      tanggalMulai: String(merged.tanggalMulai || ''),
      tanggalTargetSelesai: String(merged.tanggalTargetSelesai || ''),
      status: ['Perencanaan', 'Produksi', 'Instalasi', 'Selesai'].includes(merged.status)
        ? merged.status
        : 'Perencanaan',
      dibuatPada: current.dibuatPada,
      tanggalDokumen: merged.tanggalDokumen ? parseJsonSafe(JSON.stringify(merged.tanggalDokumen), null) : undefined,
      detailTeknis: merged.detailTeknis ? parseJsonSafe(JSON.stringify(merged.detailTeknis), null) : undefined,
      skemaPembayaran: merged.skemaPembayaran ? parseJsonSafe(JSON.stringify(merged.skemaPembayaran), null) : undefined,
      daftarProduk: nextDaftarProduk,
      createdByUserId: current.createdByUserId ?? null,
    };

    if (isDeepEqual(current, nextItem)) {
      return jsonResponse({ ok: true, unchanged: true, item: current }, 200, corsHeaders, true);
    }

    const { daftarProduk: _currProd, ...currScalars } = current;
    const { daftarProduk: _nextProd, ...nextScalars } = nextItem;
    const stmts = [];
    if (!isDeepEqual(currScalars, nextScalars)) {
      stmts.push(
        db.prepare(
          `UPDATE proyek SET
            nama_proyek = ?, jenis_klien = ?, nama_klien = ?, penanggung_jawab_klien = ?,
            jabatan_klien = ?, telepon_klien = ?, alamat_json = ?, nilai_kontrak = ?,
            tanggal_mulai = ?, tanggal_target_selesai = ?, status = ?,
            tanggal_dokumen_json = ?, detail_teknis_json = ?, skema_pembayaran_json = ?
          WHERE id = ?`
        ).bind(
          nextItem.namaProyek,
          nextItem.jenisKlien,
          nextItem.namaKlien,
          nextItem.penanggungJawabKlien,
          nextItem.jabatanKlien,
          nextItem.teleponKlien,
          nextItem.alamat ? JSON.stringify(nextItem.alamat) : null,
          nextItem.nilaiKontrak,
          nextItem.tanggalMulai,
          nextItem.tanggalTargetSelesai,
          nextItem.status,
          nextItem.tanggalDokumen ? JSON.stringify(nextItem.tanggalDokumen) : null,
          nextItem.detailTeknis ? JSON.stringify(nextItem.detailTeknis) : null,
          nextItem.skemaPembayaran ? JSON.stringify(nextItem.skemaPembayaran) : null,
          projectId
        )
      );
    }
    if (hasDaftarProdukUpdate && !isDeepEqual(current.daftarProduk, nextDaftarProduk)) {
      stmts.push(...syncProjectProductsStmts(projectId, nextDaftarProduk));
    }
    await db.batch([...stmts, ...buildBumpSyncStatements(db, ['admin', 'projects'])]);
    return jsonResponse({ ok: true, item: nextItem }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM produk_proyek WHERE project_id = ?').bind(projectId),
      db.prepare('DELETE FROM kontrak_tukang WHERE project_id = ?').bind(projectId),
      db.prepare(
        'DELETE FROM pembayaran_invoice WHERE invoice_id IN (SELECT id FROM invoice_proyek WHERE project_id = ?)'
      ).bind(projectId),
      db.prepare('DELETE FROM invoice_proyek WHERE project_id = ?').bind(projectId),
      db.prepare('DELETE FROM surat_penawaran WHERE project_id = ?').bind(projectId),
      db.prepare('DELETE FROM surat_perintah_kerja WHERE project_id = ?').bind(projectId),
      db.prepare('DELETE FROM surat_jalan WHERE project_id = ?').bind(projectId),
      db.prepare('DELETE FROM surat_perjanjian_kerja WHERE project_id = ?').bind(projectId),
      db.prepare('DELETE FROM berita_acara_serah_terima WHERE project_id = ?').bind(projectId),
      db.prepare('UPDATE transaksi_keuangan SET project_id = NULL WHERE project_id = ?').bind(projectId),
      db.prepare('DELETE FROM proyek WHERE id = ?').bind(projectId),
      ...buildBumpSyncStatements(db, [
        'admin',
        'projects',
        'transactions',
        'invoices',
        'artisan-contracts',
        'quotations',
        'work-orders',
        'delivery-orders',
        'agreements',
        'handover-certificates',
      ]),
    ]);
    return jsonResponse({ ok: true, deletedId: projectId }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleTransactionsCrud(request, env, itemKey, url, corsHeaders) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  const minLevel = method === 'GET' || method === 'HEAD' ? 'view' : 'editor';
  const guard = await requireAdminPermission(request, env, 'keuangan', minLevel);
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await db.prepare('SELECT * FROM transaksi_keuangan WHERE id = ? LIMIT 1')
        .bind(decodeURIComponent(itemKey).trim())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Transaksi tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'transactions', item: hydrateTransactionRow(row) }, 200, corsHeaders, true);
    }
    const projectId = (url.searchParams.get('projectId') || '').trim();
    const filterUser = resolveAccountFilterUserId(url, guard.user);
    const clauses = [];
    const bindings = [];
    if (projectId) {
      clauses.push('project_id = ?');
      bindings.push(projectId);
    }
    if (filterUser) {
      clauses.push('created_by_user_id = ?');
      bindings.push(filterUser);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const pagination = parsePagination(url);
    const limitSql = pagination.enabled ? ` LIMIT ${pagination.limit} OFFSET ${pagination.offset}` : '';
    const res = await db.prepare(`SELECT * FROM transaksi_keuangan ${whereSql} ORDER BY tanggal DESC, id DESC${limitSql}`)
      .bind(...bindings)
      .all();
    return jsonResponse(
      {
        ok: true,
        resource: 'transactions',
        ...(pagination.enabled ? { pagination: { limit: pagination.limit, offset: pagination.offset } } : {}),
        data: (res.results || []).map(hydrateTransactionRow),
      },
      200,
      corsHeaders,
      true
    );
  }

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.judul || '').trim()) {
      return jsonResponse({ ok: false, error: 'Judul transaksi wajib diisi.' }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId('tx');
    const nowIso = new Date().toISOString();
    const createdItem = {
      id,
      projectId: body.projectId || undefined,
      tanggal: String(body.tanggal || nowIso.slice(0, 10)),
      jenis: body.jenis === 'pengeluaran' ? 'pengeluaran' : 'pemasukan',
      kategori: String(body.kategori || 'Operasional').trim(),
      judul: String(body.judul).trim(),
      referensiProyek: String(body.referensiProyek || ''),
      pihakTerkait: String(body.pihakTerkait || ''),
      metodePembayaran: String(body.metodePembayaran || 'Transfer Bank'),
      nominal: Math.max(0, Number(body.nominal || 0)),
      status: body.status === 'Tertunda' ? 'Tertunda' : 'Selesai',
      catatan: String(body.catatan || ''),
      dibuatPada: String(body.dibuatPada || nowIso),
      createdByUserId: guard.user.id,
    };
    await db.batch([
      db.prepare(
        `INSERT INTO transaksi_keuangan (
          id, project_id, tanggal, jenis, kategori, judul, referensi_proyek,
          pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada, created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        createdItem.id,
        createdItem.projectId || null,
        createdItem.tanggal,
        createdItem.jenis,
        createdItem.kategori,
        createdItem.judul,
        createdItem.referensiProyek,
        createdItem.pihakTerkait,
        createdItem.metodePembayaran,
        createdItem.nominal,
        createdItem.status,
        createdItem.catatan,
        createdItem.dibuatPada,
        createdItem.createdByUserId
      ),
      ...buildBumpSyncStatements(db, ['admin', 'transactions']),
    ]);
    return jsonResponse({ ok: true, item: createdItem }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID transaksi diperlukan.' }, 400, corsHeaders, true);
  const txId = decodeURIComponent(itemKey).trim();
  const existing = await db.prepare('SELECT * FROM transaksi_keuangan WHERE id = ? LIMIT 1').bind(txId).first();
  if (!existing) return jsonResponse({ ok: false, error: 'Transaksi tidak ditemukan.' }, 404, corsHeaders, true);
  if (!canModifyOwnedRecord(guard.user, existing)) {
    return jsonResponse(
      { ok: false, error: 'Anda tidak memiliki izin mengubah atau menghapus data milik akun lain.' },
      403,
      corsHeaders,
      true
    );
  }

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const currentItem = hydrateTransactionRow(existing);
    const merged = { ...currentItem, ...body };
    const nextItem = {
      id: txId,
      projectId: merged.projectId || undefined,
      tanggal: String(merged.tanggal || ''),
      jenis: merged.jenis === 'pengeluaran' ? 'pengeluaran' : 'pemasukan',
      kategori: String(merged.kategori || ''),
      judul: String(merged.judul || ''),
      referensiProyek: String(merged.referensiProyek || ''),
      pihakTerkait: String(merged.pihakTerkait || ''),
      metodePembayaran: String(merged.metodePembayaran || ''),
      nominal: Math.max(0, Number(merged.nominal || 0)),
      status: merged.status === 'Tertunda' ? 'Tertunda' : 'Selesai',
      catatan: String(merged.catatan || ''),
      dibuatPada: currentItem.dibuatPada,
      createdByUserId: currentItem.createdByUserId ?? null,
    };
    if (isDeepEqual(currentItem, nextItem)) {
      return jsonResponse({ ok: true, unchanged: true, item: currentItem }, 200, corsHeaders, true);
    }
    await db.batch([
      db.prepare(
        `UPDATE transaksi_keuangan SET
          project_id = ?, tanggal = ?, jenis = ?, kategori = ?, judul = ?,
          referensi_proyek = ?, pihak_terkait = ?, metode_pembayaran = ?,
          nominal = ?, status = ?, catatan = ?
        WHERE id = ?`
      ).bind(
        nextItem.projectId || null,
        nextItem.tanggal,
        nextItem.jenis,
        nextItem.kategori,
        nextItem.judul,
        nextItem.referensiProyek,
        nextItem.pihakTerkait,
        nextItem.metodePembayaran,
        nextItem.nominal,
        nextItem.status,
        nextItem.catatan,
        txId
      ),
      ...buildBumpSyncStatements(db, ['admin', 'transactions']),
    ]);
    return jsonResponse({ ok: true, item: nextItem }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM transaksi_keuangan WHERE id = ?').bind(txId),
      ...buildBumpSyncStatements(db, ['admin', 'transactions']),
    ]);
    return jsonResponse({ ok: true, deletedId: txId }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleArtisanContractsCrud(request, env, itemKey, url, corsHeaders) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  const minLevel = method === 'GET' || method === 'HEAD' ? 'view' : 'editor';
  const guard = await requireAdminPermission(request, env, 'proyek', minLevel);
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await db.prepare('SELECT * FROM kontrak_tukang WHERE id = ? LIMIT 1')
        .bind(decodeURIComponent(itemKey).trim())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Kontrak tukang tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'artisan-contracts', item: hydrateContractRow(row) }, 200, corsHeaders, true);
    }
    const projectId = (url.searchParams.get('projectId') || '').trim();
    const filterUser = resolveAccountFilterUserId(url, guard.user);
    const clauses = [];
    const bindings = [];
    if (projectId) {
      clauses.push('project_id = ?');
      bindings.push(projectId);
    }
    if (filterUser) {
      clauses.push('created_by_user_id = ?');
      bindings.push(filterUser);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const pagination = parsePagination(url);
    const limitSql = pagination.enabled ? ` LIMIT ${pagination.limit} OFFSET ${pagination.offset}` : '';
    const res = await db.prepare(`SELECT * FROM kontrak_tukang ${whereSql} ORDER BY id DESC${limitSql}`)
      .bind(...bindings)
      .all();
    return jsonResponse(
      {
        ok: true,
        resource: 'artisan-contracts',
        ...(pagination.enabled ? { pagination: { limit: pagination.limit, offset: pagination.offset } } : {}),
        data: (res.results || []).map(hydrateContractRow),
      },
      200,
      corsHeaders,
      true
    );
  }

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.nomorKontrak || '').trim()) {
      return jsonResponse({ ok: false, error: 'Nomor kontrak tukang wajib diisi.' }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId('pks');
    const nilaiProyek = Math.max(0, Number(body.nilaiProyek || 0));
    const persen = Math.max(0, Math.min(100, Number(body.persentaseKontrak || 0)));
    const nilaiTukang =
      body.nilaiKontrakTukang !== undefined
        ? Math.max(0, Number(body.nilaiKontrakTukang))
        : Math.round((nilaiProyek * persen) / 100);

    const createdItem = {
      id,
      projectId: body.projectId || undefined,
      nomorKontrak: String(body.nomorKontrak).trim(),
      tanggalKontrak: String(body.tanggalKontrak || ''),
      kotaPenandatanganan: String(body.kotaPenandatanganan || 'Purwakarta'),
      status: ['Draf', 'Ditandatangani', 'Aktif', 'Selesai'].includes(body.status) ? body.status : 'Draf',
      namaProyek: String(body.namaProyek || ''),
      namaKlien: String(body.namaKlien || ''),
      lokasiProyek: String(body.lokasiProyek || ''),
      nilaiProyek,
      persentaseKontrak: persen,
      nilaiKontrakTukang: nilaiTukang,
      perusahaan: String(body.perusahaan || ''),
      namaPemilik: String(body.namaPemilik || ''),
      jabatanPemilik: String(body.jabatanPemilik || ''),
      teleponPemilik: String(body.teleponPemilik || ''),
      alamatWorkshop: String(body.alamatWorkshop || ''),
      namaPerwakilanTukang: String(body.namaPerwakilanTukang || ''),
      jabatanPerwakilanTukang: String(body.jabatanPerwakilanTukang || ''),
      teleponPerwakilanTukang: String(body.teleponPerwakilanTukang || ''),
      nomorIdentitasTukang: String(body.nomorIdentitasTukang || ''),
      alamatPerwakilanTukang: String(body.alamatPerwakilanTukang || ''),
      tanggalMulai: String(body.tanggalMulai || ''),
      tanggalTargetSelesai: String(body.tanggalTargetSelesai || ''),
      syaratKetentuan: String(body.syaratKetentuan || ''),
      catatanTambahan: String(body.catatanTambahan || ''),
      createdByUserId: guard.user.id,
    };

    await db.batch([
      db.prepare(
        `INSERT INTO kontrak_tukang (
          id, project_id, nomor_kontrak, tanggal_kontrak, kota_penandatanganan, status,
          nama_proyek, nama_klien, lokasi_proyek, nilai_proyek, persentase_kontrak,
          nilai_kontrak_tukang, perusahaan, nama_pemilik, jabatan_pemilik, telepon_pemilik,
          alamat_workshop, nama_perwakilan_tukang, jabatan_perwakilan_tukang,
          telepon_perwakilan_tukang, nomor_identitas_tukang, alamat_perwakilan_tukang,
          tanggal_mulai, tanggal_target_selesai, syarat_ketentuan, catatan_tambahan, created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        createdItem.id,
        createdItem.projectId || null,
        createdItem.nomorKontrak,
        createdItem.tanggalKontrak,
        createdItem.kotaPenandatanganan,
        createdItem.status,
        createdItem.namaProyek,
        createdItem.namaKlien,
        createdItem.lokasiProyek,
        createdItem.nilaiProyek,
        createdItem.persentaseKontrak,
        createdItem.nilaiKontrakTukang,
        createdItem.perusahaan,
        createdItem.namaPemilik,
        createdItem.jabatanPemilik,
        createdItem.teleponPemilik,
        createdItem.alamatWorkshop,
        createdItem.namaPerwakilanTukang,
        createdItem.jabatanPerwakilanTukang,
        createdItem.teleponPerwakilanTukang,
        createdItem.nomorIdentitasTukang,
        createdItem.alamatPerwakilanTukang,
        createdItem.tanggalMulai,
        createdItem.tanggalTargetSelesai,
        createdItem.syaratKetentuan,
        createdItem.catatanTambahan,
        createdItem.createdByUserId
      ),
      ...buildBumpSyncStatements(db, ['admin', 'artisan-contracts']),
    ]);
    return jsonResponse({ ok: true, item: createdItem }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID kontrak tukang diperlukan.' }, 400, corsHeaders, true);
  const kcId = decodeURIComponent(itemKey).trim();
  const existing = await db.prepare('SELECT * FROM kontrak_tukang WHERE id = ? LIMIT 1').bind(kcId).first();
  if (!existing) return jsonResponse({ ok: false, error: 'Kontrak tukang tidak ditemukan.' }, 404, corsHeaders, true);
  if (!canModifyOwnedRecord(guard.user, existing)) {
    return jsonResponse(
      { ok: false, error: 'Anda tidak memiliki izin mengubah atau menghapus data milik akun lain.' },
      403,
      corsHeaders,
      true
    );
  }

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const currentItem = hydrateContractRow(existing);
    const merged = { ...currentItem, ...body };
    const nilaiProyek = Math.max(0, Number(merged.nilaiProyek || 0));
    const persen = Math.max(0, Math.min(100, Number(merged.persentaseKontrak || 0)));
    const nilaiTukang =
      body.nilaiKontrakTukang !== undefined
        ? Math.max(0, Number(body.nilaiKontrakTukang))
        : Math.round((nilaiProyek * persen) / 100);

    const nextItem = {
      id: kcId,
      projectId: merged.projectId || undefined,
      nomorKontrak: String(merged.nomorKontrak).trim(),
      tanggalKontrak: String(merged.tanggalKontrak || ''),
      kotaPenandatanganan: String(merged.kotaPenandatanganan || 'Purwakarta'),
      status: ['Draf', 'Ditandatangani', 'Aktif', 'Selesai'].includes(merged.status) ? merged.status : 'Draf',
      namaProyek: String(merged.namaProyek || ''),
      namaKlien: String(merged.namaKlien || ''),
      lokasiProyek: String(merged.lokasiProyek || ''),
      nilaiProyek,
      persentaseKontrak: persen,
      nilaiKontrakTukang: nilaiTukang,
      perusahaan: String(merged.perusahaan || ''),
      namaPemilik: String(merged.namaPemilik || ''),
      jabatanPemilik: String(merged.jabatanPemilik || ''),
      teleponPemilik: String(merged.teleponPemilik || ''),
      alamatWorkshop: String(merged.alamatWorkshop || ''),
      namaPerwakilanTukang: String(merged.namaPerwakilanTukang || ''),
      jabatanPerwakilanTukang: String(merged.jabatanPerwakilanTukang || ''),
      teleponPerwakilanTukang: String(merged.teleponPerwakilanTukang || ''),
      nomorIdentitasTukang: String(merged.nomorIdentitasTukang || ''),
      alamatPerwakilanTukang: String(merged.alamatPerwakilanTukang || ''),
      tanggalMulai: String(merged.tanggalMulai || ''),
      tanggalTargetSelesai: String(merged.tanggalTargetSelesai || ''),
      syaratKetentuan: String(merged.syaratKetentuan || ''),
      catatanTambahan: String(merged.catatanTambahan || ''),
      createdByUserId: currentItem.createdByUserId ?? null,
    };
    if (isDeepEqual(currentItem, nextItem)) {
      return jsonResponse({ ok: true, unchanged: true, item: currentItem }, 200, corsHeaders, true);
    }

    await db.batch([
      db.prepare(
        `UPDATE kontrak_tukang SET
          project_id = ?, nomor_kontrak = ?, tanggal_kontrak = ?, kota_penandatanganan = ?, status = ?,
          nama_proyek = ?, nama_klien = ?, lokasi_proyek = ?, nilai_proyek = ?, persentase_kontrak = ?,
          nilai_kontrak_tukang = ?, perusahaan = ?, nama_pemilik = ?, jabatan_pemilik = ?, telepon_pemilik = ?,
          alamat_workshop = ?, nama_perwakilan_tukang = ?, jabatan_perwakilan_tukang = ?,
          telepon_perwakilan_tukang = ?, nomor_identitas_tukang = ?, alamat_perwakilan_tukang = ?,
          tanggal_mulai = ?, tanggal_target_selesai = ?, syarat_ketentuan = ?, catatan_tambahan = ?
        WHERE id = ?`
      ).bind(
        nextItem.projectId || null,
        nextItem.nomorKontrak,
        nextItem.tanggalKontrak,
        nextItem.kotaPenandatanganan,
        nextItem.status,
        nextItem.namaProyek,
        nextItem.namaKlien,
        nextItem.lokasiProyek,
        nextItem.nilaiProyek,
        nextItem.persentaseKontrak,
        nextItem.nilaiKontrakTukang,
        nextItem.perusahaan,
        nextItem.namaPemilik,
        nextItem.jabatanPemilik,
        nextItem.teleponPemilik,
        nextItem.alamatWorkshop,
        nextItem.namaPerwakilanTukang,
        nextItem.jabatanPerwakilanTukang,
        nextItem.teleponPerwakilanTukang,
        nextItem.nomorIdentitasTukang,
        nextItem.alamatPerwakilanTukang,
        nextItem.tanggalMulai,
        nextItem.tanggalTargetSelesai,
        nextItem.syaratKetentuan,
        nextItem.catatanTambahan,
        kcId
      ),
      ...buildBumpSyncStatements(db, ['admin', 'artisan-contracts']),
    ]);
    return jsonResponse({ ok: true, item: nextItem }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM kontrak_tukang WHERE id = ?').bind(kcId),
      ...buildBumpSyncStatements(db, ['admin', 'artisan-contracts']),
    ]);
    return jsonResponse({ ok: true, deletedId: kcId }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleInvoicesCrud(request, env, itemKey, url, corsHeaders) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  const minLevel = method === 'GET' || method === 'HEAD' ? 'view' : 'editor';
  const auth = await authenticateRequest(request, env);
  if (!auth.authenticated) return jsonResponse({ ok: false, error: auth.error }, auth.status, corsHeaders, true);
  if (!hasRbacPermission(auth.user, 'keuangan', minLevel) && !hasRbacPermission(auth.user, 'proyek', minLevel)) {
    return jsonResponse({ ok: false, error: 'Tidak memiliki izin akses invoice.' }, 403, corsHeaders, true);
  }

  const hydrateInvoices = async (rows) => {
    if (rows.length === 0) return [];
    const invoiceIds = Array.from(new Set(rows.map((r) => String(r.id || '').trim()).filter(Boolean)));
    const byInv = new Map();
    if (invoiceIds.length > 0) {
      for (const batchIds of chunkArray(invoiceIds, 90)) {
        const placeholders = batchIds.map(() => '?').join(', ');
        const payRes = await db
          .prepare(
            `SELECT * FROM pembayaran_invoice WHERE invoice_id IN (${placeholders}) ORDER BY tanggal ASC, id ASC`
          )
          .bind(...batchIds)
          .all();
        for (const p of payRes.results || []) {
          const list = byInv.get(p.invoice_id) || [];
          list.push({
            id: p.id,
            tanggal: p.tanggal,
            label: p.label,
            nominal: Number(p.nominal),
            metodePembayaran: p.metode_pembayaran,
            catatan: p.catatan || '',
          });
          byInv.set(p.invoice_id, list);
        }
      }
    }
    return rows.map((row) => ({
      id: row.id,
      projectId: row.project_id ?? undefined,
      nomorInvoice: row.nomor_invoice,
      namaProyek: row.nama_proyek,
      namaKlien: row.nama_klien,
      lokasi: row.lokasi,
      nilaiTotalKontrak: Number(row.nilai_total_kontrak),
      tanggalJatuhTempo: row.tanggal_jatuh_tempo,
      status: row.status,
      catatan: row.catatan || '',
      rincianItem: row.rincian_item_json ? parseJsonSafe(row.rincian_item_json, []) : undefined,
      persenPajak: row.persen_pajak ?? undefined,
      nominalDiskon: row.nominal_diskon ?? undefined,
      catatanRekening: row.catatan_rekening ?? undefined,
      skemaPembayaran: row.skema_pembayaran_json ? parseJsonSafe(row.skema_pembayaran_json, null) : undefined,
      tanggalTermin: row.tanggal_termin_json ? parseJsonSafe(row.tanggal_termin_json, null) : undefined,
      nomorSpkReferensi: row.nomor_spk_referensi ?? undefined,
      nomorBastReferensi: row.nomor_bast_referensi ?? undefined,
      riwayatPembayaran: byInv.get(row.id) || [],
      createdByUserId: row.created_by_user_id ?? null,
    }));
  };

  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await db.prepare('SELECT * FROM invoice_proyek WHERE id = ? LIMIT 1')
        .bind(decodeURIComponent(itemKey).trim())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Invoice tidak ditemukan.' }, 404, corsHeaders, true);
      const [hydrated] = await hydrateInvoices([row]);
      return jsonResponse({ ok: true, resource: 'invoices', item: hydrated }, 200, corsHeaders, true);
    }
    const projectId = (url.searchParams.get('projectId') || '').trim();
    const filterUser = resolveAccountFilterUserId(url, auth.user);
    const clauses = [];
    const bindings = [];
    if (projectId) {
      clauses.push('project_id = ?');
      bindings.push(projectId);
    }
    if (filterUser) {
      clauses.push('created_by_user_id = ?');
      bindings.push(filterUser);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const pagination = parsePagination(url);
    const limitSql = pagination.enabled ? ` LIMIT ${pagination.limit} OFFSET ${pagination.offset}` : '';
    const res = await db.prepare(`SELECT * FROM invoice_proyek ${whereSql} ORDER BY id DESC${limitSql}`)
      .bind(...bindings)
      .all();
    return jsonResponse(
      {
        ok: true,
        resource: 'invoices',
        ...(pagination.enabled ? { pagination: { limit: pagination.limit, offset: pagination.offset } } : {}),
        data: await hydrateInvoices(res.results || []),
      },
      200,
      corsHeaders,
      true
    );
  }

  const normalizePaymentsList = (list) => {
    const todayStr = new Date().toISOString().slice(0, 10);
    return (Array.isArray(list) ? list : []).map((p) => ({
      id: String(p?.id || genId('pay')),
      tanggal: String(p?.tanggal || todayStr),
      label: String(p?.label || 'Pembayaran'),
      nominal: Math.max(0, Number(p?.nominal || 0)),
      metodePembayaran: String(p?.metodePembayaran || 'Transfer Bank'),
      catatan: String(p?.catatan || ''),
    }));
  };

  const syncPayments = (invoiceId, normalizedList) => {
    const stmts = [db.prepare('DELETE FROM pembayaran_invoice WHERE invoice_id = ?').bind(invoiceId)];
    normalizedList.forEach((p) => {
      stmts.push(
        db.prepare(
          'INSERT INTO pembayaran_invoice (id, invoice_id, tanggal, label, nominal, metode_pembayaran, catatan) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).bind(p.id, invoiceId, p.tanggal, p.label, p.nominal, p.metodePembayaran, p.catatan)
      );
    });
    return stmts;
  };

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.nomorInvoice || '').trim()) {
      return jsonResponse({ ok: false, error: 'Nomor invoice wajib diisi.' }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId('inv');
    const normalizedPayments = normalizePaymentsList(body.riwayatPembayaran);
    const createdItem = {
      id,
      projectId: body.projectId || undefined,
      nomorInvoice: String(body.nomorInvoice).trim(),
      namaProyek: String(body.namaProyek || ''),
      namaKlien: String(body.namaKlien || ''),
      lokasi: String(body.lokasi || ''),
      nilaiTotalKontrak: Math.max(0, Number(body.nilaiTotalKontrak || 0)),
      tanggalJatuhTempo: String(body.tanggalJatuhTempo || ''),
      status: ['Menunggu DP', 'Berjalan', 'Lunas'].includes(body.status) ? body.status : 'Menunggu DP',
      catatan: String(body.catatan || ''),
      rincianItem: body.rincianItem ? parseJsonSafe(JSON.stringify(body.rincianItem), []) : undefined,
      persenPajak: body.persenPajak !== undefined && body.persenPajak !== null ? Number(body.persenPajak) : undefined,
      nominalDiskon:
        body.nominalDiskon !== undefined && body.nominalDiskon !== null ? Number(body.nominalDiskon) : undefined,
      catatanRekening: body.catatanRekening ?? undefined,
      skemaPembayaran: body.skemaPembayaran ? parseJsonSafe(JSON.stringify(body.skemaPembayaran), null) : undefined,
      tanggalTermin: body.tanggalTermin ? parseJsonSafe(JSON.stringify(body.tanggalTermin), null) : undefined,
      nomorSpkReferensi: body.nomorSpkReferensi ?? undefined,
      nomorBastReferensi: body.nomorBastReferensi ?? undefined,
      riwayatPembayaran: normalizedPayments,
      createdByUserId: auth.user.id,
    };

    await db.batch([
      db.prepare(
        `INSERT INTO invoice_proyek (
          id, project_id, nomor_invoice, nama_proyek, nama_klien, lokasi,
          nilai_total_kontrak, tanggal_jatuh_tempo, status, catatan,
          rincian_item_json, persen_pajak, nominal_diskon, catatan_rekening,
          skema_pembayaran_json, tanggal_termin_json, nomor_spk_referensi,
          nomor_bast_referensi, created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        createdItem.id,
        createdItem.projectId || null,
        createdItem.nomorInvoice,
        createdItem.namaProyek,
        createdItem.namaKlien,
        createdItem.lokasi,
        createdItem.nilaiTotalKontrak,
        createdItem.tanggalJatuhTempo,
        createdItem.status,
        createdItem.catatan,
        createdItem.rincianItem ? JSON.stringify(createdItem.rincianItem) : null,
        createdItem.persenPajak !== undefined ? createdItem.persenPajak : null,
        createdItem.nominalDiskon !== undefined ? createdItem.nominalDiskon : null,
        createdItem.catatanRekening ?? null,
        createdItem.skemaPembayaran ? JSON.stringify(createdItem.skemaPembayaran) : null,
        createdItem.tanggalTermin ? JSON.stringify(createdItem.tanggalTermin) : null,
        createdItem.nomorSpkReferensi ?? null,
        createdItem.nomorBastReferensi ?? null,
        createdItem.createdByUserId
      ),
      ...syncPayments(id, normalizedPayments),
      ...buildBumpSyncStatements(db, ['admin', 'invoices']),
    ]);
    return jsonResponse({ ok: true, item: createdItem }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID invoice diperlukan.' }, 400, corsHeaders, true);
  const invId = decodeURIComponent(itemKey).trim();
  const existing = await db.prepare('SELECT * FROM invoice_proyek WHERE id = ? LIMIT 1').bind(invId).first();
  if (!existing) return jsonResponse({ ok: false, error: 'Invoice tidak ditemukan.' }, 404, corsHeaders, true);
  if (!canModifyOwnedRecord(auth.user, existing)) {
    return jsonResponse(
      { ok: false, error: 'Anda tidak memiliki izin mengubah atau menghapus data milik akun lain.' },
      403,
      corsHeaders,
      true
    );
  }

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const [current] = await hydrateInvoices([existing]);
    const merged = { ...current, ...body };
    const hasPaymentsUpdate = Array.isArray(body.riwayatPembayaran);
    const nextPayments = hasPaymentsUpdate
      ? normalizePaymentsList(body.riwayatPembayaran)
      : current.riwayatPembayaran;
    const nextItem = {
      id: invId,
      projectId: merged.projectId || undefined,
      nomorInvoice: String(merged.nomorInvoice).trim(),
      namaProyek: String(merged.namaProyek || ''),
      namaKlien: String(merged.namaKlien || ''),
      lokasi: String(merged.lokasi || ''),
      nilaiTotalKontrak: Math.max(0, Number(merged.nilaiTotalKontrak || 0)),
      tanggalJatuhTempo: String(merged.tanggalJatuhTempo || ''),
      status: ['Menunggu DP', 'Berjalan', 'Lunas'].includes(merged.status) ? merged.status : 'Menunggu DP',
      catatan: String(merged.catatan || ''),
      rincianItem: merged.rincianItem ? parseJsonSafe(JSON.stringify(merged.rincianItem), []) : undefined,
      persenPajak: merged.persenPajak !== undefined && merged.persenPajak !== null ? Number(merged.persenPajak) : undefined,
      nominalDiskon:
        merged.nominalDiskon !== undefined && merged.nominalDiskon !== null ? Number(merged.nominalDiskon) : undefined,
      catatanRekening: merged.catatanRekening ?? undefined,
      skemaPembayaran: merged.skemaPembayaran ? parseJsonSafe(JSON.stringify(merged.skemaPembayaran), null) : undefined,
      tanggalTermin: merged.tanggalTermin ? parseJsonSafe(JSON.stringify(merged.tanggalTermin), null) : undefined,
      nomorSpkReferensi: merged.nomorSpkReferensi ?? undefined,
      nomorBastReferensi: merged.nomorBastReferensi ?? undefined,
      riwayatPembayaran: nextPayments,
      createdByUserId: current.createdByUserId ?? null,
    };

    if (isDeepEqual(current, nextItem)) {
      return jsonResponse({ ok: true, unchanged: true, item: current }, 200, corsHeaders, true);
    }

    const { riwayatPembayaran: _currPay, ...currScalars } = current;
    const { riwayatPembayaran: _nextPay, ...nextScalars } = nextItem;
    const stmts = [];
    if (!isDeepEqual(currScalars, nextScalars)) {
      stmts.push(
        db.prepare(
          `UPDATE invoice_proyek SET
            project_id = ?, nomor_invoice = ?, nama_proyek = ?, nama_klien = ?, lokasi = ?,
            nilai_total_kontrak = ?, tanggal_jatuh_tempo = ?, status = ?, catatan = ?,
            rincian_item_json = ?, persen_pajak = ?, nominal_diskon = ?, catatan_rekening = ?,
            skema_pembayaran_json = ?, tanggal_termin_json = ?, nomor_spk_referensi = ?, nomor_bast_referensi = ?
          WHERE id = ?`
        ).bind(
          nextItem.projectId || null,
          nextItem.nomorInvoice,
          nextItem.namaProyek,
          nextItem.namaKlien,
          nextItem.lokasi,
          nextItem.nilaiTotalKontrak,
          nextItem.tanggalJatuhTempo,
          nextItem.status,
          nextItem.catatan,
          nextItem.rincianItem ? JSON.stringify(nextItem.rincianItem) : null,
          nextItem.persenPajak !== undefined ? nextItem.persenPajak : null,
          nextItem.nominalDiskon !== undefined ? nextItem.nominalDiskon : null,
          nextItem.catatanRekening ?? null,
          nextItem.skemaPembayaran ? JSON.stringify(nextItem.skemaPembayaran) : null,
          nextItem.tanggalTermin ? JSON.stringify(nextItem.tanggalTermin) : null,
          nextItem.nomorSpkReferensi ?? null,
          nextItem.nomorBastReferensi ?? null,
          invId
        )
      );
    }
    if (hasPaymentsUpdate && !isDeepEqual(current.riwayatPembayaran, nextPayments)) {
      stmts.push(...syncPayments(invId, nextPayments));
    }
    await db.batch([...stmts, ...buildBumpSyncStatements(db, ['admin', 'invoices'])]);
    return jsonResponse({ ok: true, item: nextItem }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM pembayaran_invoice WHERE invoice_id = ?').bind(invId),
      db.prepare('DELETE FROM invoice_proyek WHERE id = ?').bind(invId),
      ...buildBumpSyncStatements(db, ['admin', 'invoices']),
    ]);
    return jsonResponse({ ok: true, deletedId: invId }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

const DOC_TABLE_CONFIG = {
  quotations: { table: 'surat_penawaran', numCol: 'nomor_penawaran', bodyNumField: 'nomorPenawaran', prefix: 'sph' },
  'work-orders': { table: 'surat_perintah_kerja', numCol: 'nomor_spk', bodyNumField: 'nomorSpk', prefix: 'spk' },
  'delivery-orders': { table: 'surat_jalan', numCol: 'nomor_surat_jalan', bodyNumField: 'nomorSuratJalan', prefix: 'sj' },
  agreements: { table: 'surat_perjanjian_kerja', numCol: 'nomor_kontrak', bodyNumField: 'nomorKontrak', prefix: 'agr' },
  'handover-certificates': { table: 'berita_acara_serah_terima', numCol: 'nomor_bast', bodyNumField: 'nomorBast', prefix: 'bast' },
};

async function handleDocumentTableCrud(request, env, resource, itemKey, url, corsHeaders) {
  const db = getDb(env);
  const cfg = DOC_TABLE_CONFIG[resource];
  const method = request.method.toUpperCase();
  const minLevel = method === 'GET' || method === 'HEAD' ? 'view' : 'editor';
  const guard = await requireAdminPermission(request, env, 'proyek', minLevel);
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  const hydrateDoc = (row) => ({
    ...parseJsonSafe(row.payload_json, {}),
    id: row.id,
    projectId: row.project_id ?? undefined,
    [cfg.bodyNumField]: row[cfg.numCol],
    createdByUserId: row.created_by_user_id ?? null,
  });

  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await db.prepare(`SELECT * FROM ${cfg.table} WHERE id = ? LIMIT 1`)
        .bind(decodeURIComponent(itemKey).trim())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Dokumen tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource, item: hydrateDoc(row) }, 200, corsHeaders, true);
    }
    const projectId = (url.searchParams.get('projectId') || '').trim();
    const filterUser = resolveAccountFilterUserId(url, guard.user);
    const clauses = [];
    const bindings = [];
    if (projectId) {
      clauses.push('project_id = ?');
      bindings.push(projectId);
    }
    if (filterUser) {
      clauses.push('created_by_user_id = ?');
      bindings.push(filterUser);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const pagination = parsePagination(url);
    const limitSql = pagination.enabled ? ` LIMIT ${pagination.limit} OFFSET ${pagination.offset}` : '';
    const res = await db.prepare(`SELECT * FROM ${cfg.table} ${whereSql} ORDER BY id DESC${limitSql}`)
      .bind(...bindings)
      .all();
    return jsonResponse(
      {
        ok: true,
        resource,
        ...(pagination.enabled ? { pagination: { limit: pagination.limit, offset: pagination.offset } } : {}),
        data: (res.results || []).map(hydrateDoc),
      },
      200,
      corsHeaders,
      true
    );
  }

  if (method === 'POST') {
    const body = await readJsonBody(request);
    const docNum = body ? String(body[cfg.bodyNumField] || '').trim() : '';
    if (!body || !docNum) {
      return jsonResponse({ ok: false, error: `${cfg.bodyNumField} wajib diisi.` }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId(cfg.prefix);
    const createdItem = {
      ...body,
      id,
      projectId: body.projectId || undefined,
      [cfg.bodyNumField]: docNum,
      createdByUserId: guard.user.id,
    };
    await db.batch([
      db.prepare(
        `INSERT INTO ${cfg.table} (id, project_id, ${cfg.numCol}, payload_json, created_by_user_id) VALUES (?, ?, ?, ?, ?)`
      ).bind(id, body.projectId || null, docNum, JSON.stringify({ ...body, id }), guard.user.id),
      ...buildBumpSyncStatements(db, ['admin', resource]),
    ]);
    return jsonResponse({ ok: true, item: createdItem }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID dokumen diperlukan.' }, 400, corsHeaders, true);
  const docId = decodeURIComponent(itemKey).trim();
  const existing = await db.prepare(`SELECT * FROM ${cfg.table} WHERE id = ? LIMIT 1`).bind(docId).first();
  if (!existing) return jsonResponse({ ok: false, error: 'Dokumen tidak ditemukan.' }, 404, corsHeaders, true);
  if (!canModifyOwnedRecord(guard.user, existing)) {
    return jsonResponse(
      { ok: false, error: 'Anda tidak memiliki izin mengubah atau menghapus data milik akun lain.' },
      403,
      corsHeaders,
      true
    );
  }

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const currentItem = hydrateDoc(existing);
    const merged = { ...currentItem, ...body, id: docId };
    const docNum = String(merged[cfg.bodyNumField] || existing[cfg.numCol]).trim();
    const nextItem = {
      ...merged,
      id: docId,
      projectId: merged.projectId || undefined,
      [cfg.bodyNumField]: docNum,
      createdByUserId: currentItem.createdByUserId ?? null,
    };
    if (isDeepEqual(currentItem, nextItem)) {
      return jsonResponse({ ok: true, unchanged: true, item: currentItem }, 200, corsHeaders, true);
    }
    await db.batch([
      db.prepare(
        `UPDATE ${cfg.table} SET project_id = ?, ${cfg.numCol} = ?, payload_json = ? WHERE id = ?`
      ).bind(nextItem.projectId || null, docNum, JSON.stringify(nextItem), docId),
      ...buildBumpSyncStatements(db, ['admin', resource]),
    ]);
    return jsonResponse({ ok: true, item: nextItem }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await db.batch([
      db.prepare(`DELETE FROM ${cfg.table} WHERE id = ?`).bind(docId),
      ...buildBumpSyncStatements(db, ['admin', resource]),
    ]);
    return jsonResponse({ ok: true, deletedId: docId }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

const ANALYTICS_ROUTE_KEYS = ['beranda', 'katalog', 'custom', 'portofolio', 'informasi', 'pesanan'];
const ANALYTICS_ROUTE_SET = new Set(ANALYTICS_ROUTE_KEYS);
const ANALYTICS_EVENT_TYPES = new Set([
  'page_view',
  'heartbeat',
  'catalog_action',
  'custom_config',
  'order_inquiry',
]);
const ANALYTICS_BOT_UA_RE =
  /\b(bot|crawl|spider|slurp|bingpreview|lighthouse|pagespeed|gtmetrix|pingdom|uptimerobot|curl|wget|python-requests|go-http-client|axios)\b|facebookexternalhit|whatsapp|telegrambot|twitterbot|discordbot/i;
const ANALYTICS_ADMIN_PATH_RE = /^\/(?:admin|login|auth)(?:\/|$)/i;
const ANALYTICS_ACTIVE_WINDOW_SECONDS = 300;
const ANALYTICS_ACTIVE_WINDOW_MS = ANALYTICS_ACTIVE_WINDOW_SECONDS * 1000;
const ANALYTICS_SESSION_RETENTION_MS = 48 * 60 * 60 * 1000;
const ANALYTICS_MAX_TRACK_BODY_BYTES = 4096;
const ANALYTICS_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const ANALYTICS_RATE_LIMIT_MAX_REQUESTS = 60;
const analyticsRateBuckets = new Map();

function createEmptyAnalyticsRoutesMap() {
  return {
    beranda: 0,
    katalog: 0,
    custom: 0,
    portofolio: 0,
    informasi: 0,
    pesanan: 0,
  };
}

function getWibDateParts(date = new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const lookup = {};
    for (const part of parts) {
      lookup[part.type] = part.value;
    }
    if (lookup.year && lookup.month && lookup.day) {
      const hour = lookup.hour === '24' ? '00' : lookup.hour || '00';
      const minute = lookup.minute || '00';
      return {
        date: `${lookup.year}-${lookup.month}-${lookup.day}`,
        month: `${lookup.year}-${lookup.month}`,
        timeLabel: `${hour}:${minute} WIB`,
      };
    }
  } catch {
    // Fallback manual UTC+7 jika runtime tidak mendukung Intl timeZone
  }
  const shifted = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const iso = shifted.toISOString();
  return {
    date: iso.slice(0, 10),
    month: iso.slice(0, 7),
    timeLabel: `${iso.slice(11, 16)} WIB`,
  };
}

function extractClientIp(request) {
  const cfIp = (request.headers.get('CF-Connecting-IP') || '').trim();
  if (cfIp) return cfIp;
  const xff = (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim();
  if (xff) return xff;
  const realIp = (request.headers.get('X-Real-IP') || '').trim();
  return realIp || 'unknown';
}

async function computeSha256Hex(raw) {
  const encoded = new TextEncoder().encode(String(raw || ''));
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function checkAnalyticsRateLimit(bucketKey, nowMs = Date.now()) {
  if (analyticsRateBuckets.size > 500) {
    for (const [k, bucket] of analyticsRateBuckets.entries()) {
      if (nowMs - bucket.windowStart > ANALYTICS_RATE_LIMIT_WINDOW_MS) {
        analyticsRateBuckets.delete(k);
      }
    }
  }
  const existing = analyticsRateBuckets.get(bucketKey);
  if (!existing || nowMs - existing.windowStart >= ANALYTICS_RATE_LIMIT_WINDOW_MS) {
    analyticsRateBuckets.set(bucketKey, { windowStart: nowMs, count: 1 });
    return true;
  }
  if (existing.count >= ANALYTICS_RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }
  existing.count += 1;
  return true;
}

async function readLimitedJsonBody(request, maxBytes = ANALYTICS_MAX_TRACK_BODY_BYTES) {
  const contentLengthHeader = Number(request.headers.get('Content-Length') || 0);
  if (Number.isFinite(contentLengthHeader) && contentLengthHeader > maxBytes) {
    return { ok: false, tooLarge: true, body: null };
  }
  try {
    const text = await request.text();
    const byteLength = new TextEncoder().encode(text).byteLength;
    if (byteLength > maxBytes) {
      return { ok: false, tooLarge: true, body: null };
    }
    if (!text.trim()) {
      return { ok: false, tooLarge: false, body: null };
    }
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, tooLarge: false, body: null };
    }
    return { ok: true, tooLarge: false, body: parsed };
  } catch {
    return { ok: false, tooLarge: false, body: null };
  }
}

async function queryRealtimeAnalyticsSummary(db, nowMs = Date.now()) {
  const activeByRoute = createEmptyAnalyticsRoutesMap();
  let activeVisitorsNow = 0;
  try {
    await db
      .prepare('DELETE FROM sesi_aktif_analitik WHERE terlihat_terakhir_ms < ?')
      .bind(nowMs - ANALYTICS_SESSION_RETENTION_MS)
      .run();
    const activeRes = await db
      .prepare(
        'SELECT rute_terakhir, COUNT(*) AS total FROM sesi_aktif_analitik WHERE terlihat_terakhir_ms >= ? GROUP BY rute_terakhir'
      )
      .bind(nowMs - ANALYTICS_ACTIVE_WINDOW_MS)
      .all();
    for (const row of activeRes?.results || []) {
      const routeKey = String(row?.rute_terakhir || '').trim();
      const count = Math.max(0, Number(row?.total || 0));
      if (ANALYTICS_ROUTE_SET.has(routeKey)) {
        activeByRoute[routeKey] = count;
        activeVisitorsNow += count;
      }
    }
  } catch {
    // Abaikan jika tabel belum tersedia pada mock minimal
  }
  return {
    activeVisitorsNow,
    windowSeconds: ANALYTICS_ACTIVE_WINDOW_SECONDS,
    activeByRoute,
    updatedAt: new Date(nowMs).toISOString(),
  };
}

function hydrateDailyTrafficRow(row) {
  return {
    date: row.tanggal,
    visitors: Number(row.pengunjung || 0),
    pageViews: Number(row.tayangan_halaman || 0),
    catalogActions: Number(row.aksi_katalog || 0),
    customConfigs: Number(row.konfigurasi_custom || 0),
    orderInquiries: Number(row.minat_pesanan || 0),
    routes: parseJsonSafe(row.rute_json, createEmptyAnalyticsRoutesMap()),
  };
}

async function handleAnalyticsTrack(request, env, corsHeaders) {
  if (request.method.toUpperCase() !== 'POST') {
    return jsonResponse({ ok: false, error: 'Metode harus POST untuk pelacakan analitik.' }, 405, corsHeaders, true);
  }

  const parsedBody = await readLimitedJsonBody(request, ANALYTICS_MAX_TRACK_BODY_BYTES);
  if (parsedBody.tooLarge) {
    return jsonResponse({ ok: false, error: 'Payload analitik melebihi batas maksimal 4 KB.' }, 413, corsHeaders, true);
  }
  if (!parsedBody.ok || !parsedBody.body) {
    return jsonResponse({ ok: false, error: 'Body JSON analitik tidak valid.' }, 400, corsHeaders, true);
  }

  const body = parsedBody.body;
  const eventType = String(body.eventType || '').trim();
  const route = String(body.route || '').trim();
  if (!ANALYTICS_EVENT_TYPES.has(eventType)) {
    return jsonResponse({ ok: false, error: 'Jenis event analitik tidak valid.' }, 400, corsHeaders, true);
  }
  if (!ANALYTICS_ROUTE_SET.has(route)) {
    return jsonResponse({ ok: false, error: 'Kategori rute analitik tidak valid.' }, 400, corsHeaders, true);
  }

  const path = String(body.path || '/').trim().slice(0, 200);
  const userAgent = String(request.headers.get('User-Agent') || '').trim();
  if (ANALYTICS_BOT_UA_RE.test(userAgent) || ANALYTICS_ADMIN_PATH_RE.test(path)) {
    return jsonResponse({ ok: true, ignored: true }, 202, corsHeaders, true);
  }

  const db = getDb(env);
  const nowMs = Date.now();
  const wib = getWibDateParts(new Date(nowMs));
  const cleanVisitorId = String(body.visitorId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);
  const clientIp = extractClientIp(request);
  const identityToken = cleanVisitorId.length >= 8 ? cleanVisitorId : `${clientIp}|${userAgent.slice(0, 120)}`;
  const salt = String(env?.ANALYTICS_SALT || env?.AUTH_SECRET || 'shansusdzar-wib-analytics-v1');
  const sessionHash = await computeSha256Hex(`${wib.date}:${identityToken}:${salt}`);

  if (!checkAnalyticsRateLimit(`${clientIp}:${sessionHash.slice(0, 12)}`, nowMs)) {
    return jsonResponse(
      { ok: false, error: 'Batas frekuensi pencatatan analitik sementara tercapai.' },
      429,
      corsHeaders,
      true
    );
  }

  const insertSessionRes = await db
    .prepare(
      `INSERT OR IGNORE INTO sesi_aktif_analitik (
        session_hash, tanggal_wib, rute_terakhir, pertama_terlihat_ms, terlihat_terakhir_ms
      ) VALUES (?, ?, ?, ?, ?)`
    )
    .bind(sessionHash, wib.date, route, nowMs, nowMs)
    .run();

  const isNewUniqueVisitor = Number(insertSessionRes?.meta?.changes || 0) === 1;
  if (!isNewUniqueVisitor) {
    await db
      .prepare('UPDATE sesi_aktif_analitik SET rute_terakhir = ?, terlihat_terakhir_ms = ? WHERE session_hash = ?')
      .bind(route, nowMs, sessionHash)
      .run();
  }

  const uniqueDelta = isNewUniqueVisitor ? 1 : 0;
  const pageViewDelta = eventType === 'page_view' ? 1 : 0;
  const catalogDelta = eventType === 'catalog_action' ? 1 : 0;
  const customDelta = eventType === 'custom_config' ? 1 : 0;
  const orderDelta = eventType === 'order_inquiry' ? 1 : 0;
  const routeDelta = eventType === 'page_view' ? 1 : 0;

  if (
    eventType !== 'heartbeat' ||
    uniqueDelta > 0 ||
    pageViewDelta > 0 ||
    catalogDelta > 0 ||
    customDelta > 0 ||
    orderDelta > 0
  ) {
    const initialRoutes = createEmptyAnalyticsRoutesMap();
    initialRoutes[route] = routeDelta;
    const routeJsonPath = `$.${route}`;
    const statements = [
      db
        .prepare(
          `INSERT INTO trafik_harian_analitik (
            tanggal, pengunjung, tayangan_halaman, aksi_katalog, konfigurasi_custom, minat_pesanan, rute_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(tanggal) DO UPDATE SET
            pengunjung = trafik_harian_analitik.pengunjung + excluded.pengunjung,
            tayangan_halaman = trafik_harian_analitik.tayangan_halaman + excluded.tayangan_halaman,
            aksi_katalog = trafik_harian_analitik.aksi_katalog + excluded.aksi_katalog,
            konfigurasi_custom = trafik_harian_analitik.konfigurasi_custom + excluded.konfigurasi_custom,
            minat_pesanan = trafik_harian_analitik.minat_pesanan + excluded.minat_pesanan,
            rute_json = json_set(
              CASE WHEN json_valid(trafik_harian_analitik.rute_json) THEN trafik_harian_analitik.rute_json ELSE '{}' END,
              ?,
              COALESCE(
                CAST(
                  json_extract(
                    CASE WHEN json_valid(trafik_harian_analitik.rute_json) THEN trafik_harian_analitik.rute_json ELSE '{}' END,
                    ?
                  ) AS INTEGER
                ),
                0
              ) + ?
            )`
        )
        .bind(
          wib.date,
          uniqueDelta,
          pageViewDelta,
          catalogDelta,
          customDelta,
          orderDelta,
          JSON.stringify(initialRoutes),
          routeJsonPath,
          routeJsonPath,
          routeDelta
        ),
      db
        .prepare(
          `INSERT INTO arsip_bulanan_analitik (kode_bulan, pengunjung, tayangan_halaman, minat_pesanan)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(kode_bulan) DO UPDATE SET
            pengunjung = arsip_bulanan_analitik.pengunjung + excluded.pengunjung,
            tayangan_halaman = arsip_bulanan_analitik.tayangan_halaman + excluded.tayangan_halaman,
            minat_pesanan = arsip_bulanan_analitik.minat_pesanan + excluded.minat_pesanan`
        )
        .bind(wib.month, uniqueDelta, pageViewDelta, orderDelta),
      ...buildBumpSyncStatements(db, ['analytics', 'admin']),
    ];
    if (Math.random() < 0.05) {
      statements.push(
        db
          .prepare('DELETE FROM sesi_aktif_analitik WHERE terlihat_terakhir_ms < ?')
          .bind(nowMs - ANALYTICS_SESSION_RETENTION_MS)
      );
    }
    await db.batch(statements);
  }

  return jsonResponse(
    {
      ok: true,
      tracked: true,
      uniqueVisitor: isNewUniqueVisitor,
      date: wib.date,
    },
    202,
    corsHeaders,
    true
  );
}

async function handleAnalyticsCrud(request, env, corsHeaders) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  const guard = await requireAdminPermission(request, env, null, 'view');
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'GET' || method === 'HEAD') {
    const [dailyRes, monthlyRes, routesRes, realtime, syncVersion] = await Promise.all([
      db.prepare('SELECT * FROM trafik_harian_analitik ORDER BY tanggal DESC LIMIT 90').all(),
      db.prepare('SELECT * FROM arsip_bulanan_analitik ORDER BY kode_bulan ASC').all(),
      db.prepare('SELECT * FROM meta_rute_analitik ORDER BY route_key ASC').all(),
      queryRealtimeAnalyticsSummary(db),
      readSingleSyncVersion(db, 'analytics'),
    ]);
    const metaRute = {};
    for (const r of routesRes.results || []) {
      metaRute[r.route_key] = { label: r.label, jalur: r.jalur, variabelWarna: r.variabel_warna };
    }
    const arsipBulanan = (monthlyRes.results || []).map((m) => ({
      kodeBulan: m.kode_bulan,
      pengunjung: Number(m.pengunjung),
      tayanganHalaman: Number(m.tayangan_halaman),
      minatPesanan: Number(m.minat_pesanan),
    }));
    const dailyTrafficAsc = (dailyRes.results || []).slice().reverse().map(hydrateDailyTrafficRow);
    return jsonResponse(
      {
        ok: true,
        resource: 'analytics',
        syncVersion,
        data: {
          dailyTraffic: dailyTrafficAsc,
          arsipBulanan,
          monthlyArchive: arsipBulanan,
          metaRute,
          realtime,
        },
      },
      200,
      corsHeaders,
      true,
      { 'X-Sync-Version': syncVersion }
    );
  }

  if (method === 'DELETE') {
    if (!guard.user.isOwner) {
      return jsonResponse(
        { ok: false, error: 'Hanya Owner yang dapat mereset seluruh data analitik.' },
        403,
        corsHeaders,
        true
      );
    }
    await db.batch([
      db.prepare('DELETE FROM sesi_aktif_analitik'),
      db.prepare('DELETE FROM trafik_harian_analitik'),
      db.prepare('DELETE FROM arsip_bulanan_analitik'),
      ...buildBumpSyncStatements(db, ['admin', 'analytics']),
    ]);
    return jsonResponse({ ok: true, reset: true }, 200, corsHeaders, true);
  }

  if (method === 'POST' || method === 'PUT') {
    const body = await readJsonBody(request);
    if (!body) {
      return jsonResponse({ ok: false, error: 'Body JSON analitik tidak valid.' }, 400, corsHeaders, true);
    }

    const stmts = [];
    let touchedArchive = false;
    const upsertDailyStmt = (day) =>
      db
        .prepare(
          `INSERT INTO trafik_harian_analitik (
            tanggal, pengunjung, tayangan_halaman, aksi_katalog, konfigurasi_custom, minat_pesanan, rute_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(tanggal) DO UPDATE SET
            pengunjung = excluded.pengunjung,
            tayangan_halaman = excluded.tayangan_halaman,
            aksi_katalog = excluded.aksi_katalog,
            konfigurasi_custom = excluded.konfigurasi_custom,
            minat_pesanan = excluded.minat_pesanan,
            rute_json = excluded.rute_json`
        )
        .bind(
          String(day.date).trim(),
          Math.max(0, Number(day.visitors || 0)),
          Math.max(0, Number(day.pageViews || 0)),
          Math.max(0, Number(day.catalogActions || 0)),
          Math.max(0, Number(day.customConfigs || 0)),
          Math.max(0, Number(day.orderInquiries || 0)),
          JSON.stringify(day.routes || {})
        );

    const upsertMonthlyStmt = (month) =>
      db
        .prepare(
          `INSERT INTO arsip_bulanan_analitik (kode_bulan, pengunjung, tayangan_halaman, minat_pesanan)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(kode_bulan) DO UPDATE SET
            pengunjung = excluded.pengunjung,
            tayangan_halaman = excluded.tayangan_halaman,
            minat_pesanan = excluded.minat_pesanan`
        )
        .bind(
          String(month.kodeBulan).trim(),
          Math.max(0, Number(month.pengunjung || 0)),
          Math.max(0, Number(month.tayanganHalaman || 0)),
          Math.max(0, Number(month.minatPesanan || 0))
        );

    if (Array.isArray(body.dailyTraffic)) {
      for (const day of body.dailyTraffic) {
        if (!day || !String(day.date || '').trim()) continue;
        stmts.push(upsertDailyStmt(day));
      }
    } else if (String(body.date || '').trim()) {
      stmts.push(upsertDailyStmt(body));
    }

    const archiveList = Array.isArray(body.monthlyArchive)
      ? body.monthlyArchive
      : Array.isArray(body.arsipBulanan)
        ? body.arsipBulanan
        : null;
    if (archiveList) {
      for (const month of archiveList) {
        if (!month || !String(month.kodeBulan || '').trim()) continue;
        stmts.push(upsertMonthlyStmt(month));
        touchedArchive = true;
      }
    } else if (String(body.kodeBulan || '').trim()) {
      stmts.push(upsertMonthlyStmt(body));
      touchedArchive = true;
    }

    if (stmts.length === 0) {
      return jsonResponse({ ok: false, error: 'Data date atau kodeBulan (YYYY-MM) wajib diisi.' }, 400, corsHeaders, true);
    }
    const scopesToBump = touchedArchive
      ? ['admin', 'analytics', 'public', 'analytics-archive']
      : ['admin', 'analytics'];
    await db.batch([...stmts, ...buildBumpSyncStatements(db, scopesToBump)]);
    return jsonResponse({ ok: true }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleAdminUsersCrud(request, env, itemKey, corsHeaders) {
  const db = getDb(env);
  const method = request.method.toUpperCase();
  const minLevel = method === 'GET' || method === 'HEAD' ? 'view' : 'editor';
  const guard = await requireAdminPermission(request, env, 'pengguna', minLevel);
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await db.prepare(
        'SELECT id, nama, email, password_hash, is_owner, divisi, akses_json, login_terakhir FROM pengguna_admin WHERE id = ? LIMIT 1'
      )
        .bind(decodeURIComponent(itemKey).trim())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Akun pengelola tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'admin-users', item: hydrateAdminUserRow(row) }, 200, corsHeaders, true);
    }
    const res = await db.prepare(
      'SELECT id, nama, email, password_hash, is_owner, divisi, akses_json, login_terakhir FROM pengguna_admin ORDER BY is_owner DESC, id ASC'
    ).all();
    return jsonResponse(
      { ok: true, resource: 'admin-users', data: (res.results || []).map(hydrateAdminUserRow) },
      200,
      corsHeaders,
      true
    );
  }

  if (method === 'POST') {
    const body = await readJsonBody(request);
    const nama = String(body?.nama || '').trim();
    const email = String(body?.email || '').trim().toLowerCase();
    const rawPass = String(body?.password || body?.kataSandi || '').trim();
    if (!nama || !email) {
      return jsonResponse({ ok: false, error: 'Nama dan email wajib diisi.' }, 400, corsHeaders, true);
    }
    if (rawPass.length < 6) {
      return jsonResponse({ ok: false, error: 'Kata sandi minimal 6 karakter.' }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId('usr');
    let akses = sanitizeAccessRules(body.akses, false);
    if (!guard.user.isOwner) {
      akses = akses.map((r) => (r.halaman === 'pengguna' && r.krendensial === 'editor' ? { ...r, krendensial: 'view' } : r));
    }
    const divisi = String(body.divisi || 'Tim Studio').trim();
    const hash = await hashPassword(rawPass);
    const createdItem = {
      id,
      nama,
      email,
      isOwner: false,
      divisi,
      akses,
      loginTerakhir: null,
      hasPasswordConfigured: true,
    };
    await db.batch([
      db.prepare(
        'INSERT INTO pengguna_admin (id, nama, email, password_hash, is_owner, divisi, akses_json, login_terakhir) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind(id, nama, email, hash, 0, divisi, JSON.stringify(akses), null),
      ...buildBumpSyncStatements(db, ['admin', 'admin-users']),
    ]);
    return jsonResponse({ ok: true, item: createdItem }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID akun diperlukan.' }, 400, corsHeaders, true);
  const userId = decodeURIComponent(itemKey).trim();
  const existing = await db.prepare('SELECT * FROM pengguna_admin WHERE id = ? LIMIT 1').bind(userId).first();
  if (!existing) return jsonResponse({ ok: false, error: 'Akun pengelola tidak ditemukan.' }, 404, corsHeaders, true);

  const existingHydrated = hydrateAdminUserRow(existing);
  const existingIsPenggunaEditor =
    existingHydrated.akses.find((r) => r.halaman === 'pengguna')?.krendensial === 'editor';
  if (!guard.user.isOwner && (existingHydrated.isOwner || existingIsPenggunaEditor)) {
    return jsonResponse(
      { ok: false, error: 'Hanya Owner yang dapat mengubah atau menghapus akun Owner / editor pengguna.' },
      403,
      corsHeaders,
      true
    );
  }

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const nama = String(body.nama ?? existing.nama).trim();
    const email = String(body.email ?? existing.email).trim().toLowerCase();
    const divisi = String(body.divisi ?? existing.divisi).trim();
    const rawPass = typeof (body.password ?? body.kataSandi) === 'string'
      ? String(body.password ?? body.kataSandi).trim()
      : '';
    if (rawPass && rawPass.length < 6) {
      return jsonResponse({ ok: false, error: 'Kata sandi baru minimal 6 karakter.' }, 400, corsHeaders, true);
    }
    const nextHash = rawPass ? await hashPassword(rawPass) : existing.password_hash;
    let nextAkses = existingHydrated.isOwner
      ? sanitizeAccessRules([], true)
      : body.akses
        ? sanitizeAccessRules(body.akses, false)
        : existingHydrated.akses;
    if (!guard.user.isOwner && !existingHydrated.isOwner) {
      nextAkses = nextAkses.map((r) =>
        r.halaman === 'pengguna' && r.krendensial === 'editor' ? { ...r, krendensial: 'view' } : r
      );
    }

    if (
      !rawPass &&
      nama === String(existing.nama || '').trim() &&
      email === String(existing.email || '').trim().toLowerCase() &&
      divisi === String(existing.divisi || '').trim() &&
      isDeepEqual(existingHydrated.akses, nextAkses)
    ) {
      return jsonResponse({ ok: true, unchanged: true, item: existingHydrated }, 200, corsHeaders, true);
    }

    const updatedItem = {
      id: userId,
      nama,
      email,
      isOwner: existingHydrated.isOwner,
      divisi,
      akses: nextAkses,
      loginTerakhir: existingHydrated.loginTerakhir,
      hasPasswordConfigured:
        Boolean(rawPass) || existingHydrated.hasPasswordConfigured,
    };

    await db.batch([
      db.prepare(
        'UPDATE pengguna_admin SET nama = ?, email = ?, password_hash = ?, divisi = ?, akses_json = ? WHERE id = ?'
      ).bind(nama, email, nextHash, divisi, JSON.stringify(nextAkses), userId),
      ...buildBumpSyncStatements(db, ['admin', 'admin-users']),
    ]);
    return jsonResponse({ ok: true, item: updatedItem }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    if (existingHydrated.isOwner) {
      return jsonResponse({ ok: false, error: 'Akun Owner utama tidak dapat dihapus.' }, 403, corsHeaders, true);
    }
    if (userId === guard.user.id) {
      return jsonResponse({ ok: false, error: 'Tidak dapat menghapus akun yang sedang aktif.' }, 400, corsHeaders, true);
    }
    await db.batch([
      db.prepare('DELETE FROM pengguna_admin WHERE id = ?').bind(userId),
      ...buildBumpSyncStatements(db, ['admin', 'admin-users']),
    ]);
    return jsonResponse({ ok: true, deletedId: userId }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

// ---------------------------------------------------------------------------
// Auth Routes (/api/auth/*) & Optional ImageKit/EmailJS Routes
// ---------------------------------------------------------------------------

async function handleAuthRoutes(request, env, subPath, corsHeaders) {
  const method = request.method.toUpperCase();
  const authSecret = String(env?.AUTH_SECRET || '').trim();

  if (subPath === '/api/auth/me') {
    if (method !== 'GET' && method !== 'HEAD') {
      return jsonResponse({ ok: false, error: 'Metode tidak diizinkan.' }, 405, corsHeaders, true);
    }
    const auth = await authenticateRequest(request, env);
    if (!auth.authenticated) {
      return jsonResponse({ ok: false, error: auth.error }, auth.status, corsHeaders, true);
    }
    return jsonResponse({ ok: true, user: auth.user }, 200, corsHeaders, true);
  }

  if (subPath === '/api/auth/logout') {
    return jsonResponse(
      { ok: true },
      200,
      corsHeaders,
      true,
      { 'Set-Cookie': buildWorkerSessionCookieHeader(request, '', 0) }
    );
  }

  if (subPath === '/api/auth/setup-password') {
    if (method !== 'POST') {
      return jsonResponse({ ok: false, error: 'Metode tidak diizinkan.' }, 405, corsHeaders, true);
    }
    if (!authSecret) {
      return jsonResponse({ ok: false, error: 'AUTH_SECRET belum dikonfigurasi pada Worker.' }, 503, corsHeaders, true);
    }
    const body = await readJsonBody(request);
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || body?.kataSandi || '').trim();
    if (!email || password.length < 6) {
      return jsonResponse(
        { ok: false, error: 'Email valid dan kata sandi minimal 6 karakter wajib diisi.' },
        400,
        corsHeaders,
        true
      );
    }
    const userRow = await getDb(env).prepare('SELECT * FROM pengguna_admin WHERE LOWER(email) = ? LIMIT 1')
      .bind(email)
      .first();
    if (!userRow) {
      return jsonResponse({ ok: false, error: 'Akun pengelola tidak ditemukan.' }, 404, corsHeaders, true);
    }
    if (userRow.password_hash !== REDACTED_PASSWORD_HASH_MARKER) {
      return jsonResponse(
        { ok: false, error: 'Kata sandi akun ini sudah diaktifkan sebelumnya. Silakan login biasa.' },
        409,
        corsHeaders,
        true
      );
    }
    const hash = await hashPassword(password);
    const nowIso = new Date().toISOString();
    const updateRes = await getDb(env).prepare(
      'UPDATE pengguna_admin SET password_hash = ?, login_terakhir = ? WHERE id = ? AND password_hash = ?'
    )
      .bind(hash, nowIso, userRow.id, REDACTED_PASSWORD_HASH_MARKER)
      .run();
    if (updateRes?.meta?.changes === 0) {
      return jsonResponse({ ok: false, error: 'Kata sandi akun baru saja diaktifkan.' }, 409, corsHeaders, true);
    }
    const updatedRow = await getDb(env).prepare('SELECT * FROM pengguna_admin WHERE id = ? LIMIT 1')
      .bind(userRow.id)
      .first();
    const user = hydrateAdminUserRow(updatedRow);
    const nowSec = Math.floor(Date.now() / 1000);
    const token = await signAuthToken(
      { sub: user.id, email: user.email, isOwner: user.isOwner, iat: nowSec, exp: nowSec + AUTH_TOKEN_TTL_SECONDS },
      authSecret
    );
    return jsonResponse(
      { ok: true, token, user },
      200,
      corsHeaders,
      true,
      { 'Set-Cookie': buildWorkerSessionCookieHeader(request, token, AUTH_TOKEN_TTL_SECONDS) }
    );
  }

  if (subPath === '/api/auth/login') {
    if (method !== 'POST') {
      return jsonResponse({ ok: false, error: 'Metode tidak diizinkan.' }, 405, corsHeaders, true);
    }
    if (!authSecret) {
      return jsonResponse({ ok: false, error: 'AUTH_SECRET belum dikonfigurasi pada Worker.' }, 503, corsHeaders, true);
    }
    const body = await readJsonBody(request);
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || body?.kataSandi || '');
    if (!email || !password) {
      return jsonResponse({ ok: false, error: 'Email dan kata sandi wajib diisi.' }, 400, corsHeaders, true);
    }
    const userRow = await getDb(env).prepare('SELECT * FROM pengguna_admin WHERE LOWER(email) = ? LIMIT 1')
      .bind(email)
      .first();
    if (!userRow) {
      return jsonResponse({ ok: false, error: 'Email atau kata sandi tidak sesuai.' }, 401, corsHeaders, true);
    }
    if (userRow.password_hash === REDACTED_PASSWORD_HASH_MARKER) {
      return jsonResponse(
        {
          ok: false,
          requiresPasswordSetup: true,
          error: 'Akun seed belum mengaktifkan kata sandi. Panggil /api/auth/setup-password terlebih dahulu.',
        },
        409,
        corsHeaders,
        true
      );
    }
    const valid = await verifyPassword(password, userRow.password_hash);
    if (!valid) {
      return jsonResponse({ ok: false, error: 'Email atau kata sandi tidak sesuai.' }, 401, corsHeaders, true);
    }
    const nowIso = new Date().toISOString();
    await getDb(env).prepare('UPDATE pengguna_admin SET login_terakhir = ? WHERE id = ?').bind(nowIso, userRow.id).run();
    const user = hydrateAdminUserRow({ ...userRow, login_terakhir: nowIso });
    const nowSec = Math.floor(Date.now() / 1000);
    const token = await signAuthToken(
      { sub: user.id, email: user.email, isOwner: user.isOwner, iat: nowSec, exp: nowSec + AUTH_TOKEN_TTL_SECONDS },
      authSecret
    );
    return jsonResponse(
      { ok: true, token, user },
      200,
      corsHeaders,
      true,
      { 'Set-Cookie': buildWorkerSessionCookieHeader(request, token, AUTH_TOKEN_TTL_SECONDS) }
    );
  }

  if (subPath === '/api/auth/change-password') {
    if (method !== 'POST') {
      return jsonResponse({ ok: false, error: 'Metode tidak diizinkan.' }, 405, corsHeaders, true);
    }
    const auth = await authenticateRequest(request, env);
    if (!auth.authenticated) {
      return jsonResponse({ ok: false, error: auth.error }, auth.status, corsHeaders, true);
    }
    const body = await readJsonBody(request);
    const currentPassword = String(body?.currentPassword || '');
    const newPassword = String(body?.newPassword || '').trim();
    if (!currentPassword || newPassword.length < 6) {
      return jsonResponse(
        { ok: false, error: 'Kata sandi saat ini dan kata sandi baru minimal 6 karakter wajib diisi.' },
        400,
        corsHeaders,
        true
      );
    }
    const userRow = await getDb(env).prepare('SELECT * FROM pengguna_admin WHERE id = ? LIMIT 1')
      .bind(auth.user.id)
      .first();
    if (!userRow) {
      return jsonResponse({ ok: false, error: 'Akun pengelola tidak ditemukan.' }, 404, corsHeaders, true);
    }
    const valid = await verifyPassword(currentPassword, userRow.password_hash);
    if (!valid) {
      return jsonResponse({ ok: false, error: 'Kata sandi saat ini tidak sesuai.' }, 401, corsHeaders, true);
    }
    const nextHash = await hashPassword(newPassword);
    await getDb(env).prepare('UPDATE pengguna_admin SET password_hash = ? WHERE id = ?')
      .bind(nextHash, auth.user.id)
      .run();
    return jsonResponse({ ok: true }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Endpoint autentikasi tidak ditemukan.' }, 404, corsHeaders, true);
}

async function handleImageKitAuth(request, env, corsHeaders) {
  if (request.method.toUpperCase() !== 'GET') {
    return jsonResponse({ ok: false, error: 'Metode tidak diizinkan.' }, 405, corsHeaders, true);
  }
  const privateKey = String(env?.IMAGEKIT_PRIVATE_KEY || '').trim();
  if (!privateKey) {
    return jsonResponse({ ok: false, error: 'IMAGEKIT_PRIVATE_KEY belum dikonfigurasi pada Worker.' }, 503, corsHeaders, true);
  }
  const token = crypto.randomUUID();
  const expire = Math.floor(Date.now() / 1000) + 240;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(privateKey),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${token}${expire}`));
  const signature = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const publicKey = String(env?.IMAGEKIT_PUBLIC_KEY || env?.VITE_IMAGEKIT_PUBLIC_KEY || '').trim();
  const urlEndpoint = String(env?.IMAGEKIT_URL_ENDPOINT || env?.VITE_IMAGEKIT_URL_ENDPOINT || '')
    .trim()
    .replace(/\/+$/, '');
  const folder = String(env?.IMAGEKIT_FOLDER || env?.VITE_IMAGEKIT_FOLDER || '').trim();

  return jsonResponse(
    {
      token,
      expire,
      signature,
      ...(publicKey ? { publicKey } : {}),
      ...(urlEndpoint ? { urlEndpoint } : {}),
      ...(folder ? { folder } : {}),
    },
    200,
    corsHeaders,
    true
  );
}

function sanitizeOtpLineText(raw, fallback, maxLen = 120) {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\r\n\0]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

function formatWibClockLabel(expiresAtMs, fallbackText = '3 menit') {
  const num = typeof expiresAtMs === 'number' ? expiresAtMs : Number(expiresAtMs);
  if (!Number.isFinite(num) || num <= 0) {
    return sanitizeOtpLineText(fallbackText, '3 menit', 80);
  }
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta',
    }).format(new Date(num));
  } catch {
    return sanitizeOtpLineText(fallbackText, '3 menit', 80);
  }
}

async function handleEmailSendOtp(request, env, corsHeaders) {
  if (request.method.toUpperCase() !== 'POST') {
    return jsonResponse({ ok: false, error: 'Metode tidak diizinkan.' }, 405, corsHeaders, true);
  }
  const serviceId = String(env?.EMAILJS_SERVICE_ID || env?.VITE_EMAILJS_SERVICE_ID || '').trim();
  const templateId = String(env?.EMAILJS_TEMPLATE_ID || env?.VITE_EMAILJS_TEMPLATE_ID || '').trim();
  const publicKey = String(env?.EMAILJS_PUBLIC_KEY || env?.VITE_EMAILJS_PUBLIC_KEY || '').trim();
  const privateKey = String(env?.EMAILJS_PRIVATE_KEY || '').trim();

  if (!serviceId || !templateId || !publicKey || !privateKey) {
    return jsonResponse(
      {
        ok: false,
        configured: false,
        fallbackToClient: true,
        error: 'Konfigurasi server EmailJS belum lengkap pada Worker.',
      },
      200,
      corsHeaders,
      true
    );
  }

  const body = await readJsonBody(request);
  const rawEmail = body?.email ?? body?.recipientEmail;
  const recipientEmail = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
  if (
    !recipientEmail ||
    recipientEmail.length > 254 ||
    /[\r\n\0]/.test(recipientEmail) ||
    !/^[^\s@<>()[\]\\.,;:\s@"]+@[^\s@<>()[\]\\.,;:\s@"]+\.[^\s@<>()[\]\\.,;:\s@"]{2,}$/i.test(recipientEmail)
  ) {
    return jsonResponse({ ok: false, error: 'Alamat email tujuan OTP tidak valid.' }, 400, corsHeaders, true);
  }

  const otpCode = typeof body?.otpCode === 'string' ? body.otpCode.trim() : '';
  if (!/^\d{4,8}$/.test(otpCode)) {
    return jsonResponse({ ok: false, error: 'Format kode OTP harus 4-8 digit angka.' }, 400, corsHeaders, true);
  }

  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  if (token && !/^[A-Za-z0-9]{8,64}$/.test(token)) {
    return jsonResponse({ ok: false, error: 'Format token verifikasi tidak valid.' }, 400, corsHeaders, true);
  }

  const rawVerifyUrl = typeof body?.verifyUrl === 'string' ? body.verifyUrl.trim() : '';
  let verifyUrl = 'https://admin.shansusdzar.com/login';
  if (rawVerifyUrl) {
    if (/[\r\n\0]/.test(rawVerifyUrl)) {
      return jsonResponse({ ok: false, error: 'Tautan verifikasi tidak valid.' }, 400, corsHeaders, true);
    }
    try {
      const parsedVerify = new URL(rawVerifyUrl);
      if (parsedVerify.protocol !== 'https:' && parsedVerify.protocol !== 'http:') {
        return jsonResponse({ ok: false, error: 'Skema tautan verifikasi tidak diizinkan.' }, 400, corsHeaders, true);
      }
      verifyUrl = parsedVerify.href;
    } catch {
      return jsonResponse({ ok: false, error: 'Format tautan verifikasi tidak valid.' }, 400, corsHeaders, true);
    }
  }

  const recipientName = sanitizeOtpLineText(body?.userName ?? body?.recipientName, 'Pengelola Studio', 120);
  const brandName = sanitizeOtpLineText(body?.brandName, 'Shansus Dzar Indonesia', 120);
  const purpose = body?.purpose === 'forgot-password' ? 'forgot-password' : 'login';
  const purposeLabel =
    purpose === 'forgot-password' ? 'Pemulihan Akses Panel Admin' : 'Verifikasi Masuk Panel Admin';
  const validUntil = formatWibClockLabel(body?.expiresAt, body?.expiresAtText || '3 menit');

  try {
    const upstream = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service_id: serviceId,
        template_id: templateId,
        user_id: publicKey,
        accessToken: privateKey,
        template_params: {
          to_email: recipientEmail,
          email: recipientEmail,
          user_email: recipientEmail,
          to_name: recipientName,
          name: recipientName,
          user_name: recipientName,
          otp_code: otpCode,
          otp: otpCode,
          code: otpCode,
          passcode: otpCode,
          auth_token: token,
          token,
          verify_url: verifyUrl,
          auth_url: verifyUrl,
          login_url: verifyUrl,
          expires_in: '3 menit',
          expiry_minutes: '3',
          valid_until: validUntil,
          time: validUntil,
          brand_name: brandName,
          company_name: brandName,
          from_name: brandName,
          reply_to: 'shansusdzar@gmail.com',
          support_email: 'shansusdzar@gmail.com',
          website_url: 'https://shansusdzar.com',
          purpose_label: purposeLabel,
          subject: `Kode OTP ${otpCode} & Verifikasi Akses Admin — ${brandName}`,
        },
      }),
    });
    if (!upstream.ok) {
      return jsonResponse(
        { ok: false, error: `Layanan email mengembalikan status ${upstream.status}.` },
        502,
        corsHeaders,
        true
      );
    }
    return jsonResponse({ ok: true }, 200, corsHeaders, true);
  } catch {
    return jsonResponse({ ok: false, error: 'Gagal menghubungi layanan EmailJS.' }, 502, corsHeaders, true);
  }
}

// ---------------------------------------------------------------------------
// Bootstrap, Sync State & Main Fetch Router
// ---------------------------------------------------------------------------

async function handleSyncState(request, env, corsHeaders) {
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return jsonResponse({ ok: false, error: 'Metode tidak didukung untuk sync-state.' }, 405, corsHeaders, true);
  }
  const db = getDb(env);
  const authHeader = request.headers.get('Authorization') || '';
  const hasCookie = Boolean(parseCookieHeader(request, WORKER_SESSION_COOKIE_NAME));
  let isAuthenticated = false;
  if (authHeader.startsWith('Bearer ') || hasCookie) {
    const auth = await authenticateRequest(request, env);
    isAuthenticated = Boolean(auth.authenticated);
  }

  const scopesToRead = isAuthenticated
    ? ['public', ...PUBLIC_RESOURCE_SCOPES, 'admin', ...ADMIN_RESOURCE_SCOPES]
    : ['public', ...PUBLIC_RESOURCE_SCOPES];
  const versionMap = await readSyncVersionsMap(db, scopesToRead);

  const resourceVersions = {};
  for (const s of PUBLIC_RESOURCE_SCOPES) {
    resourceVersions[s] = versionMap[s] ?? 1;
  }

  const payload = {
    ok: true,
    publicVersion: versionMap.public ?? 1,
    resourceVersions,
  };

  if (isAuthenticated) {
    const adminResourceVersions = {};
    for (const s of ADMIN_RESOURCE_SCOPES) {
      adminResourceVersions[s] = versionMap[s] ?? 1;
    }
    payload.authenticated = true;
    payload.adminVersion = versionMap.admin ?? 1;
    payload.adminResourceVersions = adminResourceVersions;
  }

  return jsonResponse(payload, 200, corsHeaders, true, {
    'X-Sync-Version': payload.publicVersion,
  });
}

async function handleBootstrap(request, env, url, corsHeaders, ctx) {
  const db = getDb(env);
  const publicVersion = await readSingleSyncVersion(db, 'public');
  const etag = `"bootstrap-v${publicVersion}"`;
  const cond = checkConditionalVersion(request, url, publicVersion, etag);
  if (cond.matched) {
    return cond.preferJson
      ? jsonResponse(
          { ok: true, notModified: true, syncVersion: publicVersion },
          200,
          corsHeaders,
          false,
          { ETag: etag, 'X-Sync-Version': publicVersion }
        )
      : notModifiedResponse(corsHeaders, false, { ETag: etag, 'X-Sync-Version': publicVersion });
  }

  const clientRv = parseClientResourceVersionsParam(url?.searchParams?.get('rv'));
  if (clientRv) {
    const serverVersions = await readSyncVersionsMap(db, PUBLIC_RESOURCE_SCOPES);
    const changed = PUBLIC_RESOURCE_SCOPES.filter((scope) => clientRv[scope] !== serverVersions[scope]);
    if (changed.length === 0) {
      return jsonResponse(
        {
          ok: true,
          notModified: true,
          syncVersion: publicVersion,
          resourceVersions: serverVersions,
        },
        200,
        corsHeaders,
        false,
        { ETag: etag, 'X-Sync-Version': publicVersion }
      );
    }

    const changedSet = new Set(changed);
    const [
      business,
      catalogMetaRow,
      productsRes,
      portfolioRes,
      newsRes,
      materialsRes,
      faqsRes,
      paymentMetaRow,
      paymentRes,
      colorsMetaRow,
      colorsRes,
      storageRes,
      monthlyArchiveRes,
      analyticsRouteMetaRes,
    ] = await Promise.all([
      changedSet.has('business') ? fetchHydratedBusiness(db) : Promise.resolve(null),
      changedSet.has('products')
        ? db.prepare('SELECT * FROM meta_katalog WHERE id = ? LIMIT 1').bind('default').first()
        : Promise.resolve(null),
      changedSet.has('products')
        ? db.prepare('SELECT * FROM produk ORDER BY sort_order ASC, id ASC').all()
        : Promise.resolve(null),
      changedSet.has('portfolio')
        ? db.prepare('SELECT * FROM portofolio_proyek ORDER BY sort_order ASC, id ASC').all()
        : Promise.resolve(null),
      changedSet.has('news')
        ? db.prepare('SELECT * FROM artikel_berita ORDER BY tanggal_terbit DESC, id ASC').all()
        : Promise.resolve(null),
      changedSet.has('materials')
        ? db.prepare('SELECT * FROM spesifikasi_material ORDER BY sort_order ASC, id ASC').all()
        : Promise.resolve(null),
      changedSet.has('faqs')
        ? db.prepare('SELECT * FROM daftar_faq ORDER BY urutan ASC, id ASC').all()
        : Promise.resolve(null),
      changedSet.has('payment-scheme')
        ? db.prepare('SELECT * FROM meta_skema_pembayaran WHERE id = ? LIMIT 1').bind('default').first()
        : Promise.resolve(null),
      changedSet.has('payment-scheme')
        ? db.prepare('SELECT * FROM tahap_skema_pembayaran ORDER BY urutan ASC, id ASC').all()
        : Promise.resolve(null),
      changedSet.has('colors')
        ? db.prepare('SELECT * FROM meta_palet_warna WHERE id = ? LIMIT 1').bind('default').first()
        : Promise.resolve(null),
      changedSet.has('colors')
        ? db.prepare('SELECT * FROM palet_warna ORDER BY sort_order ASC, id ASC').all()
        : Promise.resolve(null),
      changedSet.has('storage-transparency')
        ? db.prepare('SELECT * FROM transparansi_penyimpanan ORDER BY sort_order ASC').all()
        : Promise.resolve(null),
      changedSet.has('analytics-archive')
        ? db.prepare('SELECT * FROM arsip_bulanan_analitik ORDER BY kode_bulan ASC').all()
        : Promise.resolve(null),
      changedSet.has('analytics-archive')
        ? db.prepare('SELECT * FROM meta_rute_analitik ORDER BY route_key ASC').all()
        : Promise.resolve(null),
    ]);

    const partialData = {
      schemaVersion: 6,
      generatedAt: new Date().toISOString(),
    };
    if (changedSet.has('business')) {
      partialData.business = business?.profilUsaha || {};
      partialData.home = business?.beranda || {};
      partialData.about = business?.tentang || {};
      partialData.operational = business?.operasional || {};
    }
    if (changedSet.has('products')) {
      partialData.products = {
        versiSkema: Number(catalogMetaRow?.versi_skema ?? 6),
        katalogContoh: Boolean(catalogMetaRow?.katalog_contoh),
        catatan: catalogMetaRow?.catatan || '',
        diperbaruiPada: catalogMetaRow?.diperbarui_pada || '',
        daftarProduk: (productsRes?.results || []).map(hydrateProductRow),
      };
    }
    if (changedSet.has('portfolio')) {
      partialData.portfolio = (portfolioRes?.results || []).map(hydratePortfolioRow);
    }
    if (changedSet.has('news')) {
      partialData.news = (newsRes?.results || []).map(hydrateNewsRow);
    }
    if (changedSet.has('materials')) {
      partialData.materials = (materialsRes?.results || []).map(hydrateMaterialRow);
    }
    if (changedSet.has('faqs')) {
      partialData.faqs = (faqsRes?.results || []).map(hydrateFaqRow);
    }
    if (changedSet.has('payment-scheme')) {
      const paymentStages = (paymentRes?.results || []).map(hydratePaymentStageRow);
      partialData.paymentScheme = paymentStages.map((st) => ({
        tahap: st.tahap,
        persentase: Number(st.persentase),
        ketentuan: st.ketentuan,
      }));
      partialData.paymentSchemeConfig = {
        judul: paymentMetaRow?.judul || 'Skema Pembayaran',
        catatan:
          paymentMetaRow?.catatan ||
          'Pembayaran dilakukan bertahap sesuai progres pengerjaan di workshop hingga serah terima.',
        tahapan: paymentStages,
      };
    }
    if (changedSet.has('colors')) {
      partialData.colors = {
        versiSkema: Number(colorsMetaRow?.versi_skema ?? 1),
        diperbaruiPada: colorsMetaRow?.diperbarui_pada || '',
        catatan: colorsMetaRow?.catatan || '',
        daftarWarna: (colorsRes?.results || []).map(hydrateColorRow),
      };
    }
    if (changedSet.has('storage-transparency')) {
      partialData.storageTransparency = (storageRes?.results || []).map(hydrateStorageRow);
    }
    if (changedSet.has('analytics-archive')) {
      const metaRute = {};
      for (const r of analyticsRouteMetaRes?.results || []) {
        metaRute[r.route_key] = {
          label: r.label,
          jalur: r.jalur,
          variabelWarna: r.variabel_warna,
        };
      }
      partialData.monthlyArchive = (monthlyArchiveRes?.results || []).map((m) => ({
        kodeBulan: m.kode_bulan,
        pengunjung: Number(m.pengunjung),
        tayanganHalaman: Number(m.tayangan_halaman),
        minatPesanan: Number(m.minat_pesanan),
      }));
      partialData.analyticsMeta = { metaRute };
    }

    return jsonResponse(
      {
        ok: true,
        partial: true,
        syncVersion: publicVersion,
        resourceVersions: serverVersions,
        changedResources: changed,
        data: partialData,
      },
      200,
      corsHeaders,
      false,
      { ETag: etag, 'X-Sync-Version': publicVersion, 'X-Partial-Sync': '1' }
    );
  }

  const edgeCacheKey = `/api/data/bootstrap?v=${publicVersion}`;
  const cached = await readEdgeCachedJson(edgeCacheKey, corsHeaders, {
    ETag: etag,
    'X-Sync-Version': publicVersion,
  });
  if (cached) return cached;

  const [
    serverVersions,
    business,
    catalogMetaRow,
    productsRes,
    portfolioRes,
    newsRes,
    materialsRes,
    faqsRes,
    paymentMetaRow,
    paymentRes,
    colorsMetaRow,
    colorsRes,
    storageRes,
    monthlyArchiveRes,
    analyticsRouteMetaRes,
  ] = await Promise.all([
    readSyncVersionsMap(db, PUBLIC_RESOURCE_SCOPES),
    fetchHydratedBusiness(db),
    db.prepare('SELECT * FROM meta_katalog WHERE id = ? LIMIT 1').bind('default').first(),
    db.prepare('SELECT * FROM produk ORDER BY sort_order ASC, id ASC').all(),
    db.prepare('SELECT * FROM portofolio_proyek ORDER BY sort_order ASC, id ASC').all(),
    db.prepare('SELECT * FROM artikel_berita ORDER BY tanggal_terbit DESC, id ASC').all(),
    db.prepare('SELECT * FROM spesifikasi_material ORDER BY sort_order ASC, id ASC').all(),
    db.prepare('SELECT * FROM daftar_faq ORDER BY urutan ASC, id ASC').all(),
    db.prepare('SELECT * FROM meta_skema_pembayaran WHERE id = ? LIMIT 1').bind('default').first(),
    db.prepare('SELECT * FROM tahap_skema_pembayaran ORDER BY urutan ASC, id ASC').all(),
    db.prepare('SELECT * FROM meta_palet_warna WHERE id = ? LIMIT 1').bind('default').first(),
    db.prepare('SELECT * FROM palet_warna ORDER BY sort_order ASC, id ASC').all(),
    db.prepare('SELECT * FROM transparansi_penyimpanan ORDER BY sort_order ASC').all(),
    db.prepare('SELECT * FROM arsip_bulanan_analitik ORDER BY kode_bulan ASC').all(),
    db.prepare('SELECT * FROM meta_rute_analitik ORDER BY route_key ASC').all(),
  ]);

  const paymentStages = (paymentRes.results || []).map(hydratePaymentStageRow);
  const metaRute = {};
  for (const r of analyticsRouteMetaRes.results || []) {
    metaRute[r.route_key] = {
      label: r.label,
      jalur: r.jalur,
      variabelWarna: r.variabel_warna,
    };
  }

  const payload = {
    schemaVersion: 6,
    generatedAt: new Date().toISOString(),
    business: business?.profilUsaha || {},
    home: business?.beranda || {},
    about: business?.tentang || {},
    operational: business?.operasional || {},
    products: {
      versiSkema: Number(catalogMetaRow?.versi_skema ?? 6),
      katalogContoh: Boolean(catalogMetaRow?.katalog_contoh),
      catatan: catalogMetaRow?.catatan || '',
      diperbaruiPada: catalogMetaRow?.diperbarui_pada || '',
      daftarProduk: (productsRes.results || []).map(hydrateProductRow),
    },
    portfolio: (portfolioRes.results || []).map(hydratePortfolioRow),
    news: (newsRes.results || []).map(hydrateNewsRow),
    materials: (materialsRes.results || []).map(hydrateMaterialRow),
    faqs: (faqsRes.results || []).map(hydrateFaqRow),
    paymentScheme: paymentStages.map((st) => ({
      tahap: st.tahap,
      persentase: Number(st.persentase),
      ketentuan: st.ketentuan,
    })),
    paymentSchemeConfig: {
      judul: paymentMetaRow?.judul || 'Skema Pembayaran',
      catatan:
        paymentMetaRow?.catatan ||
        'Pembayaran dilakukan bertahap sesuai progres pengerjaan di workshop hingga serah terima.',
      tahapan: paymentStages,
    },
    colors: {
      versiSkema: Number(colorsMetaRow?.versi_skema ?? 1),
      diperbaruiPada: colorsMetaRow?.diperbarui_pada || '',
      catatan: colorsMetaRow?.catatan || '',
      daftarWarna: (colorsRes.results || []).map(hydrateColorRow),
    },
    storageTransparency: (storageRes.results || []).map(hydrateStorageRow),
    monthlyArchive: (monthlyArchiveRes.results || []).map((m) => ({
      kodeBulan: m.kode_bulan,
      pengunjung: Number(m.pengunjung),
      tayanganHalaman: Number(m.tayangan_halaman),
      minatPesanan: Number(m.minat_pesanan),
    })),
    analyticsMeta: {
      metaRute,
    },
  };

  const response = jsonResponse(
    {
      ok: true,
      syncVersion: publicVersion,
      resourceVersions: serverVersions,
      data: payload,
    },
    200,
    corsHeaders,
    false,
    { ETag: etag, 'X-Sync-Version': publicVersion }
  );
  writeEdgeCachedResponse(ctx, edgeCacheKey, response);
  return response;
}

async function handleAdminBootstrap(request, env, url, corsHeaders) {
  const db = getDb(env);
  const auth = await authenticateRequest(request, env);
  if (!auth.authenticated) {
    return jsonResponse({ ok: false, error: auth.error }, auth.status, corsHeaders, true);
  }

  const filterUser = resolveAccountFilterUserId(url, auth.user);
  const canViewProjects = hasRbacPermission(auth.user, 'proyek', 'view');
  const canViewFinance = hasRbacPermission(auth.user, 'keuangan', 'view');
  const canViewInvoices = canViewFinance || canViewProjects;
  const canViewUsers = hasRbacPermission(auth.user, 'pengguna', 'view');
  const scopeTag = `${auth.user.id}:${filterUser || 'all'}:${canViewProjects ? 1 : 0}${canViewFinance ? 1 : 0}${canViewInvoices ? 1 : 0}${canViewUsers ? 1 : 0}`;

  const adminVersion = await readSingleSyncVersion(db, 'admin');
  const etag = `"admin-bootstrap-v${adminVersion}-${scopeTag}"`;
  const reqScopeTag = (url?.searchParams?.get('scopeTag') || '').trim();
  const canCheckIfVersion = !reqScopeTag || reqScopeTag === scopeTag;
  const cond = checkConditionalVersion(request, url, adminVersion, etag);
  if (cond.matched && (canCheckIfVersion || (request.headers.get('If-None-Match') || '').includes(etag))) {
    return cond.preferJson
      ? jsonResponse(
          {
            ok: true,
            notModified: true,
            syncVersion: adminVersion,
            scopeTag,
            user: auth.user,
            accountFilterUserId: filterUser,
          },
          200,
          corsHeaders,
          true,
          { ETag: etag, 'X-Sync-Version': adminVersion }
        )
      : notModifiedResponse(corsHeaders, true, { ETag: etag, 'X-Sync-Version': adminVersion });
  }

  const clientRv = parseClientResourceVersionsParam(url?.searchParams?.get('rv'));
  const isPartial = Boolean(clientRv);
  const serverVersions = await readSyncVersionsMap(db, ADMIN_RESOURCE_SCOPES);
  const changedResources = clientRv
    ? ADMIN_RESOURCE_SCOPES.filter((scope) => clientRv[scope] !== serverVersions[scope])
    : [...ADMIN_RESOURCE_SCOPES];

  if (isPartial && changedResources.length === 0) {
    return jsonResponse(
      {
        ok: true,
        notModified: true,
        syncVersion: adminVersion,
        resourceVersions: serverVersions,
        scopeTag,
        user: auth.user,
        accountFilterUserId: filterUser,
      },
      200,
      corsHeaders,
      true,
      { ETag: etag, 'X-Sync-Version': adminVersion }
    );
  }

  const changedSet = new Set(changedResources);

  const queryScoped = async (table, orderSql) => {
    if (filterUser) {
      return db.prepare(`SELECT * FROM ${table} WHERE created_by_user_id = ? ORDER BY ${orderSql}`)
        .bind(filterUser)
        .all();
    }
    return db.prepare(`SELECT * FROM ${table} ORDER BY ${orderSql}`).all();
  };

  const needProjects = canViewProjects && changedSet.has('projects');
  const needTransactions = canViewFinance && changedSet.has('transactions');
  const needInvoices = canViewInvoices && changedSet.has('invoices');
  const needContracts = canViewProjects && changedSet.has('artisan-contracts');
  const needQuotations = canViewProjects && changedSet.has('quotations');
  const needWorkOrders = canViewProjects && changedSet.has('work-orders');
  const needDeliveryOrders = canViewProjects && changedSet.has('delivery-orders');
  const needAgreements = canViewProjects && changedSet.has('agreements');
  const needHandovers = canViewProjects && changedSet.has('handover-certificates');
  const needAnalytics = changedSet.has('analytics');
  const needAdminUsers = canViewUsers && changedSet.has('admin-users');
  const needPaymentScheme = changedSet.has('payment-scheme');

  const [
    projectsRes,
    transactionsRes,
    invoicesRes,
    contractsRes,
    quotationsRes,
    workOrdersRes,
    deliveryOrdersRes,
    agreementsRes,
    handoversRes,
    dailyTrafficRes,
    monthlyArchiveRes,
    realtimeAnalytics,
    adminUsersRes,
    paymentMetaRow,
    paymentStagesRes,
  ] = await Promise.all([
    needProjects ? queryScoped('proyek', 'dibuat_pada DESC') : Promise.resolve({ results: [] }),
    needTransactions ? queryScoped('transaksi_keuangan', 'tanggal DESC, id DESC') : Promise.resolve({ results: [] }),
    needInvoices ? queryScoped('invoice_proyek', 'id DESC') : Promise.resolve({ results: [] }),
    needContracts ? queryScoped('kontrak_tukang', 'id DESC') : Promise.resolve({ results: [] }),
    needQuotations ? queryScoped('surat_penawaran', 'id DESC') : Promise.resolve({ results: [] }),
    needWorkOrders ? queryScoped('surat_perintah_kerja', 'id DESC') : Promise.resolve({ results: [] }),
    needDeliveryOrders ? queryScoped('surat_jalan', 'id DESC') : Promise.resolve({ results: [] }),
    needAgreements ? queryScoped('surat_perjanjian_kerja', 'id DESC') : Promise.resolve({ results: [] }),
    needHandovers ? queryScoped('berita_acara_serah_terima', 'id DESC') : Promise.resolve({ results: [] }),
    needAnalytics
      ? db.prepare('SELECT * FROM trafik_harian_analitik ORDER BY tanggal DESC LIMIT 90').all()
      : Promise.resolve({ results: [] }),
    needAnalytics
      ? db.prepare('SELECT * FROM arsip_bulanan_analitik ORDER BY kode_bulan ASC').all()
      : Promise.resolve({ results: [] }),
    needAnalytics ? queryRealtimeAnalyticsSummary(db) : Promise.resolve(null),
    needAdminUsers
      ? db.prepare(
          'SELECT id, nama, email, password_hash, is_owner, divisi, akses_json, login_terakhir FROM pengguna_admin ORDER BY is_owner DESC, id ASC'
        ).all()
      : Promise.resolve({ results: [] }),
    needPaymentScheme
      ? db.prepare('SELECT * FROM meta_skema_pembayaran WHERE id = ? LIMIT 1').bind('default').first()
      : Promise.resolve(null),
    needPaymentScheme
      ? db.prepare('SELECT * FROM tahap_skema_pembayaran ORDER BY urutan ASC, id ASC').all()
      : Promise.resolve({ results: [] }),
  ]);

  const prodByProject = new Map();
  const projectRows = projectsRes.results || [];
  if (needProjects && projectRows.length > 0) {
    const projectIds = Array.from(new Set(projectRows.map((r) => String(r.id || '').trim()).filter(Boolean)));
    for (const batchIds of chunkArray(projectIds, 90)) {
      const placeholders = batchIds.map(() => '?').join(', ');
      const prodRes = await db
        .prepare(
          `SELECT * FROM produk_proyek WHERE project_id IN (${placeholders}) ORDER BY sort_order ASC, id ASC`
        )
        .bind(...batchIds)
        .all();
      for (const pRow of prodRes.results || []) {
        const list = prodByProject.get(pRow.project_id) || [];
        list.push(hydrateProjectProductRow(pRow));
        prodByProject.set(pRow.project_id, list);
      }
    }
  }

  const projects = projectRows.map((row) => ({
    id: row.id,
    namaProyek: row.nama_proyek,
    jenisKlien: row.jenis_klien || 'pribadi',
    namaKlien: row.nama_klien,
    penanggungJawabKlien: row.penanggung_jawab_klien || '',
    jabatanKlien: row.jabatan_klien || '',
    teleponKlien: row.telepon_klien,
    alamat: row.alamat_json ? parseJsonSafe(row.alamat_json, null) : undefined,
    nilaiKontrak: Number(row.nilai_kontrak),
    tanggalMulai: row.tanggal_mulai,
    tanggalTargetSelesai: row.tanggal_target_selesai,
    status: row.status,
    dibuatPada: row.dibuat_pada,
    tanggalDokumen: row.tanggal_dokumen_json ? parseJsonSafe(row.tanggal_dokumen_json, null) : undefined,
    detailTeknis: row.detail_teknis_json ? parseJsonSafe(row.detail_teknis_json, null) : undefined,
    skemaPembayaran: row.skema_pembayaran_json ? parseJsonSafe(row.skema_pembayaran_json, null) : undefined,
    daftarProduk: prodByProject.get(row.id) || [],
    createdByUserId: row.created_by_user_id ?? null,
  }));

  const payByInv = new Map();
  const invoiceRows = invoicesRes.results || [];
  if (needInvoices && invoiceRows.length > 0) {
    const invoiceIds = Array.from(new Set(invoiceRows.map((r) => String(r.id || '').trim()).filter(Boolean)));
    for (const batchIds of chunkArray(invoiceIds, 90)) {
      const placeholders = batchIds.map(() => '?').join(', ');
      const payRes = await db
        .prepare(
          `SELECT * FROM pembayaran_invoice WHERE invoice_id IN (${placeholders}) ORDER BY tanggal ASC, id ASC`
        )
        .bind(...batchIds)
        .all();
      for (const p of payRes.results || []) {
        const list = payByInv.get(p.invoice_id) || [];
        list.push({
          id: p.id,
          tanggal: p.tanggal,
          label: p.label,
          nominal: Number(p.nominal),
          metodePembayaran: p.metode_pembayaran,
          catatan: p.catatan || '',
        });
        payByInv.set(p.invoice_id, list);
      }
    }
  }

  const invoices = invoiceRows.map((row) => ({
    id: row.id,
    projectId: row.project_id ?? undefined,
    nomorInvoice: row.nomor_invoice,
    namaProyek: row.nama_proyek,
    namaKlien: row.nama_klien,
    lokasi: row.lokasi,
    nilaiTotalKontrak: Number(row.nilai_total_kontrak),
    tanggalJatuhTempo: row.tanggal_jatuh_tempo,
    status: row.status,
    catatan: row.catatan || '',
    rincianItem: row.rincian_item_json ? parseJsonSafe(row.rincian_item_json, []) : undefined,
    persenPajak: row.persen_pajak ?? undefined,
    nominalDiskon: row.nominal_diskon ?? undefined,
    catatanRekening: row.catatan_rekening ?? undefined,
    skemaPembayaran: row.skema_pembayaran_json ? parseJsonSafe(row.skema_pembayaran_json, null) : undefined,
    tanggalTermin: row.tanggal_termin_json ? parseJsonSafe(row.tanggal_termin_json, null) : undefined,
    nomorSpkReferensi: row.nomor_spk_referensi ?? undefined,
    nomorBastReferensi: row.nomor_bast_referensi ?? undefined,
    riwayatPembayaran: payByInv.get(row.id) || [],
    createdByUserId: row.created_by_user_id ?? null,
  }));

  const hydratePayloadDocs = (rows, numCol, bodyNumField) =>
    (rows || []).map((row) => ({
      ...parseJsonSafe(row.payload_json, {}),
      id: row.id,
      projectId: row.project_id ?? undefined,
      [bodyNumField]: row[numCol],
      createdByUserId: row.created_by_user_id ?? null,
    }));

  const dailyTrafficAsc = (dailyTrafficRes.results || []).slice().reverse().map(hydrateDailyTrafficRow);
  const fullOrPartialData = {};
  if (!isPartial || changedSet.has('projects')) fullOrPartialData.projects = projects;
  if (!isPartial || changedSet.has('transactions')) {
    fullOrPartialData.transactions = (transactionsRes.results || []).map(hydrateTransactionRow);
  }
  if (!isPartial || changedSet.has('invoices')) fullOrPartialData.invoices = invoices;
  if (!isPartial || changedSet.has('artisan-contracts')) {
    fullOrPartialData.artisanContracts = (contractsRes.results || []).map(hydrateContractRow);
  }
  if (!isPartial || changedSet.has('quotations')) {
    fullOrPartialData.quotations = hydratePayloadDocs(quotationsRes.results, 'nomor_penawaran', 'nomorPenawaran');
  }
  if (!isPartial || changedSet.has('work-orders')) {
    fullOrPartialData.workOrders = hydratePayloadDocs(workOrdersRes.results, 'nomor_spk', 'nomorSpk');
  }
  if (!isPartial || changedSet.has('delivery-orders')) {
    fullOrPartialData.deliveryOrders = hydratePayloadDocs(
      deliveryOrdersRes.results,
      'nomor_surat_jalan',
      'nomorSuratJalan'
    );
  }
  if (!isPartial || changedSet.has('agreements')) {
    fullOrPartialData.agreements = hydratePayloadDocs(agreementsRes.results, 'nomor_kontrak', 'nomorKontrak');
  }
  if (!isPartial || changedSet.has('handover-certificates')) {
    fullOrPartialData.handoverCertificates = hydratePayloadDocs(handoversRes.results, 'nomor_bast', 'nomorBast');
  }
  if (!isPartial || changedSet.has('analytics')) {
    fullOrPartialData.analytics = {
      dailyTraffic: dailyTrafficAsc,
      monthlyArchive: (monthlyArchiveRes.results || []).map((m) => ({
        kodeBulan: m.kode_bulan,
        pengunjung: Number(m.pengunjung),
        tayanganHalaman: Number(m.tayangan_halaman),
        minatPesanan: Number(m.minat_pesanan),
      })),
      realtime: realtimeAnalytics,
    };
  }
  if (!isPartial || changedSet.has('payment-scheme')) {
    fullOrPartialData.paymentSchemeConfig = {
      judul: paymentMetaRow?.judul || 'Skema Pembayaran',
      catatan:
        paymentMetaRow?.catatan ||
        'Pembayaran bertahap mengikuti progres nyata pengerjaan di workshop hingga serah terima.',
      tahapan: (paymentStagesRes.results || []).map(hydratePaymentStageRow),
    };
  }
  if (!isPartial || changedSet.has('admin-users')) {
    fullOrPartialData.adminUsers = (adminUsersRes.results || []).map(hydrateAdminUserRow);
  }

  return jsonResponse(
    {
      ok: true,
      ...(isPartial ? { partial: true, changedResources } : {}),
      syncVersion: adminVersion,
      resourceVersions: serverVersions,
      scopeTag,
      user: auth.user,
      accountFilterUserId: filterUser,
      data: fullOrPartialData,
    },
    200,
    corsHeaders,
    true,
    {
      ETag: etag,
      'X-Sync-Version': adminVersion,
      ...(isPartial ? { 'X-Partial-Sync': '1' } : {}),
    }
  );
}

const DATABASE_TABLE_CATALOG = [
  { table: 'profil_usaha', group: 'Publik', endpoint: '/api/data/business', description: 'Profil merek, alamat, kontak WhatsApp, & owner' },
  { table: 'rekening_bank', group: 'Publik', endpoint: '/api/data/business', description: 'Daftar rekening bank resmi pembayaran' },
  { table: 'konten_beranda', group: 'Publik', endpoint: '/api/data/business', description: 'Copywriting hero, portofolio, unggulan, & proses' },
  { table: 'tahapan_proses', group: 'Publik', endpoint: '/api/data/business', description: 'Tahapan pengerjaan pesanan di workshop' },
  { table: 'konten_tentang', group: 'Publik', endpoint: '/api/data/business', description: 'Narasi tentang kami, visi, dan misi perusahaan' },
  { table: 'anggota_tim', group: 'Publik', endpoint: '/api/data/business', description: 'Daftar pimpinan dan tim inti workshop' },
  { table: 'sorotan_workshop', group: 'Publik', endpoint: '/api/data/business', description: 'Statistik sorotan & kapasitas workshop' },
  { table: 'info_operasional', group: 'Publik', endpoint: '/api/data/business', description: 'Jam operasional, estimasi produksi, garansi, & area survei' },
  { table: 'meta_katalog', group: 'Publik', endpoint: '/api/data/products', description: 'Metadata versi skema & catatan katalog produk' },
  { table: 'produk', group: 'Publik', endpoint: '/api/data/products', description: 'Katalog produk furniture & interior custom' },
  { table: 'portofolio_proyek', group: 'Publik', endpoint: '/api/data/portfolio', description: 'Studi kasus portofolio & ulasan klien' },
  { table: 'artikel_berita', group: 'Publik', endpoint: '/api/data/news', description: 'Artikel berita & panduan edukasi interior' },
  { table: 'spesifikasi_material', group: 'Publik', endpoint: '/api/data/materials', description: 'Spesifikasi papan & finishing material' },
  { table: 'daftar_faq', group: 'Publik', endpoint: '/api/data/faqs', description: 'Daftar pertanyaan & jawaban umum (FAQ)' },
  { table: 'meta_skema_pembayaran', group: 'Publik', endpoint: '/api/data/payment-scheme', description: 'Judul & catatan umum skema termin pembayaran' },
  { table: 'tahap_skema_pembayaran', group: 'Publik', endpoint: '/api/data/payment-scheme', description: 'Tahapan persentase DP & pelunasan proyek' },
  { table: 'meta_palet_warna', group: 'Publik', endpoint: '/api/data/colors', description: 'Versi skema & catatan palet warna HPL/Duco' },
  { table: 'palet_warna', group: 'Publik', endpoint: '/api/data/colors', description: 'Daftar kode & hex pilihan warna' },
  { table: 'transparansi_penyimpanan', group: 'Publik', endpoint: '/api/data/storage-transparency', description: 'Daftar transparansi cookie & penyimpanan lokal' },
  { table: 'proyek', group: 'Operasional', endpoint: '/api/data/projects', description: 'Proyek berjalan & selesai milik workshop' },
  { table: 'produk_proyek', group: 'Operasional', endpoint: '/api/data/projects', description: 'Rincian item produk dalam setiap proyek' },
  { table: 'transaksi_keuangan', group: 'Operasional', endpoint: '/api/data/transactions', description: 'Catatan pemasukan & pengeluaran keuangan' },
  { table: 'invoice_proyek', group: 'Operasional', endpoint: '/api/data/invoices', description: 'Faktur / invoice tagihan proyek & termin' },
  { table: 'pembayaran_invoice', group: 'Operasional', endpoint: '/api/data/invoices', description: 'Riwayat pembayaran cicilan/termin invoice' },
  { table: 'kontrak_tukang', group: 'Dokumen', endpoint: '/api/data/artisan-contracts', description: 'Kontrak kerja tukang & mandor workshop' },
  { table: 'surat_penawaran', group: 'Dokumen', endpoint: '/api/data/quotations', description: 'Surat penawaran harga resmi klien' },
  { table: 'surat_perintah_kerja', group: 'Dokumen', endpoint: '/api/data/work-orders', description: 'Surat Perintah Kerja (SPK) produksi' },
  { table: 'surat_jalan', group: 'Dokumen', endpoint: '/api/data/delivery-orders', description: 'Surat Jalan pengiriman barang workshop' },
  { table: 'surat_perjanjian_kerja', group: 'Dokumen', endpoint: '/api/data/agreements', description: 'Surat Perjanjian Kerja (SPK) resmi dengan klien' },
  { table: 'berita_acara_serah_terima', group: 'Dokumen', endpoint: '/api/data/handover-certificates', description: 'Berita Acara Serah Terima (BAST) pekerjaan' },
  { table: 'trafik_harian_analitik', group: 'Analitik', endpoint: '/api/data/analytics', description: 'Metrik pengunjung & aksi katalog harian' },
  { table: 'arsip_bulanan_analitik', group: 'Analitik', endpoint: '/api/data/analytics', description: 'Rekap arsip bulanan trafik & minat pesanan' },
  { table: 'sesi_aktif_analitik', group: 'Analitik', endpoint: '/api/data/analytics/track', description: 'Sesi pengunjung aktif & deduplikasi unik harian (hash SHA-256)' },
  { table: 'meta_rute_analitik', group: 'Analitik', endpoint: '/api/data/bootstrap', description: 'Label & warna kategori rute analitik' },
  { table: 'pengguna_admin', group: 'Autentikasi', endpoint: '/api/data/admin-users', description: 'Akun admin, staf, hak akses RBAC, & hash sandi' },
  { table: 'sinkronisasi_versi', group: 'Sistem', endpoint: '/api/data/sync-state', description: 'Pelacakan versi revisi sinkronisasi realtime per modul' },
  { table: 'migrasi_skema', group: 'Sistem', endpoint: '/api/health', description: 'Riwayat versi skema database Cloudflare D1' },
];

const SAFE_SQL_IDENTIFIER_RE = /^[a-zA-Z0-9_]+$/;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function inspectDatabaseTables(db) {
  const existingSet = new Set();
  try {
    const masterRes = await db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name ASC"
      )
      .all();
    for (const row of masterRes?.results || []) {
      const name = String(row?.name || '').trim();
      if (name && SAFE_SQL_IDENTIFIER_RE.test(name)) {
        existingSet.add(name);
      }
    }
  } catch {
    // Fall back to direct per-table counts below
  }

  const catalogByName = new Map(DATABASE_TABLE_CATALOG.map((item) => [item.table, item]));
  const orderedNames = [...DATABASE_TABLE_CATALOG.map((item) => item.table)];
  for (const discovered of existingSet) {
    if (!catalogByName.has(discovered)) {
      orderedNames.push(discovered);
    }
  }

  const inspected = await Promise.all(
    orderedNames.map(async (tableName) => {
      const meta = catalogByName.get(tableName) || {
        table: tableName,
        group: 'Ekstra',
        endpoint: '/api/data',
        description: 'Tabel tambahan terdeteksi pada database D1',
      };
      let exists = existingSet.size === 0 ? true : existingSet.has(tableName);
      let rowCount = 0;
      let statusLabel = exists ? 'Siap' : 'Belum Dibuat';

      if (exists && SAFE_SQL_IDENTIFIER_RE.test(tableName)) {
        try {
          const countRow = await db.prepare(`SELECT COUNT(*) AS total FROM "${tableName}"`).first();
          rowCount = Math.max(0, Number(countRow?.total ?? 0));
          exists = true;
          statusLabel = 'Siap';
        } catch {
          exists = false;
          rowCount = 0;
          statusLabel = 'Belum Dibuat';
        }
      }

      return {
        table: meta.table,
        group: meta.group,
        endpoint: meta.endpoint,
        description: meta.description,
        exists,
        rowCount,
        statusLabel,
      };
    })
  );

  return inspected;
}

function renderWorkerStatusHtmlPage({ health, tables, allowedOrigins, generatedAt }) {
  const availableTables = tables.filter((t) => t.exists);
  const totalRows = availableTables.reduce((acc, item) => acc + Number(item.rowCount || 0), 0);
  const groupSummary = ['Publik', 'Operasional', 'Dokumen', 'Analitik', 'Autentikasi', 'Sistem', 'Ekstra']
    .map((groupName) => {
      const items = tables.filter((t) => t.group === groupName);
      return {
        groupName,
        count: items.length,
        ready: items.filter((t) => t.exists).length,
        rows: items.reduce((acc, item) => acc + Number(item.rowCount || 0), 0),
      };
    })
    .filter((entry) => entry.count > 0);

  const tableRowsHtml = tables
    .map((item, idx) => {
      const badgeClass = item.exists ? 'badge-ok' : 'badge-warn';
      const groupSlug = item.group.toLowerCase();
      return `<tr>
        <td class="num">${idx + 1}</td>
        <td><code class="tbl-name">${escapeHtml(item.table)}</code><div class="tbl-desc">${escapeHtml(item.description)}</div></td>
        <td><span class="group-pill group-${escapeHtml(groupSlug)}">${escapeHtml(item.group)}</span></td>
        <td><a class="ep-link" href="${escapeHtml(item.endpoint)}">${escapeHtml(item.endpoint)}</a></td>
        <td class="num"><strong>${item.exists ? Number(item.rowCount).toLocaleString('id-ID') : '-'}</strong></td>
        <td><span class="badge ${badgeClass}">${escapeHtml(item.statusLabel)}</span></td>
      </tr>`;
    })
    .join('');

  const groupCardsHtml = groupSummary
    .map(
      (g) => `<div class="mini-stat">
        <div class="mini-label">${escapeHtml(g.groupName)}</div>
        <div class="mini-value">${g.ready}/${g.count} tabel</div>
        <div class="mini-sub">${g.rows.toLocaleString('id-ID')} baris data</div>
      </div>`
    )
    .join('');

  const originsHtml = allowedOrigins
    .map((origin) => `<span class="origin-chip">${escapeHtml(origin)}</span>`)
    .join('');

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Shansus Dzar Worker &amp; D1 SQL Status</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0f1011;
      --surface: #17181a;
      --surface-2: #1f2124;
      --border: #2c2f34;
      --text: #f3f1ed;
      --muted: #a1a6b0;
      --accent: #d4a853;
      --ok-bg: rgba(34, 197, 94, 0.14);
      --ok-text: #4ade80;
      --warn-bg: rgba(245, 158, 11, 0.14);
      --warn-text: #fbbf24;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at top right, rgba(212, 168, 83, 0.08), transparent 42%), var(--bg);
      color: var(--text);
      line-height: 1.5;
      padding: 28px 18px 48px;
    }
    .wrap { max-width: 1120px; margin: 0 auto; display: grid; gap: 18px; }
    .hero {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 22px 24px;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
    }
    .brand-kicker {
      font-size: 11px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--accent);
      font-weight: 700;
    }
    h1 { margin: 4px 0 6px; font-size: 22px; font-weight: 700; }
    .sub { margin: 0; font-size: 13px; color: var(--muted); }
    .hero-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 12px;
      border-radius: 10px;
      font-size: 12px;
      font-weight: 600;
      text-decoration: none;
      color: var(--text);
      background: var(--surface-2);
      border: 1px solid var(--border);
    }
    .btn:hover { border-color: var(--accent); color: var(--accent); }
    .btn-primary {
      background: rgba(212, 168, 83, 0.14);
      border-color: rgba(212, 168, 83, 0.4);
      color: #f6d58a;
    }
    .grid-4 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 12px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 16px 18px;
    }
    .stat-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); }
    .stat-value { margin-top: 6px; font-size: 20px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
    .stat-sub { margin-top: 4px; font-size: 12px; color: var(--muted); }
    .badge {
      display: inline-flex;
      align-items: center;
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
    }
    .badge-ok { background: var(--ok-bg); color: var(--ok-text); }
    .badge-warn { background: var(--warn-bg); color: var(--warn-text); }
    .section-title { margin: 0 0 10px; font-size: 14px; font-weight: 700; display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .mini-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
      gap: 10px;
      margin-bottom: 14px;
    }
    .mini-stat {
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 10px 12px;
    }
    .mini-label { font-size: 11px; color: var(--accent); font-weight: 600; }
    .mini-value { font-size: 15px; font-weight: 700; margin-top: 2px; }
    .mini-sub { font-size: 11px; color: var(--muted); }
    .origin-list { display: flex; flex-wrap: wrap; gap: 8px; }
    .origin-chip {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      padding: 5px 10px;
      border-radius: 8px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--text);
    }
    .table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    thead th {
      text-align: left;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      background: var(--surface-2);
      padding: 11px 14px;
      border-bottom: 1px solid var(--border);
      white-space: nowrap;
    }
    tbody td {
      padding: 10px 14px;
      border-bottom: 1px solid rgba(255,255,255,0.05);
      vertical-align: top;
    }
    tbody tr:last-child td { border-bottom: none; }
    tbody tr:hover { background: rgba(255,255,255,0.02); }
    .num { text-align: right; white-space: nowrap; }
    thead th.num { text-align: right; }
    .tbl-name {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      font-weight: 600;
      color: #f6d58a;
    }
    .tbl-desc { font-size: 12px; color: var(--muted); margin-top: 2px; }
    .ep-link {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      color: #93c5fd;
      text-decoration: none;
    }
    .ep-link:hover { text-decoration: underline; }
    .group-pill {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 600;
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--text);
    }
    .group-publik { border-color: rgba(56, 189, 248, 0.35); color: #7dd3fc; }
    .group-operasional { border-color: rgba(212, 168, 83, 0.4); color: #fcd34d; }
    .group-dokumen { border-color: rgba(167, 139, 250, 0.35); color: #c4b5fd; }
    .group-analitik { border-color: rgba(52, 211, 153, 0.35); color: #6ee7b7; }
    .group-autentikasi { border-color: rgba(251, 113, 133, 0.35); color: #fda4af; }
    .footer { font-size: 12px; color: var(--muted); text-align: center; margin-top: 4px; }
  </style>
</head>
<body>
  <main class="wrap">
    <section class="hero">
      <div>
        <div class="brand-kicker">Shansus Dzar Indonesia — Cloudflare Worker &amp; D1 Gateway</div>
        <h1>Status Server SQL &amp; Inventaris Tabel Database</h1>
        <p class="sub">Database <strong>${escapeHtml(health.database)}</strong> • Binding <code>${escapeHtml(health.binding)}</code> • Skema SQL v${escapeHtml(health.schemaVersion)} • Diperbarui ${escapeHtml(generatedAt)}</p>
      </div>
      <div class="hero-actions">
        <a class="btn btn-primary" href="/api/data/bootstrap">Bootstrap Publik JSON</a>
        <a class="btn" href="/api/health">Health JSON</a>
        <a class="btn" href="/api/data">Daftar Resource</a>
        <a class="btn" href="/?format=json">Root JSON</a>
      </div>
    </section>

    <section class="grid-4">
      <div class="card">
        <div class="stat-label">Koneksi Cloudflare D1</div>
        <div class="stat-value">
          <span class="badge ${health.d1Connected ? 'badge-ok' : 'badge-warn'}">${health.d1Connected ? 'Terhubung' : 'Terputus'}</span>
        </div>
        <div class="stat-sub">Engine: ${escapeHtml(health.sqlTarget)}</div>
      </div>
      <div class="card">
        <div class="stat-label">Tabel SQL Teridentifikasi</div>
        <div class="stat-value">${availableTables.length} / ${tables.length}</div>
        <div class="stat-sub">Total ${totalRows.toLocaleString('id-ID')} baris tersimpan</div>
      </div>
      <div class="card">
        <div class="stat-label">Konfigurasi Secret Auth</div>
        <div class="stat-value">
          <span class="badge ${health.authSecretConfigured ? 'badge-ok' : 'badge-warn'}">${health.authSecretConfigured ? 'AUTH_SECRET Aktif' : 'AUTH_SECRET Belum Diisi'}</span>
        </div>
        <div class="stat-sub">JWT HS256 &amp; Cookie Lintas Subdomain</div>
      </div>
      <div class="card">
        <div class="stat-label">Integrasi Eksternal</div>
        <div class="stat-value" style="font-size:13px; gap:6px; flex-wrap:wrap;">
          <span class="badge ${health.imagekitConfigured ? 'badge-ok' : 'badge-warn'}">ImageKit: ${health.imagekitConfigured ? 'Aktif' : 'Opsional'}</span>
          <span class="badge ${health.emailJsConfigured ? 'badge-ok' : 'badge-warn'}">EmailJS: ${health.emailJsConfigured ? 'Aktif' : 'Opsional'}</span>
        </div>
        <div class="stat-sub">CDN Gambar &amp; Layanan OTP Email</div>
      </div>
    </section>

    <section class="card">
      <h2 class="section-title">
        <span>Domain &amp; Subdomain CORS Diizinkan</span>
        <span class="sub">1 Domain Utama + 2 Subdomain + Preview</span>
      </h2>
      <div class="origin-list">${originsHtml}</div>
    </section>

    <section class="card">
      <h2 class="section-title">
        <span>Daftar Lengkap Tabel SQL D1</span>
        <span class="sub">${tables.length} tabel terpetakan</span>
      </h2>
      <div class="mini-grid">${groupCardsHtml}</div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th class="num">#</th>
              <th>Nama Tabel SQL</th>
              <th>Kategori</th>
              <th>Endpoint API</th>
              <th class="num">Jumlah Baris</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>${tableRowsHtml}</tbody>
        </table>
      </div>
    </section>

    <div class="footer">
      Endpoint aktif: <code>https://app.shansusdzar.workers.dev/</code> • Gunakan <code>/api/data/bootstrap</code> untuk sinkronisasi publik dan <code>/?format=json</code> untuk output mentah.
    </div>
  </main>
</body>
</html>`;
}

export default {
  async fetch(request, env, ctx) {
    const cors = corsHandler(request, env);
    if (cors.response) {
      return cors.response;
    }
    const corsHeaders = cors.headers;

    const db = getDb(env);
    if (!db) {
      return jsonResponse(
        {
          ok: false,
          error:
            'Binding Cloudflare D1 "data-shansusdzar" (env["data-shansusdzar"]) belum terpasang pada Worker.',
        },
        503,
        corsHeaders,
        true
      );
    }

    const url = new URL(request.url);
    const cleanPath = url.pathname.replace(/\/+$/, '') || '/';

    try {
      // Health & Root Worker Check
      if (cleanPath === '/' || cleanPath === '/api/health') {
        const ping = await db.prepare('SELECT 1 AS ok').first();
        const healthPayload = {
          ok: true,
          service: 'shansusdzar-worker',
          endpoint: 'https://app.shansusdzar.workers.dev/',
          binding: env?.[D1_BINDING_NAME] ? D1_BINDING_NAME : 'DB',
          database: 'data-shansusdzar',
          sqlTarget: 'cloudflare-d1',
          d1Connected: Boolean(ping?.ok === 1),
          authSecretConfigured: Boolean(String(env?.AUTH_SECRET || '').trim().length >= 16),
          imagekitConfigured: Boolean(String(env?.IMAGEKIT_PRIVATE_KEY || '').trim()),
          emailJsConfigured: Boolean(
            String(env?.EMAILJS_SERVICE_ID || env?.VITE_EMAILJS_SERVICE_ID || '').trim() &&
              String(env?.EMAILJS_TEMPLATE_ID || env?.VITE_EMAILJS_TEMPLATE_ID || '').trim() &&
              String(env?.EMAILJS_PUBLIC_KEY || env?.VITE_EMAILJS_PUBLIC_KEY || '').trim() &&
              String(env?.EMAILJS_PRIVATE_KEY || '').trim()
          ),
          schemaVersion: SCHEMA_VERSION,
        };

        const wantsHtmlDashboard =
          cleanPath === '/' &&
          request.method.toUpperCase() === 'GET' &&
          url.searchParams.get('format') !== 'json' &&
          (request.headers.get('Accept') || '').toLowerCase().includes('text/html');

        if (wantsHtmlDashboard) {
          await ensureSyncSchemaReady(db);
          const tables = await inspectDatabaseTables(db);
          const envOrigins = String(env?.ALLOWED_ORIGINS || '')
            .split(',')
            .map((item) => item.trim().replace(/\/+$/, ''))
            .filter(Boolean);
          const allowedOrigins = Array.from(new Set([...DEFAULT_ALLOWED_ORIGINS, ...envOrigins]));
          const html = renderWorkerStatusHtmlPage({
            health: healthPayload,
            tables,
            allowedOrigins,
            generatedAt: new Date().toISOString(),
          });
          return new Response(html, {
            status: 200,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
              ...corsHeaders,
            },
          });
        }

        return jsonResponse(healthPayload, 200, corsHeaders, true);
      }

      if (cleanPath === '/api/cdn/imagekit-auth') {
        return await handleImageKitAuth(request, env, corsHeaders);
      }

      if (cleanPath === '/api/email/send-otp') {
        return await handleEmailSendOtp(request, env, corsHeaders);
      }

      if (cleanPath.startsWith('/api/auth/')) {
        return await handleAuthRoutes(request, env, cleanPath, corsHeaders);
      }

      if (cleanPath === '/api/data') {
        return jsonResponse(
          {
            ok: true,
            service: 'shansusdzar-worker',
            sqlSchemaVersion: SCHEMA_VERSION,
            syncStateEndpoint: '/api/data/sync-state',
            bootstrapEndpoint: '/api/data/bootstrap',
            adminBootstrapEndpoint: '/api/data/admin-bootstrap',
            resources: [
              { resource: 'products', visibility: 'public', crud: true, accountFiltered: true },
              { resource: 'portfolio', visibility: 'public', crud: true, accountFiltered: true },
              { resource: 'news', visibility: 'public', crud: true, accountFiltered: true },
              { resource: 'materials', visibility: 'public', crud: true, accountFiltered: true },
              { resource: 'faqs', visibility: 'public', crud: true, accountFiltered: true },
              { resource: 'payment-scheme', visibility: 'public', crud: true },
              { resource: 'colors', visibility: 'public', crud: true },
              { resource: 'business', visibility: 'public', crud: true },
              { resource: 'storage-transparency', visibility: 'public', crud: true },
              { resource: 'projects', visibility: 'private', crud: true, accountFiltered: true },
              { resource: 'transactions', visibility: 'private', crud: true, accountFiltered: true },
              { resource: 'artisan-contracts', visibility: 'private', crud: true, accountFiltered: true },
              { resource: 'invoices', visibility: 'private', crud: true, accountFiltered: true },
              { resource: 'quotations', visibility: 'private', crud: true, accountFiltered: true },
              { resource: 'work-orders', visibility: 'private', crud: true, accountFiltered: true },
              { resource: 'delivery-orders', visibility: 'private', crud: true, accountFiltered: true },
              { resource: 'agreements', visibility: 'private', crud: true, accountFiltered: true },
              { resource: 'handover-certificates', visibility: 'private', crud: true, accountFiltered: true },
              { resource: 'analytics', visibility: 'private', crud: true },
              { resource: 'admin-users', visibility: 'private', crud: true },
            ],
          },
          200,
          corsHeaders
        );
      }

      if (!cleanPath.startsWith('/api/data/')) {
        return jsonResponse({ ok: false, error: 'Endpoint Worker tidak ditemukan.' }, 404, corsHeaders, true);
      }

      await ensureSyncSchemaReady(db);

      const subPath = cleanPath.slice('/api/data/'.length);
      const segments = subPath.split('/').filter(Boolean);
      const resource = (segments[0] || '').toLowerCase();
      const itemKey = segments.length >= 2 ? segments[1] : null;

      if (segments.length > 2) {
        return jsonResponse({ ok: false, error: 'Rute API data tidak valid.' }, 404, corsHeaders, true);
      }

      if (resource === 'sync-state' && !itemKey) {
        return await handleSyncState(request, env, corsHeaders);
      }

      if (resource === 'bootstrap' && !itemKey) {
        if (request.method.toUpperCase() !== 'GET' && request.method.toUpperCase() !== 'HEAD') {
          return jsonResponse({ ok: false, error: 'Metode tidak didukung untuk bootstrap.' }, 405, corsHeaders, true);
        }
        return await handleBootstrap(request, env, url, corsHeaders, ctx);
      }

      if (resource === 'admin-bootstrap' && !itemKey) {
        if (request.method.toUpperCase() !== 'GET' && request.method.toUpperCase() !== 'HEAD') {
          return jsonResponse({ ok: false, error: 'Metode tidak didukung untuk admin-bootstrap.' }, 405, corsHeaders, true);
        }
        return await handleAdminBootstrap(request, env, url, corsHeaders);
      }

      switch (resource) {
        case 'products':
          return await handleProductsCrud(request, env, itemKey, url, corsHeaders, ctx);
        case 'portfolio':
          return await handlePortfolioCrud(request, env, itemKey, url, corsHeaders, ctx);
        case 'news':
          return await handleNewsCrud(request, env, itemKey, url, corsHeaders, ctx);
        case 'materials':
          return await handleMaterialsCrud(request, env, itemKey, url, corsHeaders, ctx);
        case 'faqs':
          return await handleFaqsCrud(request, env, itemKey, url, corsHeaders, ctx);
        case 'payment-scheme':
          return await handlePaymentSchemeCrud(request, env, itemKey, url, corsHeaders, ctx);
        case 'colors':
          return await handleColorsCrud(request, env, itemKey, url, corsHeaders, ctx);
        case 'business':
          return await handleBusinessCrud(request, env, url, corsHeaders, ctx);
        case 'storage-transparency':
          return await handleStorageTransparencyCrud(request, env, itemKey, url, corsHeaders, ctx);
        case 'projects':
          return await handleProjectsCrud(request, env, itemKey, url, corsHeaders);
        case 'transactions':
          return await handleTransactionsCrud(request, env, itemKey, url, corsHeaders);
        case 'artisan-contracts':
          return await handleArtisanContractsCrud(request, env, itemKey, url, corsHeaders);
        case 'invoices':
          return await handleInvoicesCrud(request, env, itemKey, url, corsHeaders);
        case 'quotations':
        case 'work-orders':
        case 'delivery-orders':
        case 'agreements':
        case 'handover-certificates':
          return await handleDocumentTableCrud(request, env, resource, itemKey, url, corsHeaders);
        case 'analytics':
          if (itemKey === 'track') {
            return await handleAnalyticsTrack(request, env, corsHeaders);
          }
          if (itemKey) {
            return jsonResponse({ ok: false, error: 'Sub-rute analitik tidak dikenal.' }, 404, corsHeaders, true);
          }
          return await handleAnalyticsCrud(request, env, corsHeaders);
        case 'admin-users':
          return await handleAdminUsersCrud(request, env, itemKey, corsHeaders);
        default:
          return jsonResponse({ ok: false, error: 'Resource data tidak dikenal.' }, 404, corsHeaders, true);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server D1.';
      if (/UNIQUE constraint failed/i.test(msg)) {
        return jsonResponse(
          { ok: false, error: 'Data duplikat melanggar batasan unik SQL.', detail: msg },
          409,
          corsHeaders,
          true
        );
      }
      if (/CHECK constraint failed|NOT NULL constraint failed/i.test(msg)) {
        return jsonResponse(
          { ok: false, error: 'Format atau kelengkapan kolom data tidak valid.', detail: msg },
          400,
          corsHeaders,
          true
        );
      }
      return jsonResponse({ ok: false, error: 'Kesalahan internal Worker D1.' }, 500, corsHeaders, true);
    }
  },
};
