-- Cloudflare D1 SQL Module: Palet Pilihan Warna (pilihan-warna.json)
-- Database: data-shansusdzar (aab8b61d-c080-45f4-bc57-ec1b984559b1)
-- Overwrite-safe: menghapus tabel lama (jika ada) & menindih ulang struktur serta isi secara bersih.

PRAGMA defer_foreign_keys = ON;

DROP TABLE IF EXISTS color_palette_meta;
DROP TABLE IF EXISTS color_palette;
DROP TABLE IF EXISTS meta_palet_warna;
DROP TABLE IF EXISTS palet_warna;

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

INSERT OR REPLACE INTO meta_palet_warna (id, versi_skema, diperbarui_pada, catatan) VALUES ('default', 1, '2026-11-22', 'Palet warna umum yang berlaku untuk seluruh produk katalog dan custom interior Shansus Dzar Indonesia.');
INSERT OR REPLACE INTO palet_warna (id, nama, hex, catatan_nuansa, sort_order) VALUES ('gading-hangat', 'Gading Hangat', '#EAE5DC', 'Terang netral', 1);
INSERT OR REPLACE INTO palet_warna (id, nama, hex, catatan_nuansa, sort_order) VALUES ('gandum-alami', 'Gandum Alami', '#D8CFC2', 'Hangat lembut', 2);
INSERT OR REPLACE INTO palet_warna (id, nama, hex, catatan_nuansa, sort_order) VALUES ('abu-batu', 'Abu Batu', '#999697', 'Abu netral', 3);
INSERT OR REPLACE INTO palet_warna (id, nama, hex, catatan_nuansa, sort_order) VALUES ('kayu-muda', 'Kayu Muda', '#C2A382', 'Nuansa kayu hangat', 4);
INSERT OR REPLACE INTO palet_warna (id, nama, hex, catatan_nuansa, sort_order) VALUES ('walnut-tua', 'Cokelat Walnut', '#634E3F', 'Gelap elegan', 5);
INSERT OR REPLACE INTO palet_warna (id, nama, hex, catatan_nuansa, sort_order) VALUES ('zaitun-redup', 'Zaitun Redup', '#767969', 'Aksen bumi tenang', 6);
INSERT OR REPLACE INTO palet_warna (id, nama, hex, catatan_nuansa, sort_order) VALUES ('arang-hangat', 'Arang Hangat', '#494641', 'Gelap arsitektural', 7);
INSERT OR REPLACE INTO palet_warna (id, nama, hex, catatan_nuansa, sort_order) VALUES ('grafit-gelap', 'Grafit Gelap', '#2D2C29', 'Kontras tegas', 8);

PRAGMA defer_foreign_keys = OFF;
