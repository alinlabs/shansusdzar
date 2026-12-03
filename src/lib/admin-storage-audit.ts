import { clearMediaCacheStorage, MEDIA_CACHE_NAME, MODEL_3D_CACHE_NAME } from './media-cache';
import { readLocalCacheItem, removeLocalCacheItem } from './indexeddb-storage';
import { ADMIN_OTP_THROTTLE_STORAGE_KEY } from './admin-auth-cookie';
import { ADMIN_PENDING_ROUTE_STORAGE_KEY } from './pull-to-refresh-logic';
import type { AdminUserAccount } from '../types/cms';

export interface OwnProfileUpdateInput {
  nama: string;
  email: string;
  divisi: string;
}

export interface OwnProfileValidationResult {
  valid: boolean;
  formError: string | null;
  fieldErrors: Partial<Record<'nama' | 'email' | 'divisi', string>>;
  normalized: OwnProfileUpdateInput;
}

export function validateOwnProfileInput(
  input: OwnProfileUpdateInput,
  currentUserId: string,
  allUsers: readonly AdminUserAccount[]
): OwnProfileValidationResult {
  const nama = input.nama.trim();
  const email = input.email.trim().toLowerCase();
  const divisi = input.divisi.trim() || 'Tim Studio';
  const fieldErrors: Partial<Record<'nama' | 'email' | 'divisi', string>> = {};

  if (!nama) {
    fieldErrors.nama = 'Nama lengkap wajib diisi.';
  }

  if (!email) {
    fieldErrors.email = 'Email login wajib diisi.';
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fieldErrors.email = 'Format email tidak valid.';
  } else if (
    allUsers.some((u) => u.id !== currentUserId && u.email.trim().toLowerCase() === email)
  ) {
    fieldErrors.email = 'Email ini sudah digunakan oleh akun lain.';
  }

  const keys = Object.keys(fieldErrors) as Array<keyof typeof fieldErrors>;
  if (keys.length > 0) {
    return {
      valid: false,
      formError: fieldErrors[keys[0]] ?? 'Periksa data akun Anda.',
      fieldErrors,
      normalized: { nama, email, divisi },
    };
  }

  return {
    valid: true,
    formError: null,
    fieldErrors: {},
    normalized: { nama, email, divisi },
  };
}

export interface OwnPasswordChangeInput {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export interface OwnPasswordValidationResult {
  valid: boolean;
  formError: string | null;
  fieldErrors: Partial<Record<'currentPassword' | 'newPassword' | 'confirmPassword', string>>;
}

export function validateOwnPasswordChange(
  input: OwnPasswordChangeInput,
  actualCurrentPassword: string,
  options?: { isRemoteSession?: boolean }
): OwnPasswordValidationResult {
  const fieldErrors: Partial<Record<'currentPassword' | 'newPassword' | 'confirmPassword', string>> =
    {};
  const isRemoteSession = Boolean(options?.isRemoteSession);

  if (!input.currentPassword) {
    fieldErrors.currentPassword = 'Kata sandi saat ini wajib diisi.';
  } else if (!isRemoteSession && input.currentPassword !== actualCurrentPassword) {
    fieldErrors.currentPassword = 'Kata sandi saat ini tidak sesuai.';
  }

  const trimmedNew = input.newPassword.trim();
  const minLength = isRemoteSession ? 6 : 3;
  if (!trimmedNew) {
    fieldErrors.newPassword = 'Kata sandi baru wajib diisi.';
  } else if (trimmedNew.length < minLength) {
    fieldErrors.newPassword = `Kata sandi baru minimal ${minLength} karakter.`;
  } else if (
    isRemoteSession
      ? trimmedNew === input.currentPassword
      : trimmedNew === actualCurrentPassword
  ) {
    fieldErrors.newPassword = 'Kata sandi baru tidak boleh sama dengan kata sandi saat ini.';
  }

  if (!input.confirmPassword) {
    fieldErrors.confirmPassword = 'Konfirmasi kata sandi baru wajib diisi.';
  } else if (input.confirmPassword.trim() !== trimmedNew) {
    fieldErrors.confirmPassword = 'Konfirmasi kata sandi baru tidak cocok.';
  }

  const keys = Object.keys(fieldErrors) as Array<keyof typeof fieldErrors>;
  if (keys.length > 0) {
    return {
      valid: false,
      formError: fieldErrors[keys[0]] ?? 'Periksa kolom kata sandi.',
      fieldErrors,
    };
  }

  return {
    valid: true,
    formError: null,
    fieldErrors: {},
  };
}

export function measureUtf8Bytes(text: string): number {
  if (!text) return 0;
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length;
  }
  return text.length * 2;
}

