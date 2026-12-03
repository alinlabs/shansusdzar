-- Cloudflare D1 Full Overwrite-Safe Schema v1
-- Database: data-shansusdzar (aab8b61d-c080-45f4-bc57-ec1b984559b1)
-- Jalankan file schema.sql ini pertama kali untuk menghapus tabel lama dan membuat ulang seluruh tabel berbahasa Indonesia.

PRAGMA defer_foreign_keys = ON;

DROP TABLE IF EXISTS marketing_campaign_logs;
DROP TABLE IF EXISTS marketing_campaigns;
DROP TABLE IF EXISTS marketing_contacts;
DROP TABLE IF EXISTS social_media_plans;
DROP TABLE IF EXISTS custom_pricing_config;
DROP TABLE IF EXISTS seo_settings;
DROP TABLE IF EXISTS site_settings;
DROP TABLE IF EXISTS admin_activity_logs;
DROP TABLE IF EXISTS handover_certificates;
DROP TABLE IF EXISTS agreements;
DROP TABLE IF EXISTS delivery_orders;
DROP TABLE IF EXISTS work_orders;
DROP TABLE IF EXISTS quotations;
DROP TABLE IF EXISTS invoice_payments;
DROP TABLE IF EXISTS invoices;
DROP TABLE IF EXISTS artisan_contracts;
DROP TABLE IF EXISTS finance_transactions;
DROP TABLE IF EXISTS project_products;
DROP TABLE IF EXISTS projects;
DROP TABLE IF EXISTS storage_transparency_items;
DROP TABLE IF EXISTS color_palette;
DROP TABLE IF EXISTS color_palette_meta;
DROP TABLE IF EXISTS payment_scheme_stages;
DROP TABLE IF EXISTS payment_scheme_meta;
DROP TABLE IF EXISTS faqs;
DROP TABLE IF EXISTS material_specs;
DROP TABLE IF EXISTS news_articles;
DROP TABLE IF EXISTS portfolio_projects;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS catalog_meta;
DROP TABLE IF EXISTS operational_info;
DROP TABLE IF EXISTS workshop_highlights;
DROP TABLE IF EXISTS team_members;
DROP TABLE IF EXISTS about_content;
DROP TABLE IF EXISTS process_steps;
DROP TABLE IF EXISTS home_content;
DROP TABLE IF EXISTS bank_accounts;
DROP TABLE IF EXISTS business_profile;
DROP TABLE IF EXISTS analytics_route_meta;
DROP TABLE IF EXISTS analytics_monthly_archive;
DROP TABLE IF EXISTS analytics_daily_traffic;
DROP TABLE IF EXISTS admin_users;
DROP TABLE IF EXISTS schema_migrations;
DROP TABLE IF EXISTS berita_acara_serah_terima;
DROP TABLE IF EXISTS surat_perjanjian_kerja;
DROP TABLE IF EXISTS surat_jalan;
DROP TABLE IF EXISTS surat_perintah_kerja;
DROP TABLE IF EXISTS surat_penawaran;
DROP TABLE IF EXISTS pembayaran_invoice;
DROP TABLE IF EXISTS invoice_proyek;
DROP TABLE IF EXISTS kontrak_tukang;
DROP TABLE IF EXISTS transaksi_keuangan;
DROP TABLE IF EXISTS produk_proyek;
DROP TABLE IF EXISTS proyek;
DROP TABLE IF EXISTS transparansi_penyimpanan;
DROP TABLE IF EXISTS palet_warna;
DROP TABLE IF EXISTS meta_palet_warna;
DROP TABLE IF EXISTS tahap_skema_pembayaran;
DROP TABLE IF EXISTS meta_skema_pembayaran;
DROP TABLE IF EXISTS daftar_faq;
DROP TABLE IF EXISTS spesifikasi_material;
DROP TABLE IF EXISTS artikel_berita;
DROP TABLE IF EXISTS portofolio_proyek;
DROP TABLE IF EXISTS produk;
DROP TABLE IF EXISTS meta_katalog;
DROP TABLE IF EXISTS info_operasional;
DROP TABLE IF EXISTS sorotan_workshop;
DROP TABLE IF EXISTS anggota_tim;
DROP TABLE IF EXISTS konten_tentang;
DROP TABLE IF EXISTS tahapan_proses;
DROP TABLE IF EXISTS konten_beranda;
DROP TABLE IF EXISTS rekening_bank;
DROP TABLE IF EXISTS profil_usaha;
DROP TABLE IF EXISTS meta_rute_analitik;
DROP TABLE IF EXISTS arsip_bulanan_analitik;
DROP TABLE IF EXISTS sesi_aktif_analitik;
DROP TABLE IF EXISTS trafik_harian_analitik;
DROP TABLE IF EXISTS pengguna_admin;
DROP TABLE IF EXISTS sinkronisasi_versi;
DROP TABLE IF EXISTS migrasi_skema;

