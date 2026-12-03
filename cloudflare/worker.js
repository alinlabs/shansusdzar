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
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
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
// JSON & Utility Helpers
// ---------------------------------------------------------------------------

function jsonResponse(payload, status = 200, corsHeaders = {}, isPrivate = false, extraHeaders = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': isPrivate ? 'no-store' : 'public, max-age=30, stale-while-revalidate=120',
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

async function handleProductsCrud(request, env, itemKey, url, corsHeaders) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const target = decodeURIComponent(itemKey).trim().toLowerCase();
      const row = await getDb(env).prepare(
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
    const [res, metaRow] = await Promise.all([
      getDb(env).prepare(`SELECT * FROM produk ${whereSql} ORDER BY sort_order ASC, id ASC`)
        .bind(...bindings)
        .all(),
      getDb(env).prepare('SELECT * FROM meta_katalog WHERE id = ? LIMIT 1').bind('default').first(),
    ]);

    return jsonResponse(
      {
        ok: true,
        resource: 'products',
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
      corsHeaders
    );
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
    const countRow = await getDb(env).prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM produk').first();
    const sortOrder = Number.isFinite(Number(body.sortOrder))
      ? Number(body.sortOrder)
      : Number(countRow?.max_ord || 0) + 1;

    await getDb(env).prepare(
      `INSERT INTO produk (
        id, slug, nama, kategori, deskripsi_singkat, gambar_sampul, model_3d,
        media_json, pilihan_warna_json, referensi_ukuran_json, meter_lari,
        promo, customisasi_json, include_json, harga_json, sort_order, created_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        slug,
        String(body.nama).trim(),
        String(body.kategori || 'Lainnya').trim(),
        String(body.deskripsiSingkat || '').trim(),
        String(body.gambarSampul || '').trim(),
        String(body['3d'] || body.model3d || '').trim(),
        JSON.stringify(body.media ?? []),
        JSON.stringify(body.pilihanWarna ?? []),
        JSON.stringify(body.referensiUkuran ?? []),
        body.meterLari ? 1 : 0,
        String(body.promo || ''),
        JSON.stringify(body.customisasi ?? []),
        JSON.stringify(body.include ?? []),
        body.harga ? JSON.stringify(body.harga) : null,
        sortOrder,
        guard.user.id
      )
      .run();

    const created = await getDb(env).prepare('SELECT * FROM produk WHERE id = ? LIMIT 1').bind(id).first();
    return jsonResponse({ ok: true, item: hydrateProductRow(created) }, 201, corsHeaders, true);
  }

  if (!itemKey) {
    return jsonResponse({ ok: false, error: 'ID atau slug produk diperlukan.' }, 400, corsHeaders, true);
  }
  const target = decodeURIComponent(itemKey).trim().toLowerCase();
  const existing = await getDb(env).prepare(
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
    const merged = { ...hydrateProductRow(existing), ...body };
    const nextSlug = String(body.slug || merged.slug || slugifyText(merged.nama) || existing.id).trim();
    await getDb(env).prepare(
      `UPDATE produk SET
        slug = ?, nama = ?, kategori = ?, deskripsi_singkat = ?, gambar_sampul = ?,
        model_3d = ?, media_json = ?, pilihan_warna_json = ?, referensi_ukuran_json = ?,
        meter_lari = ?, promo = ?, customisasi_json = ?, include_json = ?, harga_json = ?
      WHERE id = ?`
    )
      .bind(
        nextSlug,
        String(merged.nama || '').trim(),
        String(merged.kategori || '').trim(),
        String(merged.deskripsiSingkat || '').trim(),
        String(merged.gambarSampul || '').trim(),
        String(merged['3d'] || body.model3d || '').trim(),
        JSON.stringify(merged.media ?? []),
        JSON.stringify(merged.pilihanWarna ?? []),
        JSON.stringify(merged.referensiUkuran ?? []),
        merged.meterLari ? 1 : 0,
        String(merged.promo || ''),
        JSON.stringify(merged.customisasi ?? []),
        JSON.stringify(merged.include ?? []),
        merged.harga ? JSON.stringify(merged.harga) : null,
        existing.id
      )
      .run();

    const updated = await getDb(env).prepare('SELECT * FROM produk WHERE id = ? LIMIT 1')
      .bind(existing.id)
      .first();
    return jsonResponse({ ok: true, item: hydrateProductRow(updated) }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await getDb(env).batch([
      getDb(env).prepare('UPDATE portofolio_proyek SET produk_id = NULL WHERE produk_id = ?').bind(existing.id),
      getDb(env).prepare('UPDATE produk_proyek SET product_id = NULL WHERE product_id = ?').bind(existing.id),
      getDb(env).prepare('DELETE FROM produk WHERE id = ?').bind(existing.id),
    ]);
    return jsonResponse({ ok: true, deletedId: existing.id }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handlePortfolioCrud(request, env, itemKey, url, corsHeaders) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const target = decodeURIComponent(itemKey).trim().toLowerCase();
      const row = await getDb(env).prepare(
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
    const clauses = [];
    const bindings = [];
    if (filterResult.userId) {
      clauses.push('created_by_user_id = ?');
      bindings.push(filterResult.userId);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await getDb(env).prepare(
      `SELECT * FROM portofolio_proyek ${whereSql} ORDER BY sort_order ASC, id ASC`
    )
      .bind(...bindings)
      .all();
    return jsonResponse(
      { ok: true, resource: 'portfolio', data: (res.results || []).map(hydratePortfolioRow) },
      200,
      corsHeaders
    );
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
    const countRow = await getDb(env).prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM portofolio_proyek').first();
    const sortOrder = Number(countRow?.max_ord || 0) + 1;
    const requestedProductId = body.produkId ? String(body.produkId).trim() : '';
    const validProductRow = requestedProductId
      ? await getDb(env).prepare('SELECT id FROM produk WHERE id = ? LIMIT 1').bind(requestedProductId).first()
      : null;

    await getDb(env).prepare(
      `INSERT INTO portofolio_proyek (
        id, produk_id, slug, judul, kategori, cakupan, lokasi, tahun, durasi,
        dimensi_json, referensi_harga, catatan_material, catatan_finishing,
        material_digunakan_json, deskripsi, tantangan, solusi, gambar_utama,
        galeri_gambar_json, teks_alt, tampil_di_beranda, ulasan_json, sort_order, created_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        validProductRow?.id || null,
        slug,
        String(body.judul).trim(),
        String(body.kategori || 'Interior').trim(),
        String(body.cakupan || '').trim(),
        String(body.lokasi || '').trim(),
        String(body.tahun || new Date().getFullYear()).trim(),
        String(body.durasi || '').trim(),
        JSON.stringify(body.dimensi || []),
        body.referensiHarga !== undefined && body.referensiHarga !== null ? Number(body.referensiHarga) : null,
        String(body.catatanMaterial || ''),
        String(body.catatanFinishing || ''),
        JSON.stringify(body.materialDigunakan || []),
        String(body.deskripsi || ''),
        String(body.tantangan || ''),
        String(body.solusi || ''),
        String(body.gambarUtama || ''),
        JSON.stringify(body.galeriGambar || []),
        String(body.teksAlt || body.judul),
        body.tampilDiBeranda ? 1 : 0,
        body.ulasan ? JSON.stringify(body.ulasan) : null,
        sortOrder,
        guard.user.id
      )
      .run();

    const created = await getDb(env).prepare('SELECT * FROM portofolio_proyek WHERE id = ? LIMIT 1')
      .bind(id)
      .first();
    return jsonResponse({ ok: true, item: hydratePortfolioRow(created) }, 201, corsHeaders, true);
  }

  if (!itemKey) {
    return jsonResponse({ ok: false, error: 'ID portofolio diperlukan.' }, 400, corsHeaders, true);
  }
  const target = decodeURIComponent(itemKey).trim().toLowerCase();
  const existing = await getDb(env).prepare(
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
    const merged = { ...hydratePortfolioRow(existing), ...body };
    const nextSlug = String(body.slug || merged.slug || slugifyText(merged.judul) || existing.id).trim();
    const requestedProductId = merged.produkId ? String(merged.produkId).trim() : '';
    const validProductRow = requestedProductId
      ? await getDb(env).prepare('SELECT id FROM produk WHERE id = ? LIMIT 1').bind(requestedProductId).first()
      : null;
    await getDb(env).prepare(
      `UPDATE portofolio_proyek SET
        produk_id = ?, slug = ?, judul = ?, kategori = ?, cakupan = ?, lokasi = ?,
        tahun = ?, durasi = ?, dimensi_json = ?, referensi_harga = ?, catatan_material = ?,
        catatan_finishing = ?, material_digunakan_json = ?, deskripsi = ?, tantangan = ?,
        solusi = ?, gambar_utama = ?, galeri_gambar_json = ?, teks_alt = ?,
        tampil_di_beranda = ?, ulasan_json = ?
      WHERE id = ?`
    )
      .bind(
        validProductRow?.id || null,
        nextSlug,
        String(merged.judul || '').trim(),
        String(merged.kategori || '').trim(),
        String(merged.cakupan || '').trim(),
        String(merged.lokasi || '').trim(),
        String(merged.tahun || '').trim(),
        String(merged.durasi || '').trim(),
        JSON.stringify(merged.dimensi || []),
        merged.referensiHarga !== undefined && merged.referensiHarga !== null ? Number(merged.referensiHarga) : null,
        String(merged.catatanMaterial || ''),
        String(merged.catatanFinishing || ''),
        JSON.stringify(merged.materialDigunakan || []),
        String(merged.deskripsi || ''),
        String(merged.tantangan || ''),
        String(merged.solusi || ''),
        String(merged.gambarUtama || ''),
        JSON.stringify(merged.galeriGambar || []),
        String(merged.teksAlt || ''),
        merged.tampilDiBeranda ? 1 : 0,
        merged.ulasan ? JSON.stringify(merged.ulasan) : null,
        existing.id
      )
      .run();
    const updated = await getDb(env).prepare('SELECT * FROM portofolio_proyek WHERE id = ? LIMIT 1')
      .bind(existing.id)
      .first();
    return jsonResponse({ ok: true, item: hydratePortfolioRow(updated) }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await getDb(env).prepare('DELETE FROM portofolio_proyek WHERE id = ?').bind(existing.id).run();
    return jsonResponse({ ok: true, deletedId: existing.id }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleNewsCrud(request, env, itemKey, url, corsHeaders) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const target = decodeURIComponent(itemKey).trim().toLowerCase();
      const row = await getDb(env).prepare(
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
    const clauses = [];
    const bindings = [];
    if (filterResult.userId) {
      clauses.push('created_by_user_id = ?');
      bindings.push(filterResult.userId);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await getDb(env).prepare(
      `SELECT * FROM artikel_berita ${whereSql} ORDER BY tanggal_terbit DESC, id ASC`
    )
      .bind(...bindings)
      .all();
    return jsonResponse(
      { ok: true, resource: 'news', data: (res.results || []).map(hydrateNewsRow) },
      200,
      corsHeaders
    );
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
    await getDb(env).prepare(
      `INSERT INTO artikel_berita (
        id, slug, judul, kategori, ringkasan, isi_json, gambar_sampul,
        teks_alt_sampul, tanggal_terbit, judul_seo, deskripsi_seo, kata_kunci_seo_json,
        unggulan, created_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        slug,
        String(body.judul).trim(),
        String(body.kategori || 'Tips Interior').trim(),
        String(body.ringkasan || ''),
        JSON.stringify(body.isi || []),
        String(body.gambarSampul || ''),
        String(body.teksAltSampul || body.judul),
        String(body.tanggalTerbit || new Date().toISOString().slice(0, 10)),
        String(body.judulSeo || body.judul),
        String(body.deskripsiSeo || body.ringkasan || ''),
        JSON.stringify(body.kataKunciSeo || []),
        body.unggulan ? 1 : 0,
        guard.user.id
      )
      .run();
    const created = await getDb(env).prepare('SELECT * FROM artikel_berita WHERE id = ? LIMIT 1').bind(id).first();
    return jsonResponse({ ok: true, item: hydrateNewsRow(created) }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID berita diperlukan.' }, 400, corsHeaders, true);
  const target = decodeURIComponent(itemKey).trim().toLowerCase();
  const existing = await getDb(env).prepare(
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
    const merged = { ...hydrateNewsRow(existing), ...body };
    const nextSlug = String(body.slug || merged.slug || slugifyText(merged.judul) || existing.id).trim();
    await getDb(env).prepare(
      `UPDATE artikel_berita SET
        slug = ?, judul = ?, kategori = ?, ringkasan = ?, isi_json = ?, gambar_sampul = ?,
        teks_alt_sampul = ?, tanggal_terbit = ?, judul_seo = ?, deskripsi_seo = ?,
        kata_kunci_seo_json = ?, unggulan = ?
      WHERE id = ?`
    )
      .bind(
        nextSlug,
        String(merged.judul || '').trim(),
        String(merged.kategori || '').trim(),
        String(merged.ringkasan || ''),
        JSON.stringify(merged.isi || []),
        String(merged.gambarSampul || ''),
        String(merged.teksAltSampul || ''),
        String(merged.tanggalTerbit || ''),
        String(merged.judulSeo || ''),
        String(merged.deskripsiSeo || ''),
        JSON.stringify(merged.kataKunciSeo || []),
        merged.unggulan ? 1 : 0,
        existing.id
      )
      .run();
    const updated = await getDb(env).prepare('SELECT * FROM artikel_berita WHERE id = ? LIMIT 1')
      .bind(existing.id)
      .first();
    return jsonResponse({ ok: true, item: hydrateNewsRow(updated) }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await getDb(env).prepare('DELETE FROM artikel_berita WHERE id = ?').bind(existing.id).run();
    return jsonResponse({ ok: true, deletedId: existing.id }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleMaterialsCrud(request, env, itemKey, url, corsHeaders) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const target = decodeURIComponent(itemKey).trim().toLowerCase();
      const row = await getDb(env).prepare('SELECT * FROM spesifikasi_material WHERE LOWER(id) = ? LIMIT 1')
        .bind(target)
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Material tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'materials', item: hydrateMaterialRow(row) }, 200, corsHeaders);
    }
    const filterResult = await resolvePublicAccountFilter(request, env, url);
    if (!filterResult.ok) {
      return jsonResponse({ ok: false, error: filterResult.error }, filterResult.status, corsHeaders, true);
    }
    const clauses = [];
    const bindings = [];
    if (filterResult.userId) {
      clauses.push('created_by_user_id = ?');
      bindings.push(filterResult.userId);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await getDb(env).prepare(
      `SELECT * FROM spesifikasi_material ${whereSql} ORDER BY sort_order ASC, id ASC`
    )
      .bind(...bindings)
      .all();
    return jsonResponse(
      { ok: true, resource: 'materials', data: (res.results || []).map(hydrateMaterialRow) },
      200,
      corsHeaders
    );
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
    const countRow = await getDb(env).prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM spesifikasi_material').first();
    await getDb(env).prepare(
      `INSERT INTO spesifikasi_material (
        id, nama, kategori, ketahanan_lembap, peringkat_keawetan, keterjangkauan,
        terbuat_dari, kelebihan_json, gambar_referensi, cocok_untuk_json,
        ringkasan, tips_perawatan, sort_order, created_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        String(body.nama).trim(),
        kategori,
        Number(body.ketahananLembap ?? 80),
        Number(body.peringkatKeawetan ?? 80),
        Number(body.keterjangkauan ?? 80),
        String(body.terbuatDari || ''),
        JSON.stringify(body.kelebihan || []),
        String(body.gambarReferensi || ''),
        JSON.stringify(body.cocokUntuk || []),
        String(body.ringkasan || ''),
        String(body.tipsPerawatan || ''),
        Number(countRow?.max_ord || 0) + 1,
        guard.user.id
      )
      .run();
    const created = await getDb(env).prepare('SELECT * FROM spesifikasi_material WHERE id = ? LIMIT 1').bind(id).first();
    return jsonResponse({ ok: true, item: hydrateMaterialRow(created) }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID material diperlukan.' }, 400, corsHeaders, true);
  const existing = await getDb(env).prepare('SELECT * FROM spesifikasi_material WHERE LOWER(id) = ? LIMIT 1')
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
    const merged = { ...hydrateMaterialRow(existing), ...body };
    const kategori = merged.kategori === 'finishing' ? 'finishing' : 'papan';
    await getDb(env).prepare(
      `UPDATE spesifikasi_material SET
        nama = ?, kategori = ?, ketahanan_lembap = ?, peringkat_keawetan = ?,
        keterjangkauan = ?, terbuat_dari = ?, kelebihan_json = ?, gambar_referensi = ?,
        cocok_untuk_json = ?, ringkasan = ?, tips_perawatan = ?
      WHERE id = ?`
    )
      .bind(
        String(merged.nama || '').trim(),
        kategori,
        Number(merged.ketahananLembap ?? 80),
        Number(merged.peringkatKeawetan ?? 80),
        Number(merged.keterjangkauan ?? 80),
        String(merged.terbuatDari || ''),
        JSON.stringify(merged.kelebihan || []),
        String(merged.gambarReferensi || ''),
        JSON.stringify(merged.cocokUntuk || []),
        String(merged.ringkasan || ''),
        String(merged.tipsPerawatan || ''),
        existing.id
      )
      .run();
    const updated = await getDb(env).prepare('SELECT * FROM spesifikasi_material WHERE id = ? LIMIT 1')
      .bind(existing.id)
      .first();
    return jsonResponse({ ok: true, item: hydrateMaterialRow(updated) }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await getDb(env).prepare('DELETE FROM spesifikasi_material WHERE id = ?').bind(existing.id).run();
    return jsonResponse({ ok: true, deletedId: existing.id }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleFaqsCrud(request, env, itemKey, url, corsHeaders) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await getDb(env).prepare('SELECT * FROM daftar_faq WHERE LOWER(id) = ? LIMIT 1')
        .bind(decodeURIComponent(itemKey).trim().toLowerCase())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'FAQ tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'faqs', item: hydrateFaqRow(row) }, 200, corsHeaders);
    }
    const filterResult = await resolvePublicAccountFilter(request, env, url);
    if (!filterResult.ok) {
      return jsonResponse({ ok: false, error: filterResult.error }, filterResult.status, corsHeaders, true);
    }
    const clauses = [];
    const bindings = [];
    if (filterResult.userId) {
      clauses.push('created_by_user_id = ?');
      bindings.push(filterResult.userId);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await getDb(env).prepare(`SELECT * FROM daftar_faq ${whereSql} ORDER BY urutan ASC, id ASC`)
      .bind(...bindings)
      .all();
    return jsonResponse({ ok: true, resource: 'faqs', data: (res.results || []).map(hydrateFaqRow) }, 200, corsHeaders);
  }

  const guard = await requireAdminPermission(request, env, 'faq', 'editor');
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.pertanyaan || '').trim()) {
      return jsonResponse({ ok: false, error: 'Pertanyaan FAQ wajib diisi.' }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId('faq');
    const countRow = await getDb(env).prepare('SELECT COALESCE(MAX(urutan), 0) AS max_ord FROM daftar_faq').first();
    await getDb(env).prepare(
      'INSERT INTO daftar_faq (id, kategori, pertanyaan, jawaban, urutan, terbit, created_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
      .bind(
        id,
        String(body.kategori || 'Umum').trim(),
        String(body.pertanyaan).trim(),
        String(body.jawaban || '').trim(),
        Number.isFinite(Number(body.urutan)) ? Number(body.urutan) : Number(countRow?.max_ord || 0) + 1,
        body.terbit !== false ? 1 : 0,
        guard.user.id
      )
      .run();
    const created = await getDb(env).prepare('SELECT * FROM daftar_faq WHERE id = ? LIMIT 1').bind(id).first();
    return jsonResponse({ ok: true, item: hydrateFaqRow(created) }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID FAQ diperlukan.' }, 400, corsHeaders, true);
  const existing = await getDb(env).prepare('SELECT * FROM daftar_faq WHERE LOWER(id) = ? LIMIT 1')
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
    const merged = { ...hydrateFaqRow(existing), ...body };
    await getDb(env).prepare(
      'UPDATE daftar_faq SET kategori = ?, pertanyaan = ?, jawaban = ?, urutan = ?, terbit = ? WHERE id = ?'
    )
      .bind(
        String(merged.kategori || 'Umum').trim(),
        String(merged.pertanyaan || '').trim(),
        String(merged.jawaban || '').trim(),
        Number(merged.urutan || 1),
        merged.terbit !== false ? 1 : 0,
        existing.id
      )
      .run();
    const updated = await getDb(env).prepare('SELECT * FROM daftar_faq WHERE id = ? LIMIT 1').bind(existing.id).first();
    return jsonResponse({ ok: true, item: hydrateFaqRow(updated) }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await getDb(env).prepare('DELETE FROM daftar_faq WHERE id = ?').bind(existing.id).run();
    return jsonResponse({ ok: true, deletedId: existing.id }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handlePaymentSchemeCrud(request, env, itemKey, corsHeaders) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await getDb(env).prepare('SELECT * FROM tahap_skema_pembayaran WHERE LOWER(id) = ? LIMIT 1')
        .bind(decodeURIComponent(itemKey).trim().toLowerCase())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Termin pembayaran tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'payment-scheme', item: hydratePaymentStageRow(row) }, 200, corsHeaders);
    }
    const [meta, res] = await Promise.all([
      getDb(env).prepare('SELECT * FROM meta_skema_pembayaran WHERE id = ? LIMIT 1').bind('default').first(),
      getDb(env).prepare('SELECT * FROM tahap_skema_pembayaran ORDER BY urutan ASC, id ASC').all(),
    ]);
    const stages = (res.results || []).map(hydratePaymentStageRow);
    return jsonResponse(
      {
        ok: true,
        resource: 'payment-scheme',
        data: {
          judul: meta?.judul || 'Skema Pembayaran',
          catatan:
            meta?.catatan ||
            'Pembayaran bertahap mengikuti progres nyata pengerjaan di workshop hingga serah terima.',
          tahapan: stages,
        },
      },
      200,
      corsHeaders
    );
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
      const nowIso = new Date().toISOString();
      const stmts = [getDb(env).prepare('DELETE FROM tahap_skema_pembayaran')];
      if (!Array.isArray(body) && (body?.judul || body?.catatan)) {
        stmts.push(
          getDb(env).prepare(
            'INSERT OR REPLACE INTO meta_skema_pembayaran (id, judul, catatan, updated_at) VALUES (?, ?, ?, ?)'
          ).bind(
            'default',
            String(body.judul || 'Skema Pembayaran'),
            String(body.catatan || ''),
            nowIso
          )
        );
      }
      list.forEach((stage, idx) => {
        const id = String(stage.id || `termin-${idx + 1}`).trim();
        const tahap = String(stage.tahap || stage.nama || `Tahap ${idx + 1}`).trim();
        const nama = String(stage.nama || `Termin ${idx + 1} : ${tahap}`).trim();
        stmts.push(
          getDb(env).prepare(
            'INSERT INTO tahap_skema_pembayaran (id, urutan, nama, tahap, persentase, ketentuan) VALUES (?, ?, ?, ?, ?, ?)'
          ).bind(id, Number(stage.urutan ?? idx + 1), nama, tahap, Number(stage.persentase), String(stage.ketentuan || stage.keterangan || ''))
        );
      });
      await getDb(env).batch(stmts);
      const [meta, refreshed] = await Promise.all([
        getDb(env).prepare('SELECT * FROM meta_skema_pembayaran WHERE id = ? LIMIT 1').bind('default').first(),
        getDb(env).prepare('SELECT * FROM tahap_skema_pembayaran ORDER BY urutan ASC').all(),
      ]);
      return jsonResponse(
        {
          ok: true,
          data: {
            judul: meta?.judul || 'Skema Pembayaran',
            catatan: meta?.catatan || '',
            tahapan: (refreshed.results || []).map(hydratePaymentStageRow),
          },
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
    await getDb(env).prepare(
      'INSERT INTO tahap_skema_pembayaran (id, urutan, nama, tahap, persentase, ketentuan) VALUES (?, ?, ?, ?, ?, ?)'
    )
      .bind(
        id,
        Number(body.urutan ?? 1),
        String(body.nama || body.tahap).trim(),
        String(body.tahap || body.nama).trim(),
        Number(body.persentase ?? 0),
        String(body.ketentuan || body.keterangan || '').trim()
      )
      .run();
    const created = await getDb(env).prepare('SELECT * FROM tahap_skema_pembayaran WHERE id = ? LIMIT 1').bind(id).first();
    return jsonResponse({ ok: true, item: hydratePaymentStageRow(created) }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID termin diperlukan.' }, 400, corsHeaders, true);
  const existing = await getDb(env).prepare('SELECT * FROM tahap_skema_pembayaran WHERE LOWER(id) = ? LIMIT 1')
    .bind(decodeURIComponent(itemKey).trim().toLowerCase())
    .first();
  if (!existing) return jsonResponse({ ok: false, error: 'Termin tidak ditemukan.' }, 404, corsHeaders, true);

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const merged = { ...hydratePaymentStageRow(existing), ...body };
    await getDb(env).prepare(
      'UPDATE tahap_skema_pembayaran SET urutan = ?, nama = ?, tahap = ?, persentase = ?, ketentuan = ? WHERE id = ?'
    )
      .bind(
        Number(merged.urutan ?? 1),
        String(merged.nama || '').trim(),
        String(merged.tahap || '').trim(),
        Number(merged.persentase ?? 0),
        String(merged.ketentuan || merged.keterangan || '').trim(),
        existing.id
      )
      .run();
    const updated = await getDb(env).prepare('SELECT * FROM tahap_skema_pembayaran WHERE id = ? LIMIT 1')
      .bind(existing.id)
      .first();
    return jsonResponse({ ok: true, item: hydratePaymentStageRow(updated) }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await getDb(env).prepare('DELETE FROM tahap_skema_pembayaran WHERE id = ?').bind(existing.id).run();
    return jsonResponse({ ok: true, deletedId: existing.id }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleColorsCrud(request, env, itemKey, corsHeaders) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await getDb(env).prepare('SELECT * FROM palet_warna WHERE LOWER(id) = ? LIMIT 1')
        .bind(decodeURIComponent(itemKey).trim().toLowerCase())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Warna tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'colors', item: hydrateColorRow(row) }, 200, corsHeaders);
    }
    const res = await getDb(env).prepare('SELECT * FROM palet_warna ORDER BY sort_order ASC, id ASC').all();
    return jsonResponse(
      {
        ok: true,
        resource: 'colors',
        data: {
          standarWarna: 'Palet Warna Shansus Dzar Indonesia',
          daftarWarna: (res.results || []).map(hydrateColorRow),
        },
      },
      200,
      corsHeaders
    );
  }

  const guard = await requireAdminPermission(request, env, 'produk', 'editor');
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.nama || '').trim() || !/^#[0-9A-Fa-f]{6}$/.test(String(body.hex || '').trim())) {
      return jsonResponse({ ok: false, error: 'Nama dan kode hex (#RRGGBB) wajib valid.' }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId('clr');
    const countRow = await getDb(env).prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM palet_warna').first();
    await getDb(env).prepare(
      'INSERT INTO palet_warna (id, nama, hex, catatan_nuansa, sort_order) VALUES (?, ?, ?, ?, ?)'
    )
      .bind(id, String(body.nama).trim(), String(body.hex).trim(), String(body.catatanNuansa || ''), Number(countRow?.max_ord || 0) + 1)
      .run();
    const created = await getDb(env).prepare('SELECT * FROM palet_warna WHERE id = ? LIMIT 1').bind(id).first();
    return jsonResponse({ ok: true, item: hydrateColorRow(created) }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID warna diperlukan.' }, 400, corsHeaders, true);
  const existing = await getDb(env).prepare('SELECT * FROM palet_warna WHERE LOWER(id) = ? LIMIT 1')
    .bind(decodeURIComponent(itemKey).trim().toLowerCase())
    .first();
  if (!existing) return jsonResponse({ ok: false, error: 'Warna tidak ditemukan.' }, 404, corsHeaders, true);

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const merged = { ...hydrateColorRow(existing), ...body };
    await getDb(env).prepare('UPDATE palet_warna SET nama = ?, hex = ?, catatan_nuansa = ? WHERE id = ?')
      .bind(String(merged.nama).trim(), String(merged.hex).trim(), String(merged.catatanNuansa || ''), existing.id)
      .run();
    const updated = await getDb(env).prepare('SELECT * FROM palet_warna WHERE id = ? LIMIT 1').bind(existing.id).first();
    return jsonResponse({ ok: true, item: hydrateColorRow(updated) }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await getDb(env).prepare('DELETE FROM palet_warna WHERE id = ?').bind(existing.id).run();
    return jsonResponse({ ok: true, deletedId: existing.id }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleBusinessCrud(request, env, corsHeaders) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    const business = await fetchHydratedBusiness(getDb(env));
    if (!business) {
      return jsonResponse({ ok: false, error: 'Data profil bisnis belum tersedia.' }, 404, corsHeaders, true);
    }
    return jsonResponse({ ok: true, resource: 'business', data: business }, 200, corsHeaders);
  }

  const guard = await requireAdminPermission(request, env, 'profil-usaha', 'editor');
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method !== 'PUT' && method !== 'PATCH') {
    return jsonResponse({ ok: false, error: 'Metode tidak didukung untuk resource business.' }, 405, corsHeaders, true);
  }

  const body = await readJsonBody(request);
  if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);

  const nowIso = new Date().toISOString();
  const stmts = [];

  if (body.profilUsaha) {
    const p = body.profilUsaha;
    stmts.push(
      getDb(env).prepare(
        `INSERT OR REPLACE INTO profil_usaha (
          id, nama_merek, draf_slogan, alamat_json, whatsapp_json,
          media_sosial_json, rekening_utama_json, draf_pemilik_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        'default',
        String(p.namaMerek || 'Shansus Dzar Indonesia'),
        String(p.drafSlogan || ''),
        JSON.stringify(p.alamat || {}),
        JSON.stringify(p.whatsapp || {}),
        JSON.stringify(p.mediaSosial || {}),
        JSON.stringify(p.rekeningBank || {}),
        JSON.stringify(p.drafPemilik || {}),
        nowIso
      )
    );
    if (Array.isArray(p.daftarRekeningBank)) {
      stmts.push(getDb(env).prepare('DELETE FROM rekening_bank'));
      p.daftarRekeningBank.forEach((bank, idx) => {
        stmts.push(
          getDb(env).prepare(
            `INSERT INTO rekening_bank (
              id, business_id, nama_bank, nama_lengkap_bank, kode_bank,
              nomor_rekening, atas_nama, cabang, logo_url, aktif, sort_order
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            String(bank.id || genId('bank')),
            'default',
            String(bank.namaBank || ''),
            String(bank.namaLengkapBank || ''),
            String(bank.kodeBank || ''),
            String(bank.nomorRekening || ''),
            String(bank.atasNama || ''),
            String(bank.cabang || ''),
            String(bank.logoUrl || ''),
            bank.aktif !== false ? 1 : 0,
            idx + 1
          )
        );
      });
    }
  }

  if (body.beranda) {
    const b = body.beranda;
    stmts.push(
      getDb(env).prepare(
        `INSERT OR REPLACE INTO konten_beranda (
          id, label_hero, judul_hero, judul_hero_baris_dua, deskripsi_hero,
          deskripsi_hero_baris_dua, media_hero_json, label_portofolio, judul_portofolio,
          label_unggulan, judul_unggulan, label_proses, judul_proses, deskripsi_proses,
          label_testimoni, judul_testimoni, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        'default',
        String(b.labelHero || ''),
        String(b.judulHero || ''),
        String(b.judulHeroBarisDua || ''),
        String(b.deskripsiHero || ''),
        String(b.deskripsiHeroBarisDua || ''),
        JSON.stringify(b.mediaHero || {}),
        String(b.labelPortofolio || ''),
        String(b.judulPortofolio || ''),
        String(b.labelUnggulan || ''),
        String(b.judulUnggulan || ''),
        String(b.labelProses || ''),
        String(b.judulProses || ''),
        String(b.deskripsiProses || ''),
        String(b.labelTestimoni || ''),
        String(b.judulTestimoni || ''),
        nowIso
      )
    );
    if (Array.isArray(b.tahapanProses)) {
      stmts.push(getDb(env).prepare('DELETE FROM tahapan_proses'));
      b.tahapanProses.forEach((step, idx) => {
        stmts.push(
          getDb(env).prepare(
            'INSERT INTO tahapan_proses (id, nomor, judul, deskripsi, detail, gambar, teks_alt_gambar, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
          ).bind(
            String(step.id || genId('step')),
            String(step.nomor || String(idx + 1).padStart(2, '0')),
            String(step.judul || ''),
            String(step.deskripsi || ''),
            String(step.detail || ''),
            String(step.gambar || ''),
            String(step.teksAltGambar || ''),
            idx + 1
          )
        );
      });
    }
  }

  if (body.tentang) {
    const t = body.tentang;
    stmts.push(
      getDb(env).prepare(
        `INSERT OR REPLACE INTO konten_tentang (
          id, pengantar, gambar_workshop, teks_alt_workshop,
          daftar_paragraf_json, pernyataan_visi, daftar_misi_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        'default',
        String(t.pengantar || ''),
        String(t.gambarWorkshop || ''),
        String(t.teksAltWorkshop || ''),
        JSON.stringify(t.daftarParagraf || []),
        String(t.pernyataanVisi || ''),
        JSON.stringify(t.daftarMisi || []),
        nowIso
      )
    );
    if (Array.isArray(t.anggotaTim)) {
      stmts.push(getDb(env).prepare('DELETE FROM anggota_tim'));
      t.anggotaTim.forEach((m, idx) => {
        stmts.push(
          getDb(env).prepare(
            'INSERT INTO anggota_tim (id, nama, inisial, jabatan, foto_profil, teks_alt_foto, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
          ).bind(
            String(m.id || genId('tim')),
            String(m.nama || ''),
            String(m.inisial || ''),
            String(m.jabatan || ''),
            String(m.fotoProfil || ''),
            String(m.teksAltFoto || ''),
            idx + 1
          )
        );
      });
    }
    if (Array.isArray(t.sorotanWorkshop)) {
      stmts.push(getDb(env).prepare('DELETE FROM sorotan_workshop'));
      t.sorotanWorkshop.forEach((hl, idx) => {
        stmts.push(
          getDb(env).prepare(
            'INSERT INTO sorotan_workshop (id, nilai, label, detail, sort_order) VALUES (?, ?, ?, ?, ?)'
          ).bind(String(hl.id || genId('hl')), String(hl.nilai || ''), String(hl.label || ''), String(hl.detail || ''), idx + 1)
        );
      });
    }
  }

  if (body.operasional) {
    const op = body.operasional;
    stmts.push(
      getDb(env).prepare(
        `INSERT OR REPLACE INTO info_operasional (
          id, jam_operasional, catatan_jadwal_survei, estimasi_waktu_produksi,
          ringkasan_garansi, area_jangkauan_survei_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        'default',
        String(op.jamOperasional || ''),
        String(op.catatanJadwalSurvei || ''),
        String(op.estimasiWaktuProduksi || ''),
        String(op.ringkasanGaransi || ''),
        JSON.stringify(op.areaJangkauanSurvei || []),
        nowIso
      )
    );
  }

  if (stmts.length > 0) {
    await getDb(env).batch(stmts);
  }
  const updated = await fetchHydratedBusiness(getDb(env));
  return jsonResponse({ ok: true, data: updated }, 200, corsHeaders, true);
}

async function handleStorageTransparencyCrud(request, env, itemKey, corsHeaders) {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await getDb(env).prepare(
        'SELECT * FROM transparansi_penyimpanan WHERE LOWER(nama_kunci) = ? LIMIT 1'
      )
        .bind(decodeURIComponent(itemKey).trim().toLowerCase())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Entri transparansi tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'storage-transparency', item: hydrateStorageRow(row) }, 200, corsHeaders);
    }
    const res = await getDb(env).prepare('SELECT * FROM transparansi_penyimpanan ORDER BY sort_order ASC').all();
    return jsonResponse(
      { ok: true, resource: 'storage-transparency', data: (res.results || []).map(hydrateStorageRow) },
      200,
      corsHeaders
    );
  }

  const guard = await requireAdminPermission(request, env, 'profil-usaha', 'editor');
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'POST') {
    const body = await readJsonBody(request);
    if (!body || !String(body.namaKunci || '').trim()) {
      return jsonResponse({ ok: false, error: 'namaKunci wajib diisi.' }, 400, corsHeaders, true);
    }
    const countRow = await getDb(env).prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_ord FROM transparansi_penyimpanan').first();
    await getDb(env).prepare(
      'INSERT OR REPLACE INTO transparansi_penyimpanan (nama_kunci, tujuan, kategori, masa_simpan, sort_order) VALUES (?, ?, ?, ?, ?)'
    )
      .bind(
        String(body.namaKunci).trim(),
        String(body.tujuan || ''),
        String(body.kategori || 'Sistem'),
        String(body.masaSimpan || 'Selama aplikasi digunakan'),
        Number(countRow?.max_ord || 0) + 1
      )
      .run();
    const created = await getDb(env).prepare('SELECT * FROM transparansi_penyimpanan WHERE nama_kunci = ? LIMIT 1')
      .bind(String(body.namaKunci).trim())
      .first();
    return jsonResponse({ ok: true, item: hydrateStorageRow(created) }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'namaKunci diperlukan.' }, 400, corsHeaders, true);
  const decodedKey = decodeURIComponent(itemKey).trim();
  if (method === 'DELETE') {
    await getDb(env).prepare('DELETE FROM transparansi_penyimpanan WHERE nama_kunci = ?').bind(decodedKey).run();
    return jsonResponse({ ok: true, deletedId: decodedKey }, 200, corsHeaders, true);
  }

  if (method === 'PUT' || method === 'PATCH') {
    const body = await readJsonBody(request);
    if (!body) return jsonResponse({ ok: false, error: 'Body JSON tidak valid.' }, 400, corsHeaders, true);
    const existing = await getDb(env).prepare('SELECT * FROM transparansi_penyimpanan WHERE nama_kunci = ? LIMIT 1')
      .bind(decodedKey)
      .first();
    if (!existing) return jsonResponse({ ok: false, error: 'Entri tidak ditemukan.' }, 404, corsHeaders, true);
    const merged = { ...hydrateStorageRow(existing), ...body };
    await getDb(env).prepare(
      'UPDATE transparansi_penyimpanan SET tujuan = ?, kategori = ?, masa_simpan = ? WHERE nama_kunci = ?'
    )
      .bind(String(merged.tujuan || ''), String(merged.kategori || ''), String(merged.masaSimpan || ''), decodedKey)
      .run();
    const updated = await getDb(env).prepare('SELECT * FROM transparansi_penyimpanan WHERE nama_kunci = ? LIMIT 1')
      .bind(decodedKey)
      .first();
    return jsonResponse({ ok: true, item: hydrateStorageRow(updated) }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleProjectsCrud(request, env, itemKey, url, corsHeaders) {
  const method = request.method.toUpperCase();
  const minLevel = method === 'GET' || method === 'HEAD' ? 'view' : 'editor';
  const guard = await requireAdminPermission(request, env, 'proyek', minLevel);
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  const hydrateProjectsList = async (projectRows) => {
    if (projectRows.length === 0) return [];
    const prodRes = await getDb(env).prepare(
      'SELECT * FROM produk_proyek ORDER BY sort_order ASC, id ASC'
    ).all();
    const byProject = new Map();
    for (const pRow of prodRes.results || []) {
      const list = byProject.get(pRow.project_id) || [];
      list.push(hydrateProjectProductRow(pRow));
      byProject.set(pRow.project_id, list);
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
      const row = await getDb(env).prepare('SELECT * FROM proyek WHERE id = ? LIMIT 1')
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
    const res = await getDb(env).prepare(`SELECT * FROM proyek ${whereSql} ORDER BY dibuat_pada DESC`)
      .bind(...bindings)
      .all();
    const items = await hydrateProjectsList(res.results || []);
    return jsonResponse({ ok: true, resource: 'projects', data: items }, 200, corsHeaders, true);
  }

  const loadValidCatalogProductIds = async () => {
    const prodRes = await getDb(env).prepare('SELECT id FROM produk').all();
    return new Set((prodRes.results || []).map((row) => String(row.id || '').trim()).filter(Boolean));
  };

  const syncProjectProductsStmts = (projectId, daftarProduk, validCatalogIds) => {
    const stmts = [getDb(env).prepare('DELETE FROM produk_proyek WHERE project_id = ?').bind(projectId)];
    (Array.isArray(daftarProduk) ? daftarProduk : []).forEach((item, idx) => {
      const rawCatalogId = item.id ? String(item.id).trim() : '';
      const catalogProductId = rawCatalogId && validCatalogIds.has(rawCatalogId) ? rawCatalogId : null;
      stmts.push(
        getDb(env).prepare(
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
          String(item.namaProduk || ''),
          String(item.dimensi || ''),
          String(item.customisasi || ''),
          String(item.material || ''),
          String(item.finishing || ''),
          String(item.kodeWarna || ''),
          JSON.stringify(item.tambahan || []),
          String(item.spesifikasiMaterial || ''),
          item.spesifikasiManual ? 1 : 0,
          String(item.satuan || ''),
          Math.max(1, Number(item.jumlah || 1)),
          Math.max(0, Number(item.hargaSatuan || 0)),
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
    const validCatalogIds = await loadValidCatalogProductIds();
    const stmts = [
      getDb(env).prepare(
        `INSERT INTO proyek (
          id, nama_proyek, jenis_klien, nama_klien, penanggung_jawab_klien, jabatan_klien,
          telepon_klien, alamat_json, nilai_kontrak, tanggal_mulai, tanggal_target_selesai,
          status, dibuat_pada, tanggal_dokumen_json, detail_teknis_json, skema_pembayaran_json,
          created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        id,
        String(body.namaProyek).trim(),
        ['pribadi', 'perusahaan', 'instansi'].includes(body.jenisKlien) ? body.jenisKlien : 'pribadi',
        String(body.namaKlien || '').trim(),
        String(body.penanggungJawabKlien || ''),
        String(body.jabatanKlien || ''),
        String(body.teleponKlien || '').trim(),
        body.alamat ? JSON.stringify(body.alamat) : null,
        Math.max(0, Number(body.nilaiKontrak || 0)),
        String(body.tanggalMulai || nowIso.slice(0, 10)),
        String(body.tanggalTargetSelesai || nowIso.slice(0, 10)),
        ['Perencanaan', 'Produksi', 'Instalasi', 'Selesai'].includes(body.status)
          ? body.status
          : 'Perencanaan',
        String(body.dibuatPada || nowIso),
        body.tanggalDokumen ? JSON.stringify(body.tanggalDokumen) : null,
        body.detailTeknis ? JSON.stringify(body.detailTeknis) : null,
        body.skemaPembayaran ? JSON.stringify(body.skemaPembayaran) : null,
        guard.user.id
      ),
      ...syncProjectProductsStmts(id, body.daftarProduk, validCatalogIds),
    ];
    await getDb(env).batch(stmts);
    const created = await getDb(env).prepare('SELECT * FROM proyek WHERE id = ? LIMIT 1').bind(id).first();
    const [hydrated] = await hydrateProjectsList([created]);
    return jsonResponse({ ok: true, item: hydrated }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID proyek diperlukan.' }, 400, corsHeaders, true);
  const projectId = decodeURIComponent(itemKey).trim();
  const existing = await getDb(env).prepare('SELECT * FROM proyek WHERE id = ? LIMIT 1').bind(projectId).first();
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
    const validCatalogIds = Array.isArray(body.daftarProduk)
      ? await loadValidCatalogProductIds()
      : new Set();
    const stmts = [
      getDb(env).prepare(
        `UPDATE proyek SET
          nama_proyek = ?, jenis_klien = ?, nama_klien = ?, penanggung_jawab_klien = ?,
          jabatan_klien = ?, telepon_klien = ?, alamat_json = ?, nilai_kontrak = ?,
          tanggal_mulai = ?, tanggal_target_selesai = ?, status = ?,
          tanggal_dokumen_json = ?, detail_teknis_json = ?, skema_pembayaran_json = ?
        WHERE id = ?`
      ).bind(
        String(merged.namaProyek || '').trim(),
        ['pribadi', 'perusahaan', 'instansi'].includes(merged.jenisKlien) ? merged.jenisKlien : 'pribadi',
        String(merged.namaKlien || '').trim(),
        String(merged.penanggungJawabKlien || ''),
        String(merged.jabatanKlien || ''),
        String(merged.teleponKlien || ''),
        merged.alamat ? JSON.stringify(merged.alamat) : null,
        Math.max(0, Number(merged.nilaiKontrak || 0)),
        String(merged.tanggalMulai || ''),
        String(merged.tanggalTargetSelesai || ''),
        ['Perencanaan', 'Produksi', 'Instalasi', 'Selesai'].includes(merged.status)
          ? merged.status
          : 'Perencanaan',
        merged.tanggalDokumen ? JSON.stringify(merged.tanggalDokumen) : null,
        merged.detailTeknis ? JSON.stringify(merged.detailTeknis) : null,
        merged.skemaPembayaran ? JSON.stringify(merged.skemaPembayaran) : null,
        projectId
      ),
      ...(Array.isArray(body.daftarProduk)
        ? syncProjectProductsStmts(projectId, body.daftarProduk, validCatalogIds)
        : []),
    ];
    await getDb(env).batch(stmts);
    const updatedRow = await getDb(env).prepare('SELECT * FROM proyek WHERE id = ? LIMIT 1').bind(projectId).first();
    const [hydrated] = await hydrateProjectsList([updatedRow]);
    return jsonResponse({ ok: true, item: hydrated }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await getDb(env).batch([
      getDb(env).prepare('DELETE FROM produk_proyek WHERE project_id = ?').bind(projectId),
      getDb(env).prepare('DELETE FROM kontrak_tukang WHERE project_id = ?').bind(projectId),
      getDb(env).prepare(
        'DELETE FROM pembayaran_invoice WHERE invoice_id IN (SELECT id FROM invoice_proyek WHERE project_id = ?)'
      ).bind(projectId),
      getDb(env).prepare('DELETE FROM invoice_proyek WHERE project_id = ?').bind(projectId),
      getDb(env).prepare('DELETE FROM surat_penawaran WHERE project_id = ?').bind(projectId),
      getDb(env).prepare('DELETE FROM surat_perintah_kerja WHERE project_id = ?').bind(projectId),
      getDb(env).prepare('DELETE FROM surat_jalan WHERE project_id = ?').bind(projectId),
      getDb(env).prepare('DELETE FROM surat_perjanjian_kerja WHERE project_id = ?').bind(projectId),
      getDb(env).prepare('DELETE FROM berita_acara_serah_terima WHERE project_id = ?').bind(projectId),
      getDb(env).prepare('UPDATE transaksi_keuangan SET project_id = NULL WHERE project_id = ?').bind(projectId),
      getDb(env).prepare('DELETE FROM proyek WHERE id = ?').bind(projectId),
    ]);
    return jsonResponse({ ok: true, deletedId: projectId }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleTransactionsCrud(request, env, itemKey, url, corsHeaders) {
  const method = request.method.toUpperCase();
  const minLevel = method === 'GET' || method === 'HEAD' ? 'view' : 'editor';
  const guard = await requireAdminPermission(request, env, 'keuangan', minLevel);
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await getDb(env).prepare('SELECT * FROM transaksi_keuangan WHERE id = ? LIMIT 1')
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
    const res = await getDb(env).prepare(`SELECT * FROM transaksi_keuangan ${whereSql} ORDER BY tanggal DESC, id DESC`)
      .bind(...bindings)
      .all();
    return jsonResponse(
      { ok: true, resource: 'transactions', data: (res.results || []).map(hydrateTransactionRow) },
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
    await getDb(env).prepare(
      `INSERT INTO transaksi_keuangan (
        id, project_id, tanggal, jenis, kategori, judul, referensi_proyek,
        pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada, created_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        body.projectId || null,
        String(body.tanggal || nowIso.slice(0, 10)),
        body.jenis === 'pengeluaran' ? 'pengeluaran' : 'pemasukan',
        String(body.kategori || 'Operasional').trim(),
        String(body.judul).trim(),
        String(body.referensiProyek || ''),
        String(body.pihakTerkait || ''),
        String(body.metodePembayaran || 'Transfer Bank'),
        Math.max(0, Number(body.nominal || 0)),
        body.status === 'Tertunda' ? 'Tertunda' : 'Selesai',
        String(body.catatan || ''),
        String(body.dibuatPada || nowIso),
        guard.user.id
      )
      .run();
    const created = await getDb(env).prepare('SELECT * FROM transaksi_keuangan WHERE id = ? LIMIT 1').bind(id).first();
    return jsonResponse({ ok: true, item: hydrateTransactionRow(created) }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID transaksi diperlukan.' }, 400, corsHeaders, true);
  const txId = decodeURIComponent(itemKey).trim();
  const existing = await getDb(env).prepare('SELECT * FROM transaksi_keuangan WHERE id = ? LIMIT 1').bind(txId).first();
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
    const merged = { ...hydrateTransactionRow(existing), ...body };
    await getDb(env).prepare(
      `UPDATE transaksi_keuangan SET
        project_id = ?, tanggal = ?, jenis = ?, kategori = ?, judul = ?,
        referensi_proyek = ?, pihak_terkait = ?, metode_pembayaran = ?,
        nominal = ?, status = ?, catatan = ?
      WHERE id = ?`
    )
      .bind(
        merged.projectId || null,
        String(merged.tanggal || ''),
        merged.jenis === 'pengeluaran' ? 'pengeluaran' : 'pemasukan',
        String(merged.kategori || ''),
        String(merged.judul || ''),
        String(merged.referensiProyek || ''),
        String(merged.pihakTerkait || ''),
        String(merged.metodePembayaran || ''),
        Math.max(0, Number(merged.nominal || 0)),
        merged.status === 'Tertunda' ? 'Tertunda' : 'Selesai',
        String(merged.catatan || ''),
        txId
      )
      .run();
    const updated = await getDb(env).prepare('SELECT * FROM transaksi_keuangan WHERE id = ? LIMIT 1').bind(txId).first();
    return jsonResponse({ ok: true, item: hydrateTransactionRow(updated) }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await getDb(env).prepare('DELETE FROM transaksi_keuangan WHERE id = ?').bind(txId).run();
    return jsonResponse({ ok: true, deletedId: txId }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleArtisanContractsCrud(request, env, itemKey, url, corsHeaders) {
  const method = request.method.toUpperCase();
  const minLevel = method === 'GET' || method === 'HEAD' ? 'view' : 'editor';
  const guard = await requireAdminPermission(request, env, 'proyek', minLevel);
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await getDb(env).prepare('SELECT * FROM kontrak_tukang WHERE id = ? LIMIT 1')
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
    const res = await getDb(env).prepare(`SELECT * FROM kontrak_tukang ${whereSql} ORDER BY id DESC`)
      .bind(...bindings)
      .all();
    return jsonResponse(
      { ok: true, resource: 'artisan-contracts', data: (res.results || []).map(hydrateContractRow) },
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

    await getDb(env).prepare(
      `INSERT INTO kontrak_tukang (
        id, project_id, nomor_kontrak, tanggal_kontrak, kota_penandatanganan, status,
        nama_proyek, nama_klien, lokasi_proyek, nilai_proyek, persentase_kontrak,
        nilai_kontrak_tukang, perusahaan, nama_pemilik, jabatan_pemilik, telepon_pemilik,
        alamat_workshop, nama_perwakilan_tukang, jabatan_perwakilan_tukang,
        telepon_perwakilan_tukang, nomor_identitas_tukang, alamat_perwakilan_tukang,
        tanggal_mulai, tanggal_target_selesai, syarat_ketentuan, catatan_tambahan, created_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        body.projectId || null,
        String(body.nomorKontrak).trim(),
        String(body.tanggalKontrak || ''),
        String(body.kotaPenandatanganan || 'Purwakarta'),
        ['Draf', 'Ditandatangani', 'Aktif', 'Selesai'].includes(body.status) ? body.status : 'Draf',
        String(body.namaProyek || ''),
        String(body.namaKlien || ''),
        String(body.lokasiProyek || ''),
        nilaiProyek,
        persen,
        nilaiTukang,
        String(body.perusahaan || ''),
        String(body.namaPemilik || ''),
        String(body.jabatanPemilik || ''),
        String(body.teleponPemilik || ''),
        String(body.alamatWorkshop || ''),
        String(body.namaPerwakilanTukang || ''),
        String(body.jabatanPerwakilanTukang || ''),
        String(body.teleponPerwakilanTukang || ''),
        String(body.nomorIdentitasTukang || ''),
        String(body.alamatPerwakilanTukang || ''),
        String(body.tanggalMulai || ''),
        String(body.tanggalTargetSelesai || ''),
        String(body.syaratKetentuan || ''),
        String(body.catatanTambahan || ''),
        guard.user.id
      )
      .run();
    const created = await getDb(env).prepare('SELECT * FROM kontrak_tukang WHERE id = ? LIMIT 1').bind(id).first();
    return jsonResponse({ ok: true, item: hydrateContractRow(created) }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID kontrak tukang diperlukan.' }, 400, corsHeaders, true);
  const kcId = decodeURIComponent(itemKey).trim();
  const existing = await getDb(env).prepare('SELECT * FROM kontrak_tukang WHERE id = ? LIMIT 1').bind(kcId).first();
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
    const merged = { ...hydrateContractRow(existing), ...body };
    const nilaiProyek = Math.max(0, Number(merged.nilaiProyek || 0));
    const persen = Math.max(0, Math.min(100, Number(merged.persentaseKontrak || 0)));
    const nilaiTukang =
      body.nilaiKontrakTukang !== undefined
        ? Math.max(0, Number(body.nilaiKontrakTukang))
        : Math.round((nilaiProyek * persen) / 100);

    await getDb(env).prepare(
      `UPDATE kontrak_tukang SET
        project_id = ?, nomor_kontrak = ?, tanggal_kontrak = ?, kota_penandatanganan = ?, status = ?,
        nama_proyek = ?, nama_klien = ?, lokasi_proyek = ?, nilai_proyek = ?, persentase_kontrak = ?,
        nilai_kontrak_tukang = ?, perusahaan = ?, nama_pemilik = ?, jabatan_pemilik = ?, telepon_pemilik = ?,
        alamat_workshop = ?, nama_perwakilan_tukang = ?, jabatan_perwakilan_tukang = ?,
        telepon_perwakilan_tukang = ?, nomor_identitas_tukang = ?, alamat_perwakilan_tukang = ?,
        tanggal_mulai = ?, tanggal_target_selesai = ?, syarat_ketentuan = ?, catatan_tambahan = ?
      WHERE id = ?`
    )
      .bind(
        merged.projectId || null,
        String(merged.nomorKontrak).trim(),
        String(merged.tanggalKontrak || ''),
        String(merged.kotaPenandatanganan || 'Purwakarta'),
        ['Draf', 'Ditandatangani', 'Aktif', 'Selesai'].includes(merged.status) ? merged.status : 'Draf',
        String(merged.namaProyek || ''),
        String(merged.namaKlien || ''),
        String(merged.lokasiProyek || ''),
        nilaiProyek,
        persen,
        nilaiTukang,
        String(merged.perusahaan || ''),
        String(merged.namaPemilik || ''),
        String(merged.jabatanPemilik || ''),
        String(merged.teleponPemilik || ''),
        String(merged.alamatWorkshop || ''),
        String(merged.namaPerwakilanTukang || ''),
        String(merged.jabatanPerwakilanTukang || ''),
        String(merged.teleponPerwakilanTukang || ''),
        String(merged.nomorIdentitasTukang || ''),
        String(merged.alamatPerwakilanTukang || ''),
        String(merged.tanggalMulai || ''),
        String(merged.tanggalTargetSelesai || ''),
        String(merged.syaratKetentuan || ''),
        String(merged.catatanTambahan || ''),
        kcId
      )
      .run();
    const updated = await getDb(env).prepare('SELECT * FROM kontrak_tukang WHERE id = ? LIMIT 1').bind(kcId).first();
    return jsonResponse({ ok: true, item: hydrateContractRow(updated) }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await getDb(env).prepare('DELETE FROM kontrak_tukang WHERE id = ?').bind(kcId).run();
    return jsonResponse({ ok: true, deletedId: kcId }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleInvoicesCrud(request, env, itemKey, url, corsHeaders) {
  const method = request.method.toUpperCase();
  const minLevel = method === 'GET' || method === 'HEAD' ? 'view' : 'editor';
  const auth = await authenticateRequest(request, env);
  if (!auth.authenticated) return jsonResponse({ ok: false, error: auth.error }, auth.status, corsHeaders, true);
  if (!hasRbacPermission(auth.user, 'keuangan', minLevel) && !hasRbacPermission(auth.user, 'proyek', minLevel)) {
    return jsonResponse({ ok: false, error: 'Tidak memiliki izin akses invoice.' }, 403, corsHeaders, true);
  }

  const hydrateInvoices = async (rows) => {
    if (rows.length === 0) return [];
    const payRes = await getDb(env).prepare('SELECT * FROM pembayaran_invoice ORDER BY tanggal ASC, id ASC').all();
    const byInv = new Map();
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
      const row = await getDb(env).prepare('SELECT * FROM invoice_proyek WHERE id = ? LIMIT 1')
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
    const res = await getDb(env).prepare(`SELECT * FROM invoice_proyek ${whereSql} ORDER BY id DESC`)
      .bind(...bindings)
      .all();
    return jsonResponse({ ok: true, resource: 'invoices', data: await hydrateInvoices(res.results || []) }, 200, corsHeaders, true);
  }

  const syncPayments = (invoiceId, list) => {
    const stmts = [getDb(env).prepare('DELETE FROM pembayaran_invoice WHERE invoice_id = ?').bind(invoiceId)];
    (Array.isArray(list) ? list : []).forEach((p) => {
      stmts.push(
        getDb(env).prepare(
          'INSERT INTO pembayaran_invoice (id, invoice_id, tanggal, label, nominal, metode_pembayaran, catatan) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).bind(
          String(p.id || genId('pay')),
          invoiceId,
          String(p.tanggal || new Date().toISOString().slice(0, 10)),
          String(p.label || 'Pembayaran'),
          Math.max(0, Number(p.nominal || 0)),
          String(p.metodePembayaran || 'Transfer Bank'),
          String(p.catatan || '')
        )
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
    await getDb(env).batch([
      getDb(env).prepare(
        `INSERT INTO invoice_proyek (
          id, project_id, nomor_invoice, nama_proyek, nama_klien, lokasi,
          nilai_total_kontrak, tanggal_jatuh_tempo, status, catatan,
          rincian_item_json, persen_pajak, nominal_diskon, catatan_rekening,
          skema_pembayaran_json, tanggal_termin_json, nomor_spk_referensi,
          nomor_bast_referensi, created_by_user_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        id,
        body.projectId || null,
        String(body.nomorInvoice).trim(),
        String(body.namaProyek || ''),
        String(body.namaKlien || ''),
        String(body.lokasi || ''),
        Math.max(0, Number(body.nilaiTotalKontrak || 0)),
        String(body.tanggalJatuhTempo || ''),
        ['Menunggu DP', 'Berjalan', 'Lunas'].includes(body.status) ? body.status : 'Menunggu DP',
        String(body.catatan || ''),
        body.rincianItem ? JSON.stringify(body.rincianItem) : null,
        body.persenPajak !== undefined ? Number(body.persenPajak) : null,
        body.nominalDiskon !== undefined ? Number(body.nominalDiskon) : null,
        body.catatanRekening ?? null,
        body.skemaPembayaran ? JSON.stringify(body.skemaPembayaran) : null,
        body.tanggalTermin ? JSON.stringify(body.tanggalTermin) : null,
        body.nomorSpkReferensi ?? null,
        body.nomorBastReferensi ?? null,
        auth.user.id
      ),
      ...syncPayments(id, body.riwayatPembayaran),
    ]);
    const created = await getDb(env).prepare('SELECT * FROM invoice_proyek WHERE id = ? LIMIT 1').bind(id).first();
    const [hydrated] = await hydrateInvoices([created]);
    return jsonResponse({ ok: true, item: hydrated }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID invoice diperlukan.' }, 400, corsHeaders, true);
  const invId = decodeURIComponent(itemKey).trim();
  const existing = await getDb(env).prepare('SELECT * FROM invoice_proyek WHERE id = ? LIMIT 1').bind(invId).first();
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
    await getDb(env).batch([
      getDb(env).prepare(
        `UPDATE invoice_proyek SET
          project_id = ?, nomor_invoice = ?, nama_proyek = ?, nama_klien = ?, lokasi = ?,
          nilai_total_kontrak = ?, tanggal_jatuh_tempo = ?, status = ?, catatan = ?,
          rincian_item_json = ?, persen_pajak = ?, nominal_diskon = ?, catatan_rekening = ?,
          skema_pembayaran_json = ?, tanggal_termin_json = ?, nomor_spk_referensi = ?, nomor_bast_referensi = ?
        WHERE id = ?`
      ).bind(
        merged.projectId || null,
        String(merged.nomorInvoice).trim(),
        String(merged.namaProyek || ''),
        String(merged.namaKlien || ''),
        String(merged.lokasi || ''),
        Math.max(0, Number(merged.nilaiTotalKontrak || 0)),
        String(merged.tanggalJatuhTempo || ''),
        ['Menunggu DP', 'Berjalan', 'Lunas'].includes(merged.status) ? merged.status : 'Menunggu DP',
        String(merged.catatan || ''),
        merged.rincianItem ? JSON.stringify(merged.rincianItem) : null,
        merged.persenPajak !== undefined ? Number(merged.persenPajak) : null,
        merged.nominalDiskon !== undefined ? Number(merged.nominalDiskon) : null,
        merged.catatanRekening ?? null,
        merged.skemaPembayaran ? JSON.stringify(merged.skemaPembayaran) : null,
        merged.tanggalTermin ? JSON.stringify(merged.tanggalTermin) : null,
        merged.nomorSpkReferensi ?? null,
        merged.nomorBastReferensi ?? null,
        invId
      ),
      ...(Array.isArray(body.riwayatPembayaran) ? syncPayments(invId, body.riwayatPembayaran) : []),
    ]);
    const updated = await getDb(env).prepare('SELECT * FROM invoice_proyek WHERE id = ? LIMIT 1').bind(invId).first();
    const [hydrated] = await hydrateInvoices([updated]);
    return jsonResponse({ ok: true, item: hydrated }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await getDb(env).batch([
      getDb(env).prepare('DELETE FROM pembayaran_invoice WHERE invoice_id = ?').bind(invId),
      getDb(env).prepare('DELETE FROM invoice_proyek WHERE id = ?').bind(invId),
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
      const row = await getDb(env).prepare(`SELECT * FROM ${cfg.table} WHERE id = ? LIMIT 1`)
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
    const res = await getDb(env).prepare(`SELECT * FROM ${cfg.table} ${whereSql} ORDER BY id DESC`)
      .bind(...bindings)
      .all();
    return jsonResponse({ ok: true, resource, data: (res.results || []).map(hydrateDoc) }, 200, corsHeaders, true);
  }

  if (method === 'POST') {
    const body = await readJsonBody(request);
    const docNum = body ? String(body[cfg.bodyNumField] || '').trim() : '';
    if (!body || !docNum) {
      return jsonResponse({ ok: false, error: `${cfg.bodyNumField} wajib diisi.` }, 400, corsHeaders, true);
    }
    const id = String(body.id || '').trim() || genId(cfg.prefix);
    await getDb(env).prepare(
      `INSERT INTO ${cfg.table} (id, project_id, ${cfg.numCol}, payload_json, created_by_user_id) VALUES (?, ?, ?, ?, ?)`
    )
      .bind(id, body.projectId || null, docNum, JSON.stringify({ ...body, id }), guard.user.id)
      .run();
    const created = await getDb(env).prepare(`SELECT * FROM ${cfg.table} WHERE id = ? LIMIT 1`).bind(id).first();
    return jsonResponse({ ok: true, item: hydrateDoc(created) }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID dokumen diperlukan.' }, 400, corsHeaders, true);
  const docId = decodeURIComponent(itemKey).trim();
  const existing = await getDb(env).prepare(`SELECT * FROM ${cfg.table} WHERE id = ? LIMIT 1`).bind(docId).first();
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
    const merged = { ...hydrateDoc(existing), ...body, id: docId };
    const docNum = String(merged[cfg.bodyNumField] || existing[cfg.numCol]).trim();
    await getDb(env).prepare(
      `UPDATE ${cfg.table} SET project_id = ?, ${cfg.numCol} = ?, payload_json = ? WHERE id = ?`
    )
      .bind(merged.projectId || null, docNum, JSON.stringify(merged), docId)
      .run();
    const updated = await getDb(env).prepare(`SELECT * FROM ${cfg.table} WHERE id = ? LIMIT 1`).bind(docId).first();
    return jsonResponse({ ok: true, item: hydrateDoc(updated) }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    await getDb(env).prepare(`DELETE FROM ${cfg.table} WHERE id = ?`).bind(docId).run();
    return jsonResponse({ ok: true, deletedId: docId }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

function hydrateDailyTrafficRow(row) {
  return {
    date: row.tanggal,
    visitors: Number(row.pengunjung || 0),
    pageViews: Number(row.tayangan_halaman || 0),
    catalogActions: Number(row.aksi_katalog || 0),
    customConfigs: Number(row.konfigurasi_custom || 0),
    orderInquiries: Number(row.minat_pesanan || 0),
    routes: parseJsonSafe(row.rute_json, {
      beranda: 0,
      katalog: 0,
      custom: 0,
      portofolio: 0,
      informasi: 0,
      pesanan: 0,
    }),
  };
}

async function handleAnalyticsCrud(request, env, corsHeaders) {
  const method = request.method.toUpperCase();
  const guard = await requireAdminPermission(request, env, null, 'view');
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'GET' || method === 'HEAD') {
    const [dailyRes, monthlyRes, routesRes] = await Promise.all([
      getDb(env).prepare('SELECT * FROM trafik_harian_analitik ORDER BY tanggal ASC LIMIT 120').all(),
      getDb(env).prepare('SELECT * FROM arsip_bulanan_analitik ORDER BY kode_bulan ASC').all(),
      getDb(env).prepare('SELECT * FROM meta_rute_analitik ORDER BY route_key ASC').all(),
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
    return jsonResponse(
      {
        ok: true,
        resource: 'analytics',
        data: {
          dailyTraffic: (dailyRes.results || []).map(hydrateDailyTrafficRow),
          arsipBulanan,
          monthlyArchive: arsipBulanan,
          metaRute,
        },
      },
      200,
      corsHeaders,
      true
    );
  }

  if (method === 'POST' || method === 'PUT') {
    const body = await readJsonBody(request);
    if (!body) {
      return jsonResponse({ ok: false, error: 'Body JSON analitik tidak valid.' }, 400, corsHeaders, true);
    }

    const stmts = [];
    if (Array.isArray(body.dailyTraffic)) {
      for (const day of body.dailyTraffic) {
        if (!day || !String(day.date || '').trim()) continue;
        stmts.push(
          getDb(env).prepare(
            'INSERT OR REPLACE INTO trafik_harian_analitik (tanggal, pengunjung, tayangan_halaman, aksi_katalog, konfigurasi_custom, minat_pesanan, rute_json) VALUES (?, ?, ?, ?, ?, ?, ?)'
          ).bind(
            String(day.date).trim(),
            Math.max(0, Number(day.visitors || 0)),
            Math.max(0, Number(day.pageViews || 0)),
            Math.max(0, Number(day.catalogActions || 0)),
            Math.max(0, Number(day.customConfigs || 0)),
            Math.max(0, Number(day.orderInquiries || 0)),
            JSON.stringify(day.routes || {})
          )
        );
      }
    } else if (String(body.date || '').trim()) {
      stmts.push(
        getDb(env).prepare(
          'INSERT OR REPLACE INTO trafik_harian_analitik (tanggal, pengunjung, tayangan_halaman, aksi_katalog, konfigurasi_custom, minat_pesanan, rute_json) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).bind(
          String(body.date).trim(),
          Math.max(0, Number(body.visitors || 0)),
          Math.max(0, Number(body.pageViews || 0)),
          Math.max(0, Number(body.catalogActions || 0)),
          Math.max(0, Number(body.customConfigs || 0)),
          Math.max(0, Number(body.orderInquiries || 0)),
          JSON.stringify(body.routes || {})
        )
      );
    }

    const archiveList = Array.isArray(body.monthlyArchive)
      ? body.monthlyArchive
      : Array.isArray(body.arsipBulanan)
        ? body.arsipBulanan
        : null;
    if (archiveList) {
      for (const month of archiveList) {
        if (!month || !String(month.kodeBulan || '').trim()) continue;
        stmts.push(
          getDb(env).prepare(
            'INSERT OR REPLACE INTO arsip_bulanan_analitik (kode_bulan, pengunjung, tayangan_halaman, minat_pesanan) VALUES (?, ?, ?, ?)'
          ).bind(
            String(month.kodeBulan).trim(),
            Math.max(0, Number(month.pengunjung || 0)),
            Math.max(0, Number(month.tayanganHalaman || 0)),
            Math.max(0, Number(month.minatPesanan || 0))
          )
        );
      }
    } else if (String(body.kodeBulan || '').trim()) {
      stmts.push(
        getDb(env).prepare(
          'INSERT OR REPLACE INTO arsip_bulanan_analitik (kode_bulan, pengunjung, tayangan_halaman, minat_pesanan) VALUES (?, ?, ?, ?)'
        ).bind(
          String(body.kodeBulan).trim(),
          Math.max(0, Number(body.pengunjung || 0)),
          Math.max(0, Number(body.tayanganHalaman || 0)),
          Math.max(0, Number(body.minatPesanan || 0))
        )
      );
    }

    if (stmts.length === 0) {
      return jsonResponse({ ok: false, error: 'Data date atau kodeBulan (YYYY-MM) wajib diisi.' }, 400, corsHeaders, true);
    }
    await getDb(env).batch(stmts);
    return jsonResponse({ ok: true }, 200, corsHeaders, true);
  }

  return jsonResponse({ ok: false, error: 'Metode tidak didukung.' }, 405, corsHeaders, true);
}

async function handleAdminUsersCrud(request, env, itemKey, corsHeaders) {
  const method = request.method.toUpperCase();
  const minLevel = method === 'GET' || method === 'HEAD' ? 'view' : 'editor';
  const guard = await requireAdminPermission(request, env, 'pengguna', minLevel);
  if (!guard.ok) return jsonResponse({ ok: false, error: guard.error }, guard.status, corsHeaders, true);

  if (method === 'GET' || method === 'HEAD') {
    if (itemKey) {
      const row = await getDb(env).prepare(
        'SELECT id, nama, email, password_hash, is_owner, divisi, akses_json, login_terakhir FROM pengguna_admin WHERE id = ? LIMIT 1'
      )
        .bind(decodeURIComponent(itemKey).trim())
        .first();
      if (!row) return jsonResponse({ ok: false, error: 'Akun pengelola tidak ditemukan.' }, 404, corsHeaders, true);
      return jsonResponse({ ok: true, resource: 'admin-users', item: hydrateAdminUserRow(row) }, 200, corsHeaders, true);
    }
    const res = await getDb(env).prepare(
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
    const hash = await hashPassword(rawPass);
    await getDb(env).prepare(
      'INSERT INTO pengguna_admin (id, nama, email, password_hash, is_owner, divisi, akses_json, login_terakhir) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
      .bind(id, nama, email, hash, 0, String(body.divisi || 'Tim Studio').trim(), JSON.stringify(akses), null)
      .run();
    const created = await getDb(env).prepare(
      'SELECT id, nama, email, password_hash, is_owner, divisi, akses_json, login_terakhir FROM pengguna_admin WHERE id = ? LIMIT 1'
    )
      .bind(id)
      .first();
    return jsonResponse({ ok: true, item: hydrateAdminUserRow(created) }, 201, corsHeaders, true);
  }

  if (!itemKey) return jsonResponse({ ok: false, error: 'ID akun diperlukan.' }, 400, corsHeaders, true);
  const userId = decodeURIComponent(itemKey).trim();
  const existing = await getDb(env).prepare('SELECT * FROM pengguna_admin WHERE id = ? LIMIT 1').bind(userId).first();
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

    await getDb(env).prepare(
      'UPDATE pengguna_admin SET nama = ?, email = ?, password_hash = ?, divisi = ?, akses_json = ? WHERE id = ?'
    )
      .bind(nama, email, nextHash, divisi, JSON.stringify(nextAkses), userId)
      .run();
    const updated = await getDb(env).prepare(
      'SELECT id, nama, email, password_hash, is_owner, divisi, akses_json, login_terakhir FROM pengguna_admin WHERE id = ? LIMIT 1'
    )
      .bind(userId)
      .first();
    return jsonResponse({ ok: true, item: hydrateAdminUserRow(updated) }, 200, corsHeaders, true);
  }

  if (method === 'DELETE') {
    if (existingHydrated.isOwner) {
      return jsonResponse({ ok: false, error: 'Akun Owner utama tidak dapat dihapus.' }, 403, corsHeaders, true);
    }
    if (userId === guard.user.id) {
      return jsonResponse({ ok: false, error: 'Tidak dapat menghapus akun yang sedang aktif.' }, 400, corsHeaders, true);
    }
    await getDb(env).prepare('DELETE FROM pengguna_admin WHERE id = ?').bind(userId).run();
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
  let verifyUrl = 'https://login.shansusdzar.com/admin/login';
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
// Bootstrap & Main Fetch Router
// ---------------------------------------------------------------------------

async function handleBootstrap(env, corsHeaders) {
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
    fetchHydratedBusiness(getDb(env)),
    getDb(env).prepare('SELECT * FROM meta_katalog WHERE id = ? LIMIT 1').bind('default').first(),
    getDb(env).prepare('SELECT * FROM produk ORDER BY sort_order ASC, id ASC').all(),
    getDb(env).prepare('SELECT * FROM portofolio_proyek ORDER BY sort_order ASC, id ASC').all(),
    getDb(env).prepare('SELECT * FROM artikel_berita ORDER BY tanggal_terbit DESC, id ASC').all(),
    getDb(env).prepare('SELECT * FROM spesifikasi_material ORDER BY sort_order ASC, id ASC').all(),
    getDb(env).prepare('SELECT * FROM daftar_faq ORDER BY urutan ASC, id ASC').all(),
    getDb(env).prepare('SELECT * FROM meta_skema_pembayaran WHERE id = ? LIMIT 1').bind('default').first(),
    getDb(env).prepare('SELECT * FROM tahap_skema_pembayaran ORDER BY urutan ASC, id ASC').all(),
    getDb(env).prepare('SELECT * FROM meta_palet_warna WHERE id = ? LIMIT 1').bind('default').first(),
    getDb(env).prepare('SELECT * FROM palet_warna ORDER BY sort_order ASC, id ASC').all(),
    getDb(env).prepare('SELECT * FROM transparansi_penyimpanan ORDER BY sort_order ASC').all(),
    getDb(env).prepare('SELECT * FROM arsip_bulanan_analitik ORDER BY kode_bulan ASC').all(),
    getDb(env).prepare('SELECT * FROM meta_rute_analitik ORDER BY route_key ASC').all(),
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

  return jsonResponse({ ok: true, data: payload }, 200, corsHeaders);
}

async function handleAdminBootstrap(request, env, url, corsHeaders) {
  const auth = await authenticateRequest(request, env);
  if (!auth.authenticated) {
    return jsonResponse({ ok: false, error: auth.error }, auth.status, corsHeaders, true);
  }

  const filterUser = resolveAccountFilterUserId(url, auth.user);
  const canViewProjects = hasRbacPermission(auth.user, 'proyek', 'view');
  const canViewFinance = hasRbacPermission(auth.user, 'keuangan', 'view');
  const canViewInvoices = canViewFinance || canViewProjects;
  const canViewUsers = hasRbacPermission(auth.user, 'pengguna', 'view');

  const queryScoped = async (table, orderSql) => {
    if (filterUser) {
      return getDb(env).prepare(
        `SELECT * FROM ${table} WHERE created_by_user_id = ? ORDER BY ${orderSql}`
      )
        .bind(filterUser)
        .all();
    }
    return getDb(env).prepare(`SELECT * FROM ${table} ORDER BY ${orderSql}`).all();
  };

  const [
    projectsRes,
    projectProductsRes,
    transactionsRes,
    invoicesRes,
    invoicePaymentsRes,
    contractsRes,
    quotationsRes,
    workOrdersRes,
    deliveryOrdersRes,
    agreementsRes,
    handoversRes,
    dailyTrafficRes,
    monthlyArchiveRes,
    adminUsersRes,
    paymentMetaRow,
    paymentStagesRes,
  ] = await Promise.all([
    canViewProjects ? queryScoped('proyek', 'dibuat_pada DESC') : Promise.resolve({ results: [] }),
    canViewProjects
      ? getDb(env).prepare('SELECT * FROM produk_proyek ORDER BY sort_order ASC, id ASC').all()
      : Promise.resolve({ results: [] }),
    canViewFinance ? queryScoped('transaksi_keuangan', 'tanggal DESC, id DESC') : Promise.resolve({ results: [] }),
    canViewInvoices ? queryScoped('invoice_proyek', 'id DESC') : Promise.resolve({ results: [] }),
    canViewInvoices
      ? getDb(env).prepare('SELECT * FROM pembayaran_invoice ORDER BY tanggal ASC, id ASC').all()
      : Promise.resolve({ results: [] }),
    canViewProjects ? queryScoped('kontrak_tukang', 'id DESC') : Promise.resolve({ results: [] }),
    canViewProjects ? queryScoped('surat_penawaran', 'id DESC') : Promise.resolve({ results: [] }),
    canViewProjects ? queryScoped('surat_perintah_kerja', 'id DESC') : Promise.resolve({ results: [] }),
    canViewProjects ? queryScoped('surat_jalan', 'id DESC') : Promise.resolve({ results: [] }),
    canViewProjects ? queryScoped('surat_perjanjian_kerja', 'id DESC') : Promise.resolve({ results: [] }),
    canViewProjects ? queryScoped('berita_acara_serah_terima', 'id DESC') : Promise.resolve({ results: [] }),
    getDb(env).prepare('SELECT * FROM trafik_harian_analitik ORDER BY tanggal ASC LIMIT 120').all(),
    getDb(env).prepare('SELECT * FROM arsip_bulanan_analitik ORDER BY kode_bulan ASC').all(),
    canViewUsers
      ? getDb(env).prepare(
          'SELECT id, nama, email, password_hash, is_owner, divisi, akses_json, login_terakhir FROM pengguna_admin ORDER BY is_owner DESC, id ASC'
        ).all()
      : Promise.resolve({ results: [] }),
    getDb(env).prepare('SELECT * FROM meta_skema_pembayaran WHERE id = ? LIMIT 1').bind('default').first(),
    getDb(env).prepare('SELECT * FROM tahap_skema_pembayaran ORDER BY urutan ASC, id ASC').all(),
  ]);

  const prodByProject = new Map();
  for (const pRow of projectProductsRes.results || []) {
    const list = prodByProject.get(pRow.project_id) || [];
    list.push(hydrateProjectProductRow(pRow));
    prodByProject.set(pRow.project_id, list);
  }
  const projects = (projectsRes.results || []).map((row) => ({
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
  for (const p of invoicePaymentsRes.results || []) {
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
  const invoices = (invoicesRes.results || []).map((row) => ({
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

  return jsonResponse(
    {
      ok: true,
      user: auth.user,
      accountFilterUserId: filterUser,
      data: {
        projects,
        transactions: (transactionsRes.results || []).map(hydrateTransactionRow),
        invoices,
        artisanContracts: (contractsRes.results || []).map(hydrateContractRow),
        quotations: hydratePayloadDocs(quotationsRes.results, 'nomor_penawaran', 'nomorPenawaran'),
        workOrders: hydratePayloadDocs(workOrdersRes.results, 'nomor_spk', 'nomorSpk'),
        deliveryOrders: hydratePayloadDocs(deliveryOrdersRes.results, 'nomor_surat_jalan', 'nomorSuratJalan'),
        agreements: hydratePayloadDocs(agreementsRes.results, 'nomor_kontrak', 'nomorKontrak'),
        handoverCertificates: hydratePayloadDocs(handoversRes.results, 'nomor_bast', 'nomorBast'),
        analytics: {
          dailyTraffic: (dailyTrafficRes.results || []).map(hydrateDailyTrafficRow),
          monthlyArchive: (monthlyArchiveRes.results || []).map((m) => ({
            kodeBulan: m.kode_bulan,
            pengunjung: Number(m.pengunjung),
            tayanganHalaman: Number(m.tayangan_halaman),
            minatPesanan: Number(m.minat_pesanan),
          })),
        },
        paymentSchemeConfig: {
          judul: paymentMetaRow?.judul || 'Skema Pembayaran',
          catatan:
            paymentMetaRow?.catatan ||
            'Pembayaran bertahap mengikuti progres nyata pengerjaan di workshop hingga serah terima.',
          tahapan: (paymentStagesRes.results || []).map(hydratePaymentStageRow),
        },
        adminUsers: (adminUsersRes.results || []).map(hydrateAdminUserRow),
      },
    },
    200,
    corsHeaders,
    true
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
  { table: 'meta_rute_analitik', group: 'Analitik', endpoint: '/api/data/bootstrap', description: 'Label & warna kategori rute analitik' },
  { table: 'pengguna_admin', group: 'Autentikasi', endpoint: '/api/data/admin-users', description: 'Akun admin, staf, hak akses RBAC, & hash sandi' },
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
  async fetch(request, env) {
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

      const subPath = cleanPath.slice('/api/data/'.length);
      const segments = subPath.split('/').filter(Boolean);
      const resource = (segments[0] || '').toLowerCase();
      const itemKey = segments.length >= 2 ? segments[1] : null;

      if (segments.length > 2) {
        return jsonResponse({ ok: false, error: 'Rute API data tidak valid.' }, 404, corsHeaders, true);
      }

      if (resource === 'bootstrap' && !itemKey) {
        if (request.method.toUpperCase() !== 'GET' && request.method.toUpperCase() !== 'HEAD') {
          return jsonResponse({ ok: false, error: 'Metode tidak didukung untuk bootstrap.' }, 405, corsHeaders, true);
        }
        return await handleBootstrap(env, corsHeaders);
      }

      if (resource === 'admin-bootstrap' && !itemKey) {
        if (request.method.toUpperCase() !== 'GET' && request.method.toUpperCase() !== 'HEAD') {
          return jsonResponse({ ok: false, error: 'Metode tidak didukung untuk admin-bootstrap.' }, 405, corsHeaders, true);
        }
        return await handleAdminBootstrap(request, env, url, corsHeaders);
      }

      switch (resource) {
        case 'products':
          return await handleProductsCrud(request, env, itemKey, url, corsHeaders);
        case 'portfolio':
          return await handlePortfolioCrud(request, env, itemKey, url, corsHeaders);
        case 'news':
          return await handleNewsCrud(request, env, itemKey, url, corsHeaders);
        case 'materials':
          return await handleMaterialsCrud(request, env, itemKey, url, corsHeaders);
        case 'faqs':
          return await handleFaqsCrud(request, env, itemKey, url, corsHeaders);
        case 'payment-scheme':
          return await handlePaymentSchemeCrud(request, env, itemKey, corsHeaders);
        case 'colors':
          return await handleColorsCrud(request, env, itemKey, corsHeaders);
        case 'business':
          return await handleBusinessCrud(request, env, corsHeaders);
        case 'storage-transparency':
          return await handleStorageTransparencyCrud(request, env, itemKey, corsHeaders);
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