export function formatStorageCapacity(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export interface EmbeddedMediaStats {
  imageCount: number;
  imageBytes: number;
}

export function extractEmbeddedDataImagesStats(value: unknown): EmbeddedMediaStats {
  let imageCount = 0;
  let imageBytes = 0;
  const visited = new Set<unknown>();

  const walk = (node: unknown) => {
    if (node === null || node === undefined) return;
    if (typeof node === 'string') {
      if (node.startsWith('data:image/') || node.startsWith('data:application/')) {
        imageCount += 1;
        imageBytes += measureUtf8Bytes(node);
      }
      return;
    }
    if (typeof node !== 'object') return;
    if (visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) {
        walk(item);
      }
      return;
    }

    for (const child of Object.values(node as Record<string, unknown>)) {
      walk(child);
    }
  };

  walk(value);
  return { imageCount, imageBytes };
}

export interface StaticAssetCategorySummary {
  id: string;
  label: string;
  fileCount: number;
  bytes: number;
  extensions: string;
}

export const STATIC_MEDIA_INVENTORY: readonly StaticAssetCategorySummary[] = [
  {
    id: 'images-webp',
    label: 'Gambar Produk, Portofolio & Ilustrasi (.webp)',
    fileCount: 119,
    bytes: 10_537_226,
    extensions: '.webp',
  },
  {
    id: 'images-png',
    label: 'Foto Pemilik & Ikon Aplikasi (.png)',
    fileCount: 6,
    bytes: 295_757,
    extensions: '.png',
  },
  {
    id: 'video-hero',
    label: 'Video Hero Beranda (.webm)',
    fileCount: 1,
    bytes: 4_160_694,
    extensions: '.webm',
  },
  {
    id: 'model-3d',
    label: 'Model 3D Interaktif (.glb)',
    fileCount: 1,
    bytes: 3_013_996,
    extensions: '.glb',
  },
  {
    id: 'app-shell-static',
    label: 'Manifest, Service Worker & Metadata Statis',
    fileCount: 9,
    bytes: 24_927,
    extensions: '.js, .webmanifest, .xml, .html, .txt, .md',
  },
];

export const STATIC_MEDIA_TOTAL_BYTES = STATIC_MEDIA_INVENTORY.reduce(
  (sum, item) => sum + item.bytes,
  0
);
export const STATIC_MEDIA_IMAGES_ONLY_BYTES = STATIC_MEDIA_INVENTORY.filter(
  (item) => item.id === 'images-webp' || item.id === 'images-png'
).reduce((sum, item) => sum + item.bytes, 0);
export const STATIC_MEDIA_TOTAL_FILES = STATIC_MEDIA_INVENTORY.reduce(
  (sum, item) => sum + item.fileCount,
  0
);

export interface DatabaseModuleAuditRow {
  id: string;
  label: string;
  storageKey: string;
  category: 'inti' | 'konten' | 'sistem' | 'arsip';
  recordCount: number;
  recordUnit: string;
  totalBytes: number;
  embeddedImageCount: number;
  embeddedImageBytes: number;
  textJsonBytes: number;
  persistedLocally: boolean;
}

