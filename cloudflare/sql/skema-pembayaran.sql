-- Cloudflare D1 SQL Module: Skema Pembayaran Termin Proyek (skema-pembayaran.json)
-- Database: data-shansusdzar (aab8b61d-c080-45f4-bc57-ec1b984559b1)
-- Overwrite-safe: menghapus tabel lama (jika ada) & menindih ulang struktur serta isi secara bersih.

PRAGMA defer_foreign_keys = ON;

DROP TABLE IF EXISTS payment_scheme_meta;
DROP TABLE IF EXISTS payment_scheme_stages;
DROP TABLE IF EXISTS meta_skema_pembayaran;
DROP TABLE IF EXISTS tahap_skema_pembayaran;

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

INSERT OR REPLACE INTO meta_skema_pembayaran (id, judul, catatan, updated_at) VALUES ('default', 'Skema Pembayaran Shansus Dzar Indonesia', 'Pembayaran dilakukan bertahap sesuai progres pengerjaan dan hanya sah melalui rekening resmi yang tercantum pada invoice workshop.', '2026-11-25T09:00:00.000Z');
INSERT OR REPLACE INTO tahap_skema_pembayaran (id, urutan, nama, tahap, persentase, ketentuan) VALUES ('termin-dp', 1, 'Termin 1 : Down Payment', 'Down Payment', 30, 'Saat kontrak ditandatangani dan disepakati.');
INSERT OR REPLACE INTO tahap_skema_pembayaran (id, urutan, nama, tahap, persentase, ketentuan) VALUES ('termin-produksi', 2, 'Termin 2 : Progress Produksi', 'Progress Produksi', 40, 'Saat produksi sudah berjalan 50% progress.');
INSERT OR REPLACE INTO tahap_skema_pembayaran (id, urutan, nama, tahap, persentase, ketentuan) VALUES ('termin-pra-instalasi', 3, 'Termin 3 : Pra-Instalasi', 'Pra-Instalasi', 20, 'Setelah produksi selesai dan siap diinstal atau sebelum diinstal.');
INSERT OR REPLACE INTO tahap_skema_pembayaran (id, urutan, nama, tahap, persentase, ketentuan) VALUES ('termin-bast', 4, 'Termin 4 : Serah Terima', 'Serah Terima', 10, 'Sebagai masa tunggu revisi atau perbaikan, dibayar saat penandatanganan BAST.');

PRAGMA defer_foreign_keys = OFF;
