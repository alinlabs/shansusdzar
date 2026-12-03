export const D1_SCHEMA_VERSION = 1;

export type DataResourceKey =
  | 'products'
  | 'portfolio'
  | 'news'
  | 'materials'
  | 'faqs'
  | 'payment-scheme'
  | 'colors'
  | 'business'
  | 'storage-transparency'
  | 'projects'
  | 'transactions'
  | 'artisan-contracts'
  | 'analytics'
  | 'admin-users';

export type RuntimeDataResourceKey =
  | 'invoices'
  | 'quotations'
  | 'work-orders'
  | 'delivery-orders'
  | 'agreements'
  | 'handover-certificates';

export type CrudDataResourceKey = DataResourceKey | RuntimeDataResourceKey;

export const CLOUDFLARE_WORKER_ORIGIN = 'https://app.shansusdzar.workers.dev';

export type DataResourceVisibility = 'public' | 'private';

export interface DataRouteDescriptor {
  resource: DataResourceKey;
  sourceFile: string;
  endpoint: `/api/data/${DataResourceKey}`;
  sqlTables: readonly string[];
  localCacheKey: string | null;
  visibility: DataResourceVisibility;
  itemKey: 'id' | 'namaKunci' | null;
  containsSensitiveCredentials?: boolean;
}

export const DATA_ROUTE_MANIFEST: readonly DataRouteDescriptor[] = [
  {
    resource: 'products',
    sourceFile: 'src/data/produk.json',
    endpoint: '/api/data/products',
    sqlTables: ['meta_katalog', 'produk'],
    localCacheKey: 'shansusdzar-cms-v1',
    visibility: 'public',
    itemKey: 'id',
  },
  {
    resource: 'portfolio',
    sourceFile: 'src/data/portofolio.json',
    endpoint: '/api/data/portfolio',
    sqlTables: ['portofolio_proyek'],
    localCacheKey: 'shansusdzar-cms-v1',
    visibility: 'public',
    itemKey: 'id',
  },
  {
    resource: 'news',
    sourceFile: 'src/data/artikel-berita.json',
    endpoint: '/api/data/news',
    sqlTables: ['artikel_berita'],
    localCacheKey: 'shansusdzar-cms-v1',
    visibility: 'public',
    itemKey: 'id',
  },
  {
    resource: 'materials',
    sourceFile: 'src/data/spesifikasi-material.json',
    endpoint: '/api/data/materials',
    sqlTables: ['spesifikasi_material'],
    localCacheKey: 'shansusdzar-cms-v1',
    visibility: 'public',
    itemKey: 'id',
  },
  {
    resource: 'faqs',
    sourceFile: 'src/data/faq.json',
    endpoint: '/api/data/faqs',
    sqlTables: ['daftar_faq'],
    localCacheKey: 'shansusdzar-cms-v1',
    visibility: 'public',
    itemKey: 'id',
  },
  {
    resource: 'payment-scheme',
    sourceFile: 'src/data/skema-pembayaran.json',
    endpoint: '/api/data/payment-scheme',
    sqlTables: ['meta_skema_pembayaran', 'tahap_skema_pembayaran'],
    localCacheKey: 'shansusdzar-cms-v1',
    visibility: 'public',
    itemKey: 'id',
  },
  {
    resource: 'colors',
    sourceFile: 'src/data/pilihan-warna.json',
    endpoint: '/api/data/colors',
    sqlTables: ['meta_palet_warna', 'palet_warna'],
    localCacheKey: 'shansusdzar-cms-v1',
    visibility: 'public',
    itemKey: 'id',
  },
  {
    resource: 'business',
    sourceFile: 'src/data/bisnis.json',
    endpoint: '/api/data/business',
    sqlTables: [
      'profil_usaha',
      'rekening_bank',
      'konten_beranda',
      'tahapan_proses',
      'konten_tentang',
      'anggota_tim',
      'sorotan_workshop',
      'info_operasional',
    ],
    localCacheKey: 'shansusdzar-cms-v1',
    visibility: 'public',
    itemKey: null,
  },
  {
    resource: 'storage-transparency',
    sourceFile: 'src/data/transparansi-penyimpanan.json',
    endpoint: '/api/data/storage-transparency',
    sqlTables: ['transparansi_penyimpanan'],
    localCacheKey: 'shansusdzar-cms-v1',
    visibility: 'public',
    itemKey: 'namaKunci',
  },
  {
    resource: 'projects',
    sourceFile: 'src/data/proyek.json',
    endpoint: '/api/data/projects',
    sqlTables: ['proyek', 'produk_proyek'],
    localCacheKey: 'shansusdzar-projects-v1',
    visibility: 'private',
    itemKey: 'id',
  },
  {
    resource: 'transactions',
    sourceFile: 'src/data/transaksi.json',
    endpoint: '/api/data/transactions',
    sqlTables: ['transaksi_keuangan'],
    localCacheKey: 'shansusdzar-finance-v1',
    visibility: 'private',
    itemKey: 'id',
  },
  {
    resource: 'artisan-contracts',
    sourceFile: 'src/data/kontrak-tukang.json',
    endpoint: '/api/data/artisan-contracts',
    sqlTables: ['kontrak_tukang'],
    localCacheKey: 'shansusdzar-documents-v1',
    visibility: 'private',
    itemKey: 'id',
  },
  {
    resource: 'analytics',
    sourceFile: 'src/data/arsip-analitik-kunjungan.json',
    endpoint: '/api/data/analytics',
    sqlTables: ['trafik_harian_analitik', 'arsip_bulanan_analitik', 'meta_rute_analitik', 'sesi_aktif_analitik'],
    localCacheKey: null,
    visibility: 'private',
    itemKey: null,
  },
  {
    resource: 'admin-users',
    sourceFile: 'src/data/akun.json',
    endpoint: '/api/data/admin-users',
    sqlTables: ['pengguna_admin'],
    localCacheKey: 'shansusdzar-admin-auth-v1',
    visibility: 'private',
    itemKey: 'id',
    containsSensitiveCredentials: true,
  },
] as const;