export interface DatabaseAuditInput {
  projects: unknown[];
  documents: {
    quotations: unknown[];
    deliveryOrders: unknown[];
    handoverCertificates: unknown[];
    agreements: unknown[];
    workOrders: unknown[];
    artisanAgreements: unknown[];
  };
  finance: {
    transactions: unknown[];
    invoices: unknown[];
  };
  catalogProducts: unknown[];
  portfolioProjects: unknown[];
  newsArticles: unknown[];
  materials: unknown[];
  faqs: unknown[];
  businessAndProfile: unknown;
  users: unknown[];
  activityLogs: unknown[];
  analytics: {
    dailyTraffic: unknown[];
    monthlyArchive: unknown[];
  };
  marketingAndSeo: unknown;
  marketingRecordCount: number;
  preferencesAndSession: {
    publicPrefs: unknown;
    adminPrefs: unknown;
    cartItems: unknown[];
    userProfile: unknown;
    sainAi: unknown;
  };
  persistedKeyLookup?: (key: string) => boolean;
}

function defaultHasPersistedKey(key: string): boolean {
  if (typeof window === 'undefined') return false;
  return readLocalCacheItem(key) !== null;
}

function buildModuleAuditRow(params: {
  id: string;
  label: string;
  storageKey: string;
  category: DatabaseModuleAuditRow['category'];
  recordCount: number;
  recordUnit: string;
  payload: unknown;
  persistedLocally: boolean;
}): DatabaseModuleAuditRow {
  const serialized = JSON.stringify(params.payload ?? null) ?? 'null';
  const totalBytes = measureUtf8Bytes(serialized);
  const embedded = extractEmbeddedDataImagesStats(params.payload);
  return {
    id: params.id,
    label: params.label,
    storageKey: params.storageKey,
    category: params.category,
    recordCount: params.recordCount,
    recordUnit: params.recordUnit,
    totalBytes,
    embeddedImageCount: embedded.imageCount,
    embeddedImageBytes: embedded.imageBytes,
    textJsonBytes: Math.max(0, totalBytes - embedded.imageBytes),
    persistedLocally: params.persistedLocally,
  };
}