-- Cloudflare D1 (SQLite) Relational Schema v1
-- Shansus Dzar Indonesia — Skema Database Bahasa Indonesia (Sinkron JSON & Halaman Admin)

CREATE TABLE migrasi_skema (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sinkronisasi_versi (
  scope TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE profil_usaha (
  id TEXT PRIMARY KEY,
  nama_merek TEXT NOT NULL,
  draf_slogan TEXT NOT NULL,
  alamat_json TEXT NOT NULL,
  whatsapp_json TEXT NOT NULL,
  media_sosial_json TEXT NOT NULL,
  rekening_utama_json TEXT NOT NULL,
  draf_pemilik_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE rekening_bank (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES profil_usaha(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nama_bank TEXT NOT NULL,
  nama_lengkap_bank TEXT NOT NULL,
  kode_bank TEXT NOT NULL DEFAULT '',
  nomor_rekening TEXT NOT NULL,
  atas_nama TEXT NOT NULL,
  cabang TEXT NOT NULL DEFAULT '',
  logo_url TEXT NOT NULL DEFAULT '',
  aktif INTEGER NOT NULL DEFAULT 1 CHECK (aktif IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE konten_beranda (
  id TEXT PRIMARY KEY,
  label_hero TEXT NOT NULL,
  judul_hero TEXT NOT NULL,
  judul_hero_baris_dua TEXT NOT NULL,
  deskripsi_hero TEXT NOT NULL,
  deskripsi_hero_baris_dua TEXT NOT NULL,
  media_hero_json TEXT NOT NULL,
  label_portofolio TEXT NOT NULL,
  judul_portofolio TEXT NOT NULL,
  label_unggulan TEXT NOT NULL,
  judul_unggulan TEXT NOT NULL,
  label_proses TEXT NOT NULL,
  judul_proses TEXT NOT NULL,
  deskripsi_proses TEXT NOT NULL DEFAULT '',
  label_testimoni TEXT NOT NULL,
  judul_testimoni TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE tahapan_proses (
  id TEXT PRIMARY KEY,
  nomor TEXT NOT NULL,
  judul TEXT NOT NULL,
  deskripsi TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  gambar TEXT NOT NULL DEFAULT '',
  teks_alt_gambar TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE konten_tentang (
  id TEXT PRIMARY KEY,
  pengantar TEXT NOT NULL,
  gambar_workshop TEXT NOT NULL DEFAULT '',
  teks_alt_workshop TEXT NOT NULL DEFAULT '',
  daftar_paragraf_json TEXT NOT NULL,
  pernyataan_visi TEXT NOT NULL,
  daftar_misi_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE anggota_tim (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  inisial TEXT NOT NULL,
  jabatan TEXT NOT NULL,
  foto_profil TEXT NOT NULL DEFAULT '',
  teks_alt_foto TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE sorotan_workshop (
  id TEXT PRIMARY KEY,
  nilai TEXT NOT NULL,
  label TEXT NOT NULL,
  detail TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE info_operasional (
  id TEXT PRIMARY KEY,
  jam_operasional TEXT NOT NULL,
  catatan_jadwal_survei TEXT NOT NULL,
  estimasi_waktu_produksi TEXT NOT NULL,
  ringkasan_garansi TEXT NOT NULL,
  area_jangkauan_survei_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE meta_katalog (
  id TEXT PRIMARY KEY,
  versi_skema INTEGER NOT NULL DEFAULT 6,
  katalog_contoh INTEGER NOT NULL DEFAULT 0 CHECK (katalog_contoh IN (0, 1)),
  catatan TEXT NOT NULL DEFAULT '',
  diperbarui_pada TEXT NOT NULL
);

CREATE TABLE produk (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  kategori TEXT NOT NULL,
  deskripsi_singkat TEXT NOT NULL,
  gambar_sampul TEXT NOT NULL DEFAULT '',
  model_3d TEXT NOT NULL DEFAULT '',
  media_json TEXT NOT NULL,
  pilihan_warna_json TEXT NOT NULL DEFAULT '[]',
  referensi_ukuran_json TEXT NOT NULL,
  meter_lari INTEGER NOT NULL DEFAULT 0 CHECK (meter_lari IN (0, 1)),
  promo TEXT NOT NULL DEFAULT '',
  customisasi_json TEXT NOT NULL,
  include_json TEXT NOT NULL,
  harga_json TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE portofolio_proyek (
  id TEXT PRIMARY KEY,
  produk_id TEXT REFERENCES produk(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  slug TEXT NOT NULL UNIQUE,
  judul TEXT NOT NULL,
  kategori TEXT NOT NULL,
  cakupan TEXT NOT NULL,
  lokasi TEXT NOT NULL,
  tahun TEXT NOT NULL,
  durasi TEXT NOT NULL,
  dimensi_json TEXT NOT NULL,
  referensi_harga INTEGER,
  catatan_material TEXT NOT NULL,
  catatan_finishing TEXT NOT NULL,
  material_digunakan_json TEXT NOT NULL,
  deskripsi TEXT NOT NULL,
  tantangan TEXT NOT NULL,
  solusi TEXT NOT NULL,
  gambar_utama TEXT NOT NULL,
  galeri_gambar_json TEXT NOT NULL,
  teks_alt TEXT NOT NULL,
  tampil_di_beranda INTEGER NOT NULL DEFAULT 0 CHECK (tampil_di_beranda IN (0, 1)),
  ulasan_json TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE artikel_berita (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  judul TEXT NOT NULL,
  kategori TEXT NOT NULL,
  ringkasan TEXT NOT NULL,
  isi_json TEXT NOT NULL,
  gambar_sampul TEXT NOT NULL,
  teks_alt_sampul TEXT NOT NULL,
  tanggal_terbit TEXT NOT NULL,
  judul_seo TEXT NOT NULL,
  deskripsi_seo TEXT NOT NULL,
  kata_kunci_seo_json TEXT NOT NULL,
  unggulan INTEGER NOT NULL DEFAULT 0 CHECK (unggulan IN (0, 1)),
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE spesifikasi_material (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  kategori TEXT NOT NULL CHECK (kategori IN ('papan', 'finishing')),
  ketahanan_lembap INTEGER NOT NULL CHECK (ketahanan_lembap BETWEEN 0 AND 100),
  peringkat_keawetan INTEGER NOT NULL CHECK (peringkat_keawetan BETWEEN 0 AND 100),
  keterjangkauan INTEGER NOT NULL CHECK (keterjangkauan BETWEEN 0 AND 100),
  terbuat_dari TEXT NOT NULL DEFAULT '',
  kelebihan_json TEXT NOT NULL DEFAULT '[]',
  gambar_referensi TEXT NOT NULL DEFAULT '',
  cocok_untuk_json TEXT NOT NULL,
  ringkasan TEXT NOT NULL,
  tips_perawatan TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE daftar_faq (
  id TEXT PRIMARY KEY,
  kategori TEXT NOT NULL,
  pertanyaan TEXT NOT NULL,
  jawaban TEXT NOT NULL,
  urutan INTEGER NOT NULL DEFAULT 1,
  terbit INTEGER NOT NULL DEFAULT 1 CHECK (terbit IN (0, 1)),
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE meta_skema_pembayaran (
  id TEXT PRIMARY KEY,
  judul TEXT NOT NULL,
  catatan TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE tahap_skema_pembayaran (
  id TEXT PRIMARY KEY,
  urutan INTEGER NOT NULL,
  nama TEXT NOT NULL,
  tahap TEXT NOT NULL,
  persentase REAL NOT NULL CHECK (persentase >= 0 AND persentase <= 100),
  ketentuan TEXT NOT NULL
);

CREATE TABLE meta_palet_warna (
  id TEXT PRIMARY KEY,
  versi_skema INTEGER NOT NULL DEFAULT 1,
  diperbarui_pada TEXT NOT NULL,
  catatan TEXT NOT NULL DEFAULT ''
);

CREATE TABLE palet_warna (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  hex TEXT NOT NULL,
  catatan_nuansa TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE transparansi_penyimpanan (
  nama_kunci TEXT PRIMARY KEY,
  tujuan TEXT NOT NULL,
  kategori TEXT NOT NULL,
  masa_simpan TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE proyek (
  id TEXT PRIMARY KEY,
  nama_proyek TEXT NOT NULL,
  jenis_klien TEXT NOT NULL DEFAULT 'pribadi' CHECK (jenis_klien IN ('pribadi', 'perusahaan', 'instansi')),
  nama_klien TEXT NOT NULL,
  penanggung_jawab_klien TEXT NOT NULL DEFAULT '',
  jabatan_klien TEXT NOT NULL DEFAULT '',
  telepon_klien TEXT NOT NULL,
  alamat_json TEXT,
  nilai_kontrak INTEGER NOT NULL CHECK (nilai_kontrak >= 0),
  tanggal_mulai TEXT NOT NULL,
  tanggal_target_selesai TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Perencanaan', 'Produksi', 'Instalasi', 'Selesai')),
  dibuat_pada TEXT NOT NULL,
  tanggal_dokumen_json TEXT,
  detail_teknis_json TEXT,
  skema_pembayaran_json TEXT,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE produk_proyek (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  product_id TEXT REFERENCES produk(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  sort_order INTEGER NOT NULL DEFAULT 0,
  nama_produk TEXT NOT NULL DEFAULT '',
  dimensi TEXT NOT NULL,
  customisasi TEXT NOT NULL DEFAULT '',
  material TEXT NOT NULL DEFAULT '',
  finishing TEXT NOT NULL DEFAULT '',
  kode_warna TEXT NOT NULL DEFAULT '',
  tambahan_json TEXT NOT NULL DEFAULT '[]',
  spesifikasi_material TEXT NOT NULL,
  spesifikasi_manual INTEGER NOT NULL DEFAULT 0 CHECK (spesifikasi_manual IN (0, 1)),
  satuan TEXT NOT NULL DEFAULT '',
  jumlah INTEGER NOT NULL DEFAULT 1 CHECK (jumlah >= 1),
  harga_satuan INTEGER NOT NULL DEFAULT 0 CHECK (harga_satuan >= 0),
  harga_manual INTEGER NOT NULL DEFAULT 0 CHECK (harga_manual IN (0, 1))
);

CREATE TABLE transaksi_keuangan (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  tanggal TEXT NOT NULL,
  jenis TEXT NOT NULL CHECK (jenis IN ('pemasukan', 'pengeluaran')),
  kategori TEXT NOT NULL,
  judul TEXT NOT NULL,
  referensi_proyek TEXT NOT NULL,
  pihak_terkait TEXT NOT NULL,
  metode_pembayaran TEXT NOT NULL,
  nominal INTEGER NOT NULL CHECK (nominal >= 0),
  status TEXT NOT NULL CHECK (status IN ('Selesai', 'Tertunda')),
  catatan TEXT NOT NULL DEFAULT '',
  dibuat_pada TEXT NOT NULL,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE kontrak_tukang (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nomor_kontrak TEXT NOT NULL UNIQUE,
  tanggal_kontrak TEXT NOT NULL DEFAULT '',
  kota_penandatanganan TEXT NOT NULL DEFAULT 'Purwakarta',
  status TEXT NOT NULL CHECK (status IN ('Draf', 'Ditandatangani', 'Aktif', 'Selesai')),
  nama_proyek TEXT NOT NULL,
  nama_klien TEXT NOT NULL DEFAULT '',
  lokasi_proyek TEXT NOT NULL,
  nilai_proyek INTEGER NOT NULL CHECK (nilai_proyek >= 0),
  persentase_kontrak REAL NOT NULL CHECK (persentase_kontrak >= 0 AND persentase_kontrak <= 100),
  nilai_kontrak_tukang INTEGER NOT NULL CHECK (nilai_kontrak_tukang >= 0),
  perusahaan TEXT NOT NULL,
  nama_pemilik TEXT NOT NULL,
  jabatan_pemilik TEXT NOT NULL,
  telepon_pemilik TEXT NOT NULL,
  alamat_workshop TEXT NOT NULL,
  nama_perwakilan_tukang TEXT NOT NULL,
  jabatan_perwakilan_tukang TEXT NOT NULL,
  telepon_perwakilan_tukang TEXT NOT NULL,
  nomor_identitas_tukang TEXT NOT NULL DEFAULT '',
  alamat_perwakilan_tukang TEXT NOT NULL DEFAULT '',
  tanggal_mulai TEXT NOT NULL,
  tanggal_target_selesai TEXT NOT NULL,
  syarat_ketentuan TEXT NOT NULL DEFAULT '',
  catatan_tambahan TEXT NOT NULL DEFAULT '',
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE trafik_harian_analitik (
  tanggal TEXT PRIMARY KEY,
  pengunjung INTEGER NOT NULL DEFAULT 0,
  tayangan_halaman INTEGER NOT NULL DEFAULT 0,
  aksi_katalog INTEGER NOT NULL DEFAULT 0,
  konfigurasi_custom INTEGER NOT NULL DEFAULT 0,
  minat_pesanan INTEGER NOT NULL DEFAULT 0,
  rute_json TEXT NOT NULL
);

CREATE TABLE arsip_bulanan_analitik (
  kode_bulan TEXT PRIMARY KEY,
  pengunjung INTEGER NOT NULL DEFAULT 0,
  tayangan_halaman INTEGER NOT NULL DEFAULT 0,
  minat_pesanan INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE meta_rute_analitik (
  route_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  jalur TEXT NOT NULL,
  variabel_warna TEXT NOT NULL
);

CREATE TABLE sesi_aktif_analitik (
  session_hash TEXT PRIMARY KEY,
  tanggal_wib TEXT NOT NULL,
  rute_terakhir TEXT NOT NULL,
  pertama_terlihat_ms INTEGER NOT NULL,
  terlihat_terakhir_ms INTEGER NOT NULL
);

CREATE TABLE pengguna_admin (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  is_owner INTEGER NOT NULL DEFAULT 0 CHECK (is_owner IN (0, 1)),
  divisi TEXT NOT NULL,
  akses_json TEXT NOT NULL,
  login_terakhir TEXT
);

-- Dokumen Operasional Proyek & Keuangan (dibuat/dikelola dari Admin Proyek & Keuangan)
CREATE TABLE invoice_proyek (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nomor_invoice TEXT NOT NULL UNIQUE,
  nama_proyek TEXT NOT NULL,
  nama_klien TEXT NOT NULL,
  lokasi TEXT NOT NULL,
  nilai_total_kontrak INTEGER NOT NULL CHECK (nilai_total_kontrak >= 0),
  tanggal_jatuh_tempo TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Menunggu DP', 'Berjalan', 'Lunas')),
  catatan TEXT NOT NULL DEFAULT '',
  rincian_item_json TEXT,
  persen_pajak REAL,
  nominal_diskon INTEGER,
  catatan_rekening TEXT,
  skema_pembayaran_json TEXT,
  tanggal_termin_json TEXT,
  nomor_spk_referensi TEXT,
  nomor_bast_referensi TEXT,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE pembayaran_invoice (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES invoice_proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  tanggal TEXT NOT NULL,
  label TEXT NOT NULL,
  nominal INTEGER NOT NULL CHECK (nominal >= 0),
  metode_pembayaran TEXT NOT NULL,
  catatan TEXT NOT NULL DEFAULT ''
);

CREATE TABLE surat_penawaran (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nomor_penawaran TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE surat_perintah_kerja (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nomor_spk TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE surat_jalan (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nomor_surat_jalan TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE surat_perjanjian_kerja (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nomor_kontrak TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE TABLE berita_acara_serah_terima (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES proyek(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  nomor_bast TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  created_by_user_id TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_produk_kategori ON produk(kategori);
CREATE INDEX IF NOT EXISTS idx_produk_created_by ON produk(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_portofolio_produk_id ON portofolio_proyek(produk_id);
CREATE INDEX IF NOT EXISTS idx_portofolio_beranda ON portofolio_proyek(tampil_di_beranda);
CREATE INDEX IF NOT EXISTS idx_portofolio_created_by ON portofolio_proyek(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_berita_tanggal ON artikel_berita(tanggal_terbit DESC);
CREATE INDEX IF NOT EXISTS idx_berita_created_by ON artikel_berita(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_material_created_by ON spesifikasi_material(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_faq_created_by ON daftar_faq(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_proyek_status ON proyek(status);
CREATE INDEX IF NOT EXISTS idx_proyek_created_by ON proyek(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_produk_proyek_project ON produk_proyek(project_id);
CREATE INDEX IF NOT EXISTS idx_transaksi_project ON transaksi_keuangan(project_id);
CREATE INDEX IF NOT EXISTS idx_transaksi_tanggal ON transaksi_keuangan(tanggal DESC);
CREATE INDEX IF NOT EXISTS idx_transaksi_created_by ON transaksi_keuangan(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_kontrak_tukang_project ON kontrak_tukang(project_id);
CREATE INDEX IF NOT EXISTS idx_kontrak_tukang_created_by ON kontrak_tukang(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_invoice_proyek_project ON invoice_proyek(project_id);
CREATE INDEX IF NOT EXISTS idx_invoice_proyek_created_by ON invoice_proyek(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_pembayaran_invoice_id ON pembayaran_invoice(invoice_id);
CREATE INDEX IF NOT EXISTS idx_surat_penawaran_project ON surat_penawaran(project_id);
CREATE INDEX IF NOT EXISTS idx_surat_penawaran_created_by ON surat_penawaran(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_surat_spk_project ON surat_perintah_kerja(project_id);
CREATE INDEX IF NOT EXISTS idx_surat_spk_created_by ON surat_perintah_kerja(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_surat_jalan_project ON surat_jalan(project_id);
CREATE INDEX IF NOT EXISTS idx_surat_jalan_created_by ON surat_jalan(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_surat_pks_project ON surat_perjanjian_kerja(project_id);
CREATE INDEX IF NOT EXISTS idx_surat_pks_created_by ON surat_perjanjian_kerja(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_bast_project ON berita_acara_serah_terima(project_id);
CREATE INDEX IF NOT EXISTS idx_bast_created_by ON berita_acara_serah_terima(created_by_user_id);
CREATE INDEX IF NOT EXISTS idx_produk_lower_id ON produk(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_produk_lower_slug ON produk(LOWER(slug));
CREATE INDEX IF NOT EXISTS idx_portofolio_lower_id ON portofolio_proyek(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_portofolio_lower_slug ON portofolio_proyek(LOWER(slug));
CREATE INDEX IF NOT EXISTS idx_berita_lower_id ON artikel_berita(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_berita_lower_slug ON artikel_berita(LOWER(slug));
CREATE INDEX IF NOT EXISTS idx_material_lower_id ON spesifikasi_material(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_faq_lower_id ON daftar_faq(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_palet_lower_id ON palet_warna(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_tahap_skema_lower_id ON tahap_skema_pembayaran(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_pengguna_admin_lower_email ON pengguna_admin(LOWER(email));
CREATE INDEX IF NOT EXISTS idx_sesi_analitik_tanggal ON sesi_aktif_analitik(tanggal_wib);
CREATE INDEX IF NOT EXISTS idx_sesi_analitik_last_seen ON sesi_aktif_analitik(terlihat_terakhir_ms);

INSERT OR REPLACE INTO migrasi_skema (version, name) VALUES (1, 'cloudflare_d1_overwrite_safe_schema');

PRAGMA defer_foreign_keys = OFF;