const ROUTE_BY_RESOURCE = new Map<string, DataRouteDescriptor>(
  DATA_ROUTE_MANIFEST.map((entry) => [entry.resource, entry])
);

export function getDataRouteDescriptor(resource: string): DataRouteDescriptor | null {
  const normalized = resource.trim().toLowerCase();
  return ROUTE_BY_RESOURCE.get(normalized) ?? null;
}

export function listPublicDataRoutes(): DataRouteDescriptor[] {
  return DATA_ROUTE_MANIFEST.filter(
    (entry) => entry.visibility === 'public' && !entry.containsSensitiveCredentials
  );
}

export const RUNTIME_DATA_ROUTES: readonly {
  resource: RuntimeDataResourceKey;
  endpoint: `/api/data/${RuntimeDataResourceKey}`;
  sqlTables: readonly string[];
  localCacheKey: string;
  itemKey: 'id';
}[] = [
  {
    resource: 'invoices',
    endpoint: '/api/data/invoices',
    sqlTables: ['invoice_proyek', 'pembayaran_invoice'],
    localCacheKey: 'shansusdzar-finance-v1',
    itemKey: 'id',
  },
  {
    resource: 'quotations',
    endpoint: '/api/data/quotations',
    sqlTables: ['surat_penawaran'],
    localCacheKey: 'shansusdzar-documents-v1',
    itemKey: 'id',
  },
  {
    resource: 'work-orders',
    endpoint: '/api/data/work-orders',
    sqlTables: ['surat_perintah_kerja'],
    localCacheKey: 'shansusdzar-documents-v1',
    itemKey: 'id',
  },
  {
    resource: 'delivery-orders',
    endpoint: '/api/data/delivery-orders',
    sqlTables: ['surat_jalan'],
    localCacheKey: 'shansusdzar-documents-v1',
    itemKey: 'id',
  },
  {
    resource: 'agreements',
    endpoint: '/api/data/agreements',
    sqlTables: ['surat_perjanjian_kerja'],
    localCacheKey: 'shansusdzar-documents-v1',
    itemKey: 'id',
  },
  {
    resource: 'handover-certificates',
    endpoint: '/api/data/handover-certificates',
    sqlTables: ['berita_acara_serah_terima'],
    localCacheKey: 'shansusdzar-documents-v1',
    itemKey: 'id',
  },
] as const;

