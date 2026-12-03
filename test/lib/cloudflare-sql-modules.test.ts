import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { REDACTED_PASSWORD_HASH_MARKER } from '../../src/lib/sql-migration';

const SQL_DIR = path.resolve(process.cwd(), 'cloudflare/sql');

const EXPECTED_MODULE_FILES = [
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
] as const;

const ACCOUNT_SCOPED_TABLES = [
  'produk',
  'portofolio_proyek',
  'artikel_berita',
  'spesifikasi_material',
  'daftar_faq',
  'proyek',
  'transaksi_keuangan',
  'kontrak_tukang',
  'invoice_proyek',
  'surat_penawaran',
  'surat_perintah_kerja',
  'surat_jalan',
  'surat_perjanjian_kerja',
  'berita_acara_serah_terima',
] as const;

const EXPECTED_INDONESIAN_TABLES = [
  'migrasi_skema',
  'sinkronisasi_versi',
  'pengguna_admin',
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
  'invoice_proyek',
  'pembayaran_invoice',
  'surat_penawaran',
  'surat_perintah_kerja',
  'surat_jalan',
  'surat_perjanjian_kerja',
  'berita_acara_serah_terima',
] as const;

function execSqlModuleSafely(db: DatabaseSync, sqlText: string): void {
  db.exec('BEGIN;');
  try {
    db.exec(sqlText);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

test('cloudflare/sql contains all 16 modular SQL files and every module executes cleanly in sequence', () => {
  const diskFiles = fs.readdirSync(SQL_DIR).filter((f) => f.endsWith('.sql')).sort();
  assert.deepEqual(diskFiles, [...EXPECTED_MODULE_FILES].sort());

  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');

  try {
    for (const fileName of EXPECTED_MODULE_FILES) {
      const sql = fs.readFileSync(path.join(SQL_DIR, fileName), 'utf8');
      assert.match(sql, /PRAGMA defer_foreign_keys = ON;/);
      assert.match(sql, /PRAGMA defer_foreign_keys = OFF;/);
      execSqlModuleSafely(db, sql);
    }

    const countOf = (table: string): number => {
      const row = db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get() as { total: number };
      return Number(row.total);
    };

    assert.equal(countOf('pengguna_admin'), 4);
    assert.equal(countOf('produk'), 20);
    assert.equal(countOf('portofolio_proyek'), 20);
    assert.equal(countOf('artikel_berita'), 9);
    assert.equal(countOf('spesifikasi_material') >= 5, true);
    assert.equal(countOf('daftar_faq') >= 5, true);
    assert.equal(countOf('tahap_skema_pembayaran'), 4);
    assert.equal(countOf('rekening_bank'), 2);
    assert.equal(countOf('proyek'), 5);
    assert.equal(countOf('transaksi_keuangan'), 13);
    assert.equal(countOf('kontrak_tukang'), 3);
    assert.equal(countOf('invoice_proyek'), 5);
    assert.equal(countOf('surat_penawaran') >= 1, true);
    assert.equal(countOf('surat_perintah_kerja') >= 1, true);
    assert.equal(countOf('surat_jalan') >= 1, true);
    assert.equal(countOf('surat_perjanjian_kerja') >= 1, true);
    assert.equal(countOf('berita_acara_serah_terima') >= 1, true);
    assert.equal(countOf('trafik_harian_analitik'), 0);
    assert.equal(countOf('arsip_bulanan_analitik'), 0);
    assert.equal(countOf('sesi_aktif_analitik'), 0);
    assert.equal(countOf('meta_rute_analitik'), 6);
  } finally {
    db.close();
  }
});

test('every account-scoped SQL table has created_by_user_id column and akun.sql contains zero plaintext passwords', () => {
  const akunSql = fs.readFileSync(path.join(SQL_DIR, 'akun.sql'), 'utf8');
  assert.ok(akunSql.includes(REDACTED_PASSWORD_HASH_MARKER));
  assert.equal(akunSql.includes("'admin123'"), false);
  assert.equal(akunSql.includes("'123'"), false);
  assert.equal(akunSql.includes('kata_sandi'), false);

  const db = new DatabaseSync(':memory:');
  try {
    execSqlModuleSafely(db, fs.readFileSync(path.join(SQL_DIR, 'schema.sql'), 'utf8'));
    for (const table of ACCOUNT_SCOPED_TABLES) {
      const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      assert.equal(
        cols.some((c) => c.name === 'created_by_user_id'),
        true,
        `Missing created_by_user_id column on ${table}`
      );
    }
  } finally {
    db.close();
  }
});

test('modular SQL files cleanly overwrite modified/drifted schemas when re-executed independently', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');

  try {
    for (const fileName of EXPECTED_MODULE_FILES) {
      execSqlModuleSafely(db, fs.readFileSync(path.join(SQL_DIR, fileName), 'utf8'));
    }

    // Simulasikan perubahan skema (kolom lama dihapus/ditambah, data diubah manual)
    db.exec('ALTER TABLE produk ADD COLUMN legacy_obsolete_col TEXT;');
    db.exec("DELETE FROM produk WHERE id = 'katalog-kitchen-set-01';");

    // Eksekusi ulang modul produk.sql saja untuk menindih tabel dan data produk
    const produkSql = fs.readFileSync(path.join(SQL_DIR, 'produk.sql'), 'utf8');
    execSqlModuleSafely(db, produkSql);

    const cols = db.prepare('PRAGMA table_info(produk)').all() as Array<{ name: string }>;
    assert.equal(
      cols.some((c) => c.name === 'legacy_obsolete_col'),
      false,
      'Obsolete column must be removed when produk.sql is re-executed'
    );

    const totalProducts = (db.prepare('SELECT COUNT(*) AS total FROM produk').get() as { total: number })
      .total;
    assert.equal(Number(totalProducts), 20);

    // Simulasikan skema proyek + relasi produk_proyek ditindih ulang setelah drift
    db.exec('ALTER TABLE proyek ADD COLUMN old_notes TEXT;');
    execSqlModuleSafely(db, fs.readFileSync(path.join(SQL_DIR, 'proyek.sql'), 'utf8'));
    const projectCols = db.prepare('PRAGMA table_info(proyek)').all() as Array<{ name: string }>;
    assert.equal(projectCols.some((c) => c.name === 'old_notes'), false);
    const totalProjects = (db.prepare('SELECT COUNT(*) AS total FROM proyek').get() as { total: number })
      .total;
    assert.equal(Number(totalProjects), 5);
  } finally {
    db.close();
  }
});

test('cloudflare/schema.sql drops all legacy English & SEO/Marketing tables and has 1-to-1 parity with cloudflare/sql/*', () => {
  const legacyTables = [
    'schema_migrations',
    'admin_users',
    'business_profile',
    'bank_accounts',
    'home_content',
    'process_steps',
    'about_content',
    'team_members',
    'workshop_highlights',
    'operational_info',
    'catalog_meta',
    'products',
    'portfolio_projects',
    'news_articles',
    'material_specs',
    'faqs',
    'payment_scheme_meta',
    'payment_scheme_stages',
    'color_palette_meta',
    'color_palette',
    'storage_transparency_items',
    'projects',
    'project_products',
    'finance_transactions',
    'artisan_contracts',
    'analytics_daily_traffic',
    'analytics_monthly_archive',
    'analytics_route_meta',
    'invoices',
    'invoice_payments',
    'quotations',
    'work_orders',
    'delivery_orders',
    'agreements',
    'handover_certificates',
    'seo_settings',
    'social_media_plans',
    'marketing_contacts',
    'marketing_campaigns',
    'marketing_campaign_logs',
    'site_settings',
    'custom_pricing_config',
    'admin_activity_logs',
  ];

  const rootSchemaSql = fs.readFileSync(path.resolve(process.cwd(), 'cloudflare/schema.sql'), 'utf8');
  const rootSeedSql = fs.readFileSync(path.resolve(process.cwd(), 'cloudflare/seed.sql'), 'utf8');

  // 1. Jalankan schema.sql + seed.sql di atas DB yang sudah berisi tabel legacy Inggris & SEO/Marketing
  const rootDb = new DatabaseSync(':memory:');
  rootDb.exec('PRAGMA foreign_keys = ON;');
  try {
    for (const legacy of legacyTables) {
      rootDb.exec(`CREATE TABLE ${legacy} (id TEXT PRIMARY KEY);`);
    }
    execSqlModuleSafely(rootDb, rootSchemaSql);
    execSqlModuleSafely(rootDb, rootSeedSql);

    const rootTableRows = rootDb
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as Array<{ name: string }>;
    const rootTables = rootTableRows.map((r) => r.name);

    for (const legacy of legacyTables) {
      assert.equal(rootTables.includes(legacy), false, `Legacy table should have been dropped: ${legacy}`);
    }
    assert.deepEqual(rootTables, [...EXPECTED_INDONESIAN_TABLES].sort());

    // 2. Jalankan seluruh modul cloudflare/sql/*.sql pada DB kedua dan bandingkan 1-to-1
    const modDb = new DatabaseSync(':memory:');
    modDb.exec('PRAGMA foreign_keys = ON;');
    try {
      for (const fileName of EXPECTED_MODULE_FILES) {
        execSqlModuleSafely(modDb, fs.readFileSync(path.join(SQL_DIR, fileName), 'utf8'));
      }
      const modTableRows = modDb
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        .all() as Array<{ name: string }>;
      const modTables = modTableRows.map((r) => r.name);

      assert.deepEqual(modTables, rootTables);

      for (const table of rootTables) {
        const rootCount = Number(
          (rootDb.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c
        );
        const modCount = Number(
          (modDb.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c
        );
        assert.equal(
          modCount,
          rootCount,
          `Row count parity mismatch on table ${table}: schema+seed=${rootCount} vs sql/*=${modCount}`
        );
      }
    } finally {
      modDb.close();
    }
  } finally {
    rootDb.close();
  }
});