export function buildDatabaseModuleAudits(input: DatabaseAuditInput): DatabaseModuleAuditRow[] {
  const hasKey = input.persistedKeyLookup ?? defaultHasPersistedKey;
  const totalDocs =
    input.documents.quotations.length +
    input.documents.deliveryOrders.length +
    input.documents.handoverCertificates.length +
    input.documents.agreements.length +
    input.documents.workOrders.length +
    input.documents.artisanAgreements.length;

  return [
    buildModuleAuditRow({
      id: 'proyek',
      label: 'Proyek & Pengerjaan',
      storageKey: 'shansusdzar-projects-v1',
      category: 'inti',
      recordCount: input.projects.length,
      recordUnit: 'proyek',
      payload: input.projects,
      persistedLocally: hasKey('shansusdzar-projects-v1'),
    }),
    buildModuleAuditRow({
      id: 'dokumen',
      label: 'Dokumen Kerja & Kontrak Tukang',
      storageKey: 'shansusdzar-documents-v1',
      category: 'inti',
      recordCount: totalDocs,
      recordUnit: 'dokumen',
      payload: input.documents,
      persistedLocally: hasKey('shansusdzar-documents-v1'),
    }),
    buildModuleAuditRow({
      id: 'keuangan',
      label: 'Keuangan & Buku Kas',
      storageKey: 'shansusdzar-finance-v1',
      category: 'inti',
      recordCount: input.finance.transactions.length + input.finance.invoices.length,
      recordUnit: 'entri',
      payload: input.finance,
      persistedLocally: hasKey('shansusdzar-finance-v1'),
    }),
    buildModuleAuditRow({
      id: 'produk',
      label: 'Katalog Produk Furniture',
      storageKey: 'shansusdzar-cms-v1 (katalog)',
      category: 'konten',
      recordCount: input.catalogProducts.length,
      recordUnit: 'produk',
      payload: input.catalogProducts,
      persistedLocally: hasKey('shansusdzar-cms-v1'),
    }),
    buildModuleAuditRow({
      id: 'portofolio',
      label: 'Portofolio & Ulasan Klien',
      storageKey: 'shansusdzar-cms-v1 (portofolio)',
      category: 'konten',
      recordCount: input.portfolioProjects.length,
      recordUnit: 'proyek',
      payload: input.portfolioProjects,
      persistedLocally: hasKey('shansusdzar-cms-v1'),
    }),
    buildModuleAuditRow({
      id: 'berita',
      label: 'Berita & Artikel Interior',
      storageKey: 'shansusdzar-cms-v1 (berita)',
      category: 'konten',
      recordCount: input.newsArticles.length,
      recordUnit: 'artikel',
      payload: input.newsArticles,
      persistedLocally: hasKey('shansusdzar-cms-v1'),
    }),
    buildModuleAuditRow({
      id: 'material-faq',
      label: 'Spesifikasi Material & FAQ',
      storageKey: 'shansusdzar-cms-v1 (informasi)',
      category: 'konten',
      recordCount: input.materials.length + input.faqs.length,
      recordUnit: 'item',
      payload: { materials: input.materials, faqs: input.faqs },
      persistedLocally: hasKey('shansusdzar-cms-v1'),
    }),
    buildModuleAuditRow({
      id: 'profil-usaha',
      label: 'Profil Usaha, Tim, Beranda & Skema',
      storageKey: 'shansusdzar-cms-v1 (profil)',
      category: 'konten',
      recordCount: 1,
      recordUnit: 'konfigurasi',
      payload: input.businessAndProfile,
      persistedLocally: hasKey('shansusdzar-cms-v1'),
    }),
    buildModuleAuditRow({
      id: 'pengguna',
      label: 'Pengguna Admin & Log Aktivitas',
      storageKey: 'shansusdzar-admin-auth-v1',
      category: 'sistem',
      recordCount: input.users.length + input.activityLogs.length,
      recordUnit: 'catatan',
      payload: { users: input.users, activityLogs: input.activityLogs },
      persistedLocally: hasKey('shansusdzar-admin-auth-v1'),
    }),
    buildModuleAuditRow({
      id: 'analitik',
      label: 'Analitik Kunjungan Real-Time (D1 Server)',
      storageKey: 'Server Cloudflare D1 (sesi: sessionStorage)',
      category: 'sistem',
      recordCount: input.analytics.dailyTraffic.length + input.analytics.monthlyArchive.length,
      recordUnit: 'periode',
      payload: input.analytics,
      persistedLocally: hasKey('shansusdzar-visitor-session-v1'),
    }),
    buildModuleAuditRow({
      id: 'marketing-seo',
      label: 'Data Marketing & SEO (Disembunyikan)',
      storageKey: 'shansusdzar-marketing-v1',
      category: 'arsip',
      recordCount: input.marketingRecordCount,
      recordUnit: 'entri',
      payload: input.marketingAndSeo,
      persistedLocally: hasKey('shansusdzar-marketing-v1'),
    }),
    buildModuleAuditRow({
      id: 'preferensi-lokal',
      label: 'Preferensi, Keranjang & Sain Ai',
      storageKey: 'shansusdzar-*-preferences-v1',
      category: 'sistem',
      recordCount: input.preferencesAndSession.cartItems.length + 4,
      recordUnit: 'entri',
      payload: input.preferencesAndSession,
      persistedLocally:
        hasKey('shansusdzar-public-preferences-v1') ||
        hasKey('shansusdzar-admin-preferences-v1') ||
        hasKey('shansusdzar-cart-v1'),
    }),
  ];
}

