-- Cloudflare D1 SQL Module: Akun Admin & RBAC (akun.json)
-- Database: data-shansusdzar (aab8b61d-c080-45f4-bc57-ec1b984559b1)
-- Overwrite-safe: menghapus tabel lama (jika ada) & menindih ulang struktur serta isi secara bersih.

PRAGMA defer_foreign_keys = ON;

DROP TABLE IF EXISTS admin_users;
DROP TABLE IF EXISTS pengguna_admin;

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

INSERT OR REPLACE INTO pengguna_admin (id, nama, email, password_hash, is_owner, divisi, akses_json, login_terakhir) VALUES ('usr-hilman', 'Hilman Aziz Napis', 'shansusdzar@gmail.com', '__REQUIRE_SCRYPT_PASSWORD_HASH__', 1, 'Pimpinan Studio', '[{"halaman":"proyek","krendensial":"editor"},{"halaman":"keuangan","krendensial":"editor"},{"halaman":"produk","krendensial":"editor"},{"halaman":"portofolio","krendensial":"editor"},{"halaman":"berita","krendensial":"editor"},{"halaman":"material","krendensial":"editor"},{"halaman":"faq","krendensial":"editor"},{"halaman":"profil-usaha","krendensial":"editor"},{"halaman":"pengguna","krendensial":"editor"}]', NULL);
INSERT OR REPLACE INTO pengguna_admin (id, nama, email, password_hash, is_owner, divisi, akses_json, login_terakhir) VALUES ('usr-katalog', 'Fajar Maulana', 'admin2@shansusdzar.com', '__REQUIRE_SCRYPT_PASSWORD_HASH__', 0, 'Produksi & Katalog', '[{"halaman":"proyek","krendensial":"hide"},{"halaman":"keuangan","krendensial":"hide"},{"halaman":"produk","krendensial":"editor"},{"halaman":"portofolio","krendensial":"view"},{"halaman":"berita","krendensial":"hide"},{"halaman":"material","krendensial":"hide"},{"halaman":"faq","krendensial":"hide"},{"halaman":"profil-usaha","krendensial":"hide"},{"halaman":"pengguna","krendensial":"hide"}]', '2026-11-19T14:20:00.000Z');
INSERT OR REPLACE INTO pengguna_admin (id, nama, email, password_hash, is_owner, divisi, akses_json, login_terakhir) VALUES ('usr-konten', 'Aisyah Rahma', 'admin3@shansusdzar.com', '__REQUIRE_SCRYPT_PASSWORD_HASH__', 0, 'Dokumentasi & Klien', '[{"halaman":"proyek","krendensial":"hide"},{"halaman":"keuangan","krendensial":"hide"},{"halaman":"produk","krendensial":"view"},{"halaman":"portofolio","krendensial":"editor"},{"halaman":"berita","krendensial":"editor"},{"halaman":"material","krendensial":"editor"},{"halaman":"faq","krendensial":"editor"},{"halaman":"profil-usaha","krendensial":"editor"},{"halaman":"pengguna","krendensial":"hide"}]', '2026-11-18T11:05:00.000Z');
INSERT OR REPLACE INTO pengguna_admin (id, nama, email, password_hash, is_owner, divisi, akses_json, login_terakhir) VALUES ('usr-viewer', 'Zaki Permana', 'admin4@shansusdzar.com', '__REQUIRE_SCRYPT_PASSWORD_HASH__', 0, 'Peninjau Internal', '[{"halaman":"proyek","krendensial":"view"},{"halaman":"keuangan","krendensial":"view"},{"halaman":"produk","krendensial":"view"},{"halaman":"portofolio","krendensial":"view"},{"halaman":"berita","krendensial":"view"},{"halaman":"material","krendensial":"view"},{"halaman":"faq","krendensial":"view"},{"halaman":"profil-usaha","krendensial":"view"},{"halaman":"pengguna","krendensial":"view"}]', NULL);

PRAGMA defer_foreign_keys = OFF;