export const PUBLIC_BOOTSTRAP_SQL_TABLES: readonly string[] = [
  'profil_usaha',
  'rekening_bank',
  'konten_beranda',
  'tahapan_proses',
  'konten_tentang',
  'anggota_tim',
  'sorotan_workshop',
  'info_operasional',
  'meta_katalog',
  'produk',
  'portofolio_proyek',
  'artikel_berita',
  'spesifikasi_material',
  'daftar_faq',
  'meta_skema_pembayaran',
  'tahap_skema_pembayaran',
  'meta_palet_warna',
  'palet_warna',
  'transparansi_penyimpanan',
  'arsip_bulanan_analitik',
  'meta_rute_analitik',
] as const;

export const ADMIN_BOOTSTRAP_SQL_TABLES: readonly string[] = [
  'proyek',
  'produk_proyek',
  'transaksi_keuangan',
  'invoice_proyek',
  'pembayaran_invoice',
  'kontrak_tukang',
  'surat_penawaran',
  'surat_perintah_kerja',
  'surat_jalan',
  'surat_perjanjian_kerja',
  'berita_acara_serah_terima',
  'trafik_harian_analitik',
  'arsip_bulanan_analitik',
  'pengguna_admin',
  'meta_skema_pembayaran',
  'tahap_skema_pembayaran',
] as const;

export const ALL_SCHEMA_SQL_TABLES: readonly string[] = [
  'migrasi_skema',
  'sinkronisasi_versi',
  'profil_usaha',
  'rekening_bank',
  'konten_beranda',
  'tahapan_proses',
  'konten_tentang',
  'anggota_tim',
  'sorotan_workshop',
  'info_operasional',
  'meta_katalog',
  'produk',
  'portofolio_proyek',
  'artikel_berita',
  'spesifikasi_material',
  'daftar_faq',
  'meta_skema_pembayaran',
  'tahap_skema_pembayaran',
  'meta_palet_warna',
  'palet_warna',
  'transparansi_penyimpanan',
  'proyek',
  'produk_proyek',
  'transaksi_keuangan',
  'kontrak_tukang',
  'trafik_harian_analitik',
  'arsip_bulanan_analitik',
  'meta_rute_analitik',
  'sesi_aktif_analitik',
  'pengguna_admin',
  'invoice_proyek',
  'pembayaran_invoice',
  'surat_penawaran',
  'surat_perintah_kerja',
  'surat_jalan',
  'surat_perjanjian_kerja',
  'berita_acara_serah_terima',
] as const;

const RUNTIME_ROUTE_BY_RESOURCE = new Map<string, (typeof RUNTIME_DATA_ROUTES)[number]>(
  RUNTIME_DATA_ROUTES.map((entry) => [entry.resource, entry])
);

export function getResourceSqlTables(resource: string): readonly string[] {
  const normalized = resource.trim().toLowerCase();
  if (normalized === 'bootstrap') {
    return PUBLIC_BOOTSTRAP_SQL_TABLES;
  }
  if (normalized === 'admin-bootstrap') {
    return ADMIN_BOOTSTRAP_SQL_TABLES;
  }
  const primary = ROUTE_BY_RESOURCE.get(normalized);
  if (primary) {
    return primary.sqlTables;
  }
  const runtime = RUNTIME_ROUTE_BY_RESOURCE.get(normalized);
  if (runtime) {
    return runtime.sqlTables;
  }
  return normalized ? [normalized] : [];
}

