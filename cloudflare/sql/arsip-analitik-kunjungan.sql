-- Cloudflare D1 SQL Module: Analitik Kunjungan Harian, Arsip Bulanan, & Meta Rute (arsip-analitik-kunjungan.json)
-- Database: data-shansusdzar (aab8b61d-c080-45f4-bc57-ec1b984559b1)
-- Overwrite-safe: menghapus tabel lama (jika ada) & menindih ulang struktur serta isi secara bersih.

PRAGMA defer_foreign_keys = ON;

DROP TABLE IF EXISTS analytics_daily_traffic;
DROP TABLE IF EXISTS analytics_monthly_archive;
DROP TABLE IF EXISTS analytics_route_meta;
DROP TABLE IF EXISTS trafik_harian_analitik;
DROP TABLE IF EXISTS arsip_bulanan_analitik;
DROP TABLE IF EXISTS meta_rute_analitik;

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

INSERT OR REPLACE INTO arsip_bulanan_analitik (kode_bulan, pengunjung, tayangan_halaman, minat_pesanan) VALUES ('2026-09', 1085, 3140, 64);
INSERT OR REPLACE INTO arsip_bulanan_analitik (kode_bulan, pengunjung, tayangan_halaman, minat_pesanan) VALUES ('2026-10', 1320, 3890, 82);
INSERT OR REPLACE INTO arsip_bulanan_analitik (kode_bulan, pengunjung, tayangan_halaman, minat_pesanan) VALUES ('2026-11', 1495, 4420, 96);
INSERT OR REPLACE INTO meta_rute_analitik (route_key, label, jalur, variabel_warna) VALUES ('beranda', 'Beranda Utama', '/', 'var(--chart-1)');
INSERT OR REPLACE INTO meta_rute_analitik (route_key, label, jalur, variabel_warna) VALUES ('katalog', 'Produk Furniture', '/produk', 'var(--chart-2)');
INSERT OR REPLACE INTO meta_rute_analitik (route_key, label, jalur, variabel_warna) VALUES ('portofolio', 'Portofolio Proyek', '/portofolio', 'var(--chart-3)');
INSERT OR REPLACE INTO meta_rute_analitik (route_key, label, jalur, variabel_warna) VALUES ('informasi', 'Berita, Material & Tentang', '/berita · /tentang', 'var(--chart-4)');
INSERT OR REPLACE INTO meta_rute_analitik (route_key, label, jalur, variabel_warna) VALUES ('custom', 'Custom Interior', '/produk/custom', 'var(--chart-5)');
INSERT OR REPLACE INTO meta_rute_analitik (route_key, label, jalur, variabel_warna) VALUES ('pesanan', 'Halaman Pesanan & PDF', '/pesanan', 'var(--chart-6)');

PRAGMA defer_foreign_keys = OFF;
