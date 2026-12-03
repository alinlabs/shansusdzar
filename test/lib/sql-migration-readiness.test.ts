import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { DATA_ROUTE_MANIFEST } from '../../src/lib/data-sources';
import {
  CLOUDFLARE_D1_SCHEMA_SQL,
  D1_SCHEMA_VERSION,
  OFFLINE_SEED_DATASETS,
  REDACTED_PASSWORD_HASH_MARKER,
  auditJsonDataReadiness,
  generateD1SeedSql,
} from '../../src/lib/sql-migration';
import { loadSqlSeedFixtures } from '../helpers/sql-test-fixtures';

test('DATA_ROUTE_MANIFEST covers SQL tables defined in cloudflare/schema.sql and populated in cloudflare/seed.sql', () => {
  const schemaSql = fs.readFileSync(path.resolve(process.cwd(), 'cloudflare/schema.sql'), 'utf8');
  const seedSql = fs.readFileSync(path.resolve(process.cwd(), 'cloudflare/seed.sql'), 'utf8');

  assert.equal(DATA_ROUTE_MANIFEST.length, 14);
  for (const entry of DATA_ROUTE_MANIFEST) {
    assert.ok(entry.sqlTables.length > 0, `${entry.resource} must declare sqlTables`);
    for (const table of entry.sqlTables) {
      assert.equal(
        schemaSql.includes(`CREATE TABLE ${table} (`) ||
          schemaSql.includes(`CREATE TABLE IF NOT EXISTS ${table} (`),
        true,
        `Missing table ${table} in cloudflare/schema.sql for resource ${entry.resource}`
      );
      if (
        table !== 'trafik_harian_analitik' &&
        table !== 'arsip_bulanan_analitik' &&
        table !== 'sesi_aktif_analitik'
      ) {
        assert.equal(
          seedSql.includes(`INSERT OR REPLACE INTO ${table} (`) ||
            seedSql.includes(`INSERT INTO ${table} (`),
          true,
          `Missing seed rows for table ${table} in cloudflare/seed.sql for resource ${entry.resource}`
        );
      }
    }
  }

  const adminUsersRoute = DATA_ROUTE_MANIFEST.find((d) => d.resource === 'admin-users');
  assert.ok(adminUsersRoute);
  assert.equal(adminUsersRoute.visibility, 'private');
  assert.equal(adminUsersRoute.containsSensitiveCredentials, true);
});

test('auditJsonDataReadiness validates all 14 JSON datasets, foreign keys, math, dates, and local asset files with 0 errors', async () => {
  const report = auditJsonDataReadiness();
  assert.equal(report.errorCount, 0, JSON.stringify(report.issues, null, 2));
  assert.equal(report.readyForSqlMigration, true);
  assert.equal(report.datasetCounts.products, 20);
  assert.equal(report.datasetCounts.portfolio, 20);
  assert.equal(report.datasetCounts.news, 9);
  assert.equal(report.datasetCounts.paymentStages, 4);
  assert.equal(report.datasetCounts.bankAccounts, 2);

  // Pastikan seluruh jalur aset lokal di SQL seed benar-benar ada di public/
  const fixtures = await loadSqlSeedFixtures();
  assert.equal(fixtures.products.length, 20);
  assert.equal(fixtures.portfolioProjects.length, 20);
  assert.equal(fixtures.newsArticles.length, 9);
  assert.equal(fixtures.paymentScheme.tahapan.length, 4);
  assert.ok(fixtures.colorPalette.length >= 8);
  assert.ok(fixtures.storageTransparency.length > 0);

  const sqlJsonText = JSON.stringify(fixtures.publicBootstrap);
  const localAssetMatches = sqlJsonText.match(/\/[a-z0-9\-_/]+\.(?:webp|png|webm|glb)/gi) ?? [];
  const uniquePaths = Array.from(new Set(localAssetMatches));
  assert.ok(uniquePaths.length > 0);
  for (const relPath of uniquePaths) {
    const absPath = path.resolve(process.cwd(), 'public', relPath.replace(/^\/+/, ''));
    assert.equal(fs.existsSync(absPath), true, `Missing referenced SQL asset in public/: ${relPath}`);
  }
});

test('CLOUDFLARE_D1_SCHEMA_SQL defines normalized tables, foreign keys, indexes, and no plaintext password column', () => {
  assert.match(CLOUDFLARE_D1_SCHEMA_SQL, new RegExp(`Schema v${D1_SCHEMA_VERSION}`));
  const requiredTables = [
    'migrasi_skema',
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
  ];

  for (const table of requiredTables) {
    assert.ok(
      CLOUDFLARE_D1_SCHEMA_SQL.includes(`CREATE TABLE IF NOT EXISTS ${table} `),
      `Missing table definition: ${table}`
    );
  }

  const removedTables = [
    'seo_settings',
    'social_media_plans',
    'marketing_contacts',
    'marketing_campaigns',
    'marketing_campaign_logs',
    'site_settings',
    'custom_pricing_config',
    'admin_activity_logs',
  ];
  for (const removed of removedTables) {
    assert.equal(
      CLOUDFLARE_D1_SCHEMA_SQL.includes(`CREATE TABLE IF NOT EXISTS ${removed}`),
      false,
      `In-dev/removed table must not exist in schema: ${removed}`
    );
  }

  assert.equal(CLOUDFLARE_D1_SCHEMA_SQL.includes('kata_sandi'), false);
  assert.ok(CLOUDFLARE_D1_SCHEMA_SQL.includes('password_hash TEXT NOT NULL'));
  assert.ok(CLOUDFLARE_D1_SCHEMA_SQL.includes('CREATE INDEX IF NOT EXISTS'));
});

test('generateD1SeedSql produces deterministic inserts, escapes quotes safely, and redacts plaintext admin passwords', () => {
  const sql = generateD1SeedSql();
  assert.ok(sql.includes('INSERT OR REPLACE INTO profil_usaha'));
  assert.ok(sql.includes("'bank-bsi-kedua'"));
  assert.ok(sql.includes("'termin-dp'"));
  assert.ok(sql.includes("'katalog-kitchen-set-01'"));
  assert.ok(sql.includes("'auto-pks-K-003'"));
  assert.ok(sql.includes(REDACTED_PASSWORD_HASH_MARKER));
  assert.equal(sql.includes('seo_settings'), false);
  assert.equal(sql.includes('marketing_contacts'), false);

  // Kata sandi contoh plaintext dari akun.json TIDAK boleh muncul dalam output SQL
  assert.equal(sql.includes("'admin123'"), false);
  assert.equal(sql.includes("'123'"), false);

  // Pastikan karakter kutip tunggal di-escape menjadi ''
  const customWithQuote = structuredClone(OFFLINE_SEED_DATASETS);
  customWithQuote.faq[0].pertanyaan = "Apa standar papan 18 mm's workshop?";
  const escapedSql = generateD1SeedSql({ datasets: customWithQuote, wrapInTransaction: true });
  assert.ok(escapedSql.includes("18 mm''s workshop"));
  assert.ok(escapedSql.includes('BEGIN TRANSACTION;'));
  assert.ok(escapedSql.includes('COMMIT;'));
});
