-- Cloudflare D1 SQL Module: Transparansi Penyimpanan Browser (transparansi-penyimpanan.json)
-- Database: data-shansusdzar (aab8b61d-c080-45f4-bc57-ec1b984559b1)
-- Overwrite-safe: menghapus tabel lama (jika ada) & menindih ulang struktur serta isi secara bersih.

PRAGMA defer_foreign_keys = ON;

DROP TABLE IF EXISTS storage_transparency_items;
DROP TABLE IF EXISTS transparansi_penyimpanan;

CREATE TABLE transparansi_penyimpanan (
  nama_kunci TEXT PRIMARY KEY,
  tujuan TEXT NOT NULL,
  kategori TEXT NOT NULL,
  masa_simpan TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

INSERT OR REPLACE INTO transparansi_penyimpanan (nama_kunci, tujuan, kategori, masa_simpan, sort_order) VALUES ('shansusdzar-theme-v2', 'Menyimpan preferensi tema tampilan situs (mode gelap atau terang).', 'Fungsional Esensial', 'Hingga diubah atau dibersihkan pengguna', 1);
INSERT OR REPLACE INTO transparansi_penyimpanan (nama_kunci, tujuan, kategori, masa_simpan, sort_order) VALUES ('shansusdzar-cart-v1', 'Menyimpan sementara daftar unit furniture dan estimasi custom interior yang dipilih.', 'Fungsional Pesanan', 'Hingga pesanan dikosongkan / dibersihkan', 2);
INSERT OR REPLACE INTO transparansi_penyimpanan (nama_kunci, tujuan, kategori, masa_simpan, sort_order) VALUES ('shansusdzar-user-profile-v1', 'Menyimpan nama, nomor telepon, dan lokasi alamat akun pelanggan di perangkat pengguna untuk mempercepat pemesanan dan permintaan survei tanpa kata sandi.', 'Fungsional Akun Lokal', 'Dapat dihapus kapan saja via Pengaturan Akun atau Kebijakan Privasi', 3);
INSERT OR REPLACE INTO transparansi_penyimpanan (nama_kunci, tujuan, kategori, masa_simpan, sort_order) VALUES ('shansusdzar-order-customer-v1', 'Menyimpan catatan pesanan dan sinkronisasi data pemesan serta titik koordinat opsional agar tidak hilang saat berpindah halaman.', 'Fungsional Pesanan', 'Dapat dihapus kapan saja via Kebijakan Privasi', 4);
INSERT OR REPLACE INTO transparansi_penyimpanan (nama_kunci, tujuan, kategori, masa_simpan, sort_order) VALUES ('shansusdzar-visitor-session-v1', 'Menyimpan token sesi acak anonim di sessionStorage untuk mencegah penghitungan kunjungan ganda dalam hari yang sama tanpa cookie pihak ketiga.', 'Statistik Anonim Sesi', 'Otomatis terhapus saat sesi/tab browser ditutup', 5);

PRAGMA defer_foreign_keys = OFF;