export interface CacheBucketDetail {
  name: string;
  label: string;
  kind: 'media' | '3d' | 'shell' | 'other';
  entryCount: number;
  bytes: number;
}

export interface BrowserStorageAuditSnapshot {
  cacheBuckets: CacheBucketDetail[];
  mediaCacheEntries: number;
  mediaCacheBytes: number;
  shellCacheEntries: number;
  shellCacheBytes: number;
  totalCacheStorageBytes: number;
  localStorageKeyCount: number;
  localStorageBytes: number;
  sessionStorageKeyCount: number;
  sessionStorageBytes: number;
  quotaUsageBytes: number | null;
  quotaTotalBytes: number | null;
  quotaPercent: number | null;
  measuredAtIso: string;
}

function classifyCacheBucket(name: string): { label: string; kind: CacheBucketDetail['kind'] } {
  if (name === MEDIA_CACHE_NAME) {
    return { label: 'Cache Gambar & Logo Studio', kind: 'media' };
  }
  if (name === MODEL_3D_CACHE_NAME) {
    return { label: 'Cache Model 3D (.glb)', kind: '3d' };
  }
  if (name.startsWith('shansusdzar-hero-media')) {
    return { label: 'Cache Video Hero Beranda', kind: 'media' };
  }
  if (name.startsWith('shansusdzar-shell')) {
    return { label: 'Cache Shell Aplikasi & Bundle', kind: 'shell' };
  }
  return { label: name, kind: 'other' };
}

async function measureCacheBucket(cacheName: string): Promise<CacheBucketDetail> {
  const { label, kind } = classifyCacheBucket(cacheName);
  try {
    const cache = await window.caches.open(cacheName);
    const keys = await cache.keys();
    let bytes = 0;

    for (const req of keys) {
      try {
        const res = await cache.match(req);
        if (!res) continue;
        const headerLen = Number(res.headers.get('content-length') ?? '0');
        if (Number.isFinite(headerLen) && headerLen > 0) {
          bytes += headerLen;
        } else {
          const blob = await res.blob();
          bytes += blob.size;
        }
      } catch {
        // Ignore unreadable single cache entry
      }
    }

    return {
      name: cacheName,
      label,
      kind,
      entryCount: keys.length,
      bytes,
    };
  } catch {
    return {
      name: cacheName,
      label,
      kind,
      entryCount: 0,
      bytes: 0,
    };
  }
}

function measureWebStorage(storage: Storage | null | undefined): {
  keyCount: number;
  bytes: number;
} {
  if (!storage) return { keyCount: 0, bytes: 0 };
  let keyCount = 0;
  let bytes = 0;
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (!k) continue;
      if (!k.startsWith('shansusdzar-') && !k.startsWith('sdi-')) continue;
      keyCount += 1;
      const val = storage.getItem(k) ?? '';
      bytes += measureUtf8Bytes(k) + measureUtf8Bytes(val);
    }
  } catch {
    // Ignore restricted storage access
  }
  return { keyCount, bytes };
}

export async function inspectBrowserStorageAudit(): Promise<BrowserStorageAuditSnapshot> {
  const measuredAtIso = new Date().toISOString();
  if (typeof window === 'undefined') {
    return {
      cacheBuckets: [],
      mediaCacheEntries: 0,
      mediaCacheBytes: 0,
      shellCacheEntries: 0,
      shellCacheBytes: 0,
      totalCacheStorageBytes: 0,
      localStorageKeyCount: 0,
      localStorageBytes: 0,
      sessionStorageKeyCount: 0,
      sessionStorageBytes: 0,
      quotaUsageBytes: null,
      quotaTotalBytes: null,
      quotaPercent: null,
      measuredAtIso,
    };
  }

  let cacheBuckets: CacheBucketDetail[] = [];
  if ('caches' in window) {
    try {
      const names = await window.caches.keys();
      cacheBuckets = await Promise.all(names.map((name) => measureCacheBucket(name)));
    } catch {
      cacheBuckets = [];
    }
  }

  let mediaCacheEntries = 0;
  let mediaCacheBytes = 0;
  let shellCacheEntries = 0;
  let shellCacheBytes = 0;
  let totalCacheStorageBytes = 0;

  for (const bucket of cacheBuckets) {
    totalCacheStorageBytes += bucket.bytes;
    if (bucket.kind === 'media' || bucket.kind === '3d') {
      mediaCacheEntries += bucket.entryCount;
      mediaCacheBytes += bucket.bytes;
    } else if (bucket.kind === 'shell') {
      shellCacheEntries += bucket.entryCount;
      shellCacheBytes += bucket.bytes;
    }
  }

  const localStats = measureWebStorage(window.localStorage);
  const sessionStats = measureWebStorage(window.sessionStorage);

  let quotaUsageBytes: number | null = null;
  let quotaTotalBytes: number | null = null;
  let quotaPercent: number | null = null;

  if ('storage' in navigator && typeof navigator.storage?.estimate === 'function') {
    try {
      const estimate = await navigator.storage.estimate();
      if (typeof estimate.usage === 'number' && Number.isFinite(estimate.usage)) {
        quotaUsageBytes = estimate.usage;
      }
      if (typeof estimate.quota === 'number' && Number.isFinite(estimate.quota) && estimate.quota > 0) {
        quotaTotalBytes = estimate.quota;
      }
      if (quotaUsageBytes !== null && quotaTotalBytes !== null && quotaTotalBytes > 0) {
        quotaPercent = Math.min(100, (quotaUsageBytes / quotaTotalBytes) * 100);
      }
    } catch {
      // Ignore estimate errors
    }
  }

  return {
    cacheBuckets,
    mediaCacheEntries,
    mediaCacheBytes,
    shellCacheEntries,
    shellCacheBytes,
    totalCacheStorageBytes,
    localStorageKeyCount: localStats.keyCount,
    localStorageBytes: localStats.bytes,
    sessionStorageKeyCount: sessionStats.keyCount,
    sessionStorageBytes: sessionStats.bytes,
    quotaUsageBytes,
    quotaTotalBytes,
    quotaPercent,
    measuredAtIso,
  };
}

export async function clearAdminMediaCaches(): Promise<void> {
  await clearMediaCacheStorage();
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const keys = await window.caches.keys();
      await Promise.allSettled(
        keys
          .filter((k) => k.startsWith('shansusdzar-hero-media'))
          .map((k) => window.caches.delete(k))
      );
    } catch {
      // Ignore cache deletion failures
    }
  }
}

export async function clearServiceWorkerShellCaches(): Promise<number> {
  if (typeof window === 'undefined' || !('caches' in window)) return 0;
  try {
    const keys = await window.caches.keys();
    const shellKeys = keys.filter(
      (k) => k.startsWith('shansusdzar-shell') || k === 'workbox-precache-v2'
    );
    await Promise.allSettled(shellKeys.map((k) => window.caches.delete(k)));
    return shellKeys.length;
  } catch {
    return 0;
  }
}

export function clearTemporarySessionCaches(clearCartAndOrderDraft?: () => void): void {
  clearCartAndOrderDraft?.();
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(ADMIN_PENDING_ROUTE_STORAGE_KEY);
    const toRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith('sdi-media-rev:')) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore sessionStorage errors
  }

  try {
    window.localStorage.removeItem(ADMIN_OTP_THROTTLE_STORAGE_KEY);
    removeLocalCacheItem('shansusdzar-order-customer-v1');
  } catch {
    // Ignore storage errors
  }
}

export async function runSmartAllBrowserCacheCleanup(
  clearCartAndOrderDraft?: () => void
): Promise<void> {
  await Promise.allSettled([
    clearAdminMediaCaches(),
    clearServiceWorkerShellCaches(),
  ]);
  clearTemporarySessionCaches(clearCartAndOrderDraft);
}
