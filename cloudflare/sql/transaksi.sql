-- Cloudflare D1 SQL Module: Buku Kas & Transaksi Keuangan (transaksi.json)
-- Database: data-shansusdzar (aab8b61d-c080-45f4-bc57-ec1b984559b1)
-- Overwrite-safe: menghapus tabel lama (jika ada) & menindih ulang struktur serta isi secara bersih.

PRAGMA defer_foreign_keys = ON;

DROP TABLE IF EXISTS finance_transactions;
DROP TABLE IF EXISTS transaksi_keuangan;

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

CREATE INDEX IF NOT EXISTS idx_transaksi_project ON transaksi_keuangan(project_id);
CREATE INDEX IF NOT EXISTS idx_transaksi_tanggal ON transaksi_keuangan(tanggal DESC);
CREATE INDEX IF NOT EXISTS idx_transaksi_created_by ON transaksi_keuangan(created_by_user_id);

INSERT OR REPLACE INTO transaksi_keuangan (id, project_id, tanggal, jenis, kategori, judul, referensi_proyek, pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada) VALUES ('fin-tx-001', 'K-003', '2026-11-19', 'pemasukan', 'Pelunasan Proyek', 'Termin 4 : Serah Terima 10% Kitchen Set & Kabinet Dapur Modular', 'INV/SDI-K/003/IX/2026', 'Bapak Hendra Wijaya', 'Transfer Bank', 2900000, 'Selesai', 'Pelunasan Termin 4 : Serah Terima 10% setelah masa tunggu revisi selesai di Cibubur.', '2026-11-19T14:30:00.000Z');
INSERT OR REPLACE INTO transaksi_keuangan (id, project_id, tanggal, jenis, kategori, judul, referensi_proyek, pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada) VALUES ('fin-tx-002', 'K-005', '2026-11-17', 'pengeluaran', 'Bahan & Material', 'Pembelian Material Utama Multipleks & Finishing/Laminasi HPL', 'INV/SDI-K/005/X/2026', 'TB Sumber Jaya Material', 'Transfer Bank', 8400000, 'Selesai', '24 lembar Multipleks dan 16 lembar HPL untuk produksi kabinet.', '2026-11-17T10:15:00.000Z');
INSERT OR REPLACE INTO transaksi_keuangan (id, project_id, tanggal, jenis, kategori, judul, referensi_proyek, pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada) VALUES ('fin-tx-003', 'K-002', '2026-11-15', 'pemasukan', 'DP Proyek', 'Termin 1 : Down Payment 30% Lemari Pakaian Panel Rata & Credenza TV', 'INV/SDI-K/002/XI/2026', 'Ibu Nadia Kusuma', 'Transfer Bank', 6750000, 'Selesai', 'Termin 1 : Down Payment 30% tahap awal produksi workshop Purwakarta.', '2026-11-15T11:00:00.000Z');
INSERT OR REPLACE INTO transaksi_keuangan (id, project_id, tanggal, jenis, kategori, judul, referensi_proyek, pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada) VALUES ('fin-tx-004', 'K-005', '2026-11-12', 'pengeluaran', 'Hardware & Aksesoris', 'Pengadaan Engsel Slow-Motion & Rel Laci Double Track', 'INV/SDI-K/005/X/2026', 'Mitra Fitting Bandung', 'Transfer Bank', 2650000, 'Selesai', '40 pasang engsel soft-close dan 18 set rel full-extension.', '2026-11-12T15:40:00.000Z');
INSERT OR REPLACE INTO transaksi_keuangan (id, project_id, tanggal, jenis, kategori, judul, referensi_proyek, pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada) VALUES ('fin-tx-006', NULL, '2026-11-04', 'pemasukan', 'Penjualan Katalog', 'Meja Makan Arsitektural 6 Kursi Custom', 'KTL-MJM-012', 'Ibu Rina Permatasari', 'QRIS', 7850000, 'Selesai', 'Pembelian unit katalog dengan penyesuaian dimensi 180 x 90 cm.', '2026-11-04T13:25:00.000Z');
INSERT OR REPLACE INTO transaksi_keuangan (id, project_id, tanggal, jenis, kategori, judul, referensi_proyek, pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada) VALUES ('fin-tx-007', 'K-003', '2026-11-02', 'pengeluaran', 'Logistik & Pengiriman', 'Sewa Armada Box & Pengawalan Instalasi ke Karawang', 'INV/SDI-K/003/IX/2026', 'Ekspedisi Lintas Karya', 'Cash Workshop', 1450000, 'Tertunda', 'Menunggu kwitansi tol dan biaya bongkar muat final.', '2026-11-02T09:00:00.000Z');
INSERT OR REPLACE INTO transaksi_keuangan (id, project_id, tanggal, jenis, kategori, judul, referensi_proyek, pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada) VALUES ('fin-tx-008', 'K-005', '2026-10-26', 'pemasukan', 'Termin Proyek', 'Termin 2 : Progress Produksi 40% Meja Kerja & Panel Dinding', 'INV/SDI-K/005/X/2026', 'PT Sinar Cipta Karawang', 'Termin Proyek', 9600000, 'Selesai', 'Pembayaran Termin 2 : Progress Produksi 40% saat progres produksi mencapai 50% di workshop.', '2026-10-26T16:10:00.000Z');
INSERT OR REPLACE INTO transaksi_keuangan (id, project_id, tanggal, jenis, kategori, judul, referensi_proyek, pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada) VALUES ('fin-tx-009', NULL, '2026-10-18', 'pengeluaran', 'Operasional Workshop', 'Listrik Workshop, Mata Pisau Table Saw & Lem Laminasi', 'Operasional Bulanan', 'PLN & Toko Teknik Mandiri', 'Transfer Bank', 3150000, 'Selesai', 'Tagihan listrik 3-phase dan pemeliharaan mesin potong presisi.', '2026-10-18T11:20:00.000Z');
INSERT OR REPLACE INTO transaksi_keuangan (id, project_id, tanggal, jenis, kategori, judul, referensi_proyek, pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada) VALUES ('fin-tx-010', 'K-003', '2026-09-24', 'pemasukan', 'DP Proyek', 'Termin 1 : Down Payment 30% Proyek Kitchen Set & Kabinet Dapur Modular', 'INV/SDI-K/003/IX/2026', 'Bapak Hendra Wijaya', 'Transfer Bank', 8700000, 'Selesai', 'Pembayaran Termin 1 : Down Payment 30% saat kontrak disepakati.', '2026-09-24T10:00:00.000Z');
INSERT OR REPLACE INTO transaksi_keuangan (id, project_id, tanggal, jenis, kategori, judul, referensi_proyek, pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada) VALUES ('fin-tx-011', 'K-003', '2026-09-29', 'pengeluaran', 'Bahan & Material', 'Pengadaan Material Utama PVC Board & Finishing/Laminasi HPL', 'INV/SDI-K/003/IX/2026', 'Distributor Interior Jabar', 'Transfer Bank', 7200000, 'Selesai', 'Khusus area kabinet bawah sink kitchen set.', '2026-09-29T14:15:00.000Z');
INSERT OR REPLACE INTO transaksi_keuangan (id, project_id, tanggal, jenis, kategori, judul, referensi_proyek, pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada) VALUES ('fin-tx-012', 'K-003', '2026-10-12', 'pemasukan', 'Termin Proyek', 'Termin 2 : Progress Produksi 40% Kitchen Set & Island Table Modular', 'INV/SDI-K/003/IX/2026', 'Bapak Hendra Wijaya', 'Termin Proyek', 11600000, 'Selesai', 'Saat produksi sudah berjalan 50% progress di workshop.', '2026-10-12T10:00:00.000Z');
INSERT OR REPLACE INTO transaksi_keuangan (id, project_id, tanggal, jenis, kategori, judul, referensi_proyek, pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada) VALUES ('fin-tx-013', 'K-003', '2026-11-05', 'pemasukan', 'Termin Proyek', 'Termin 3 : Pra-Instalasi 20% Kitchen Set & Island Table Modular', 'INV/SDI-K/003/IX/2026', 'Bapak Hendra Wijaya', 'Termin Proyek', 5800000, 'Selesai', 'Produksi selesai dan unit siap kirim sebelum instalasi.', '2026-11-05T10:00:00.000Z');
INSERT OR REPLACE INTO transaksi_keuangan (id, project_id, tanggal, jenis, kategori, judul, referensi_proyek, pihak_terkait, metode_pembayaran, nominal, status, catatan, dibuat_pada) VALUES ('fin-tx-014', 'K-005', '2026-10-05', 'pemasukan', 'DP Proyek', 'Termin 1 : Down Payment 30% Meja Kerja & Wall Panel', 'INV/SDI-K/005/X/2026', 'PT Sinar Cipta Karawang', 'Transfer Bank', 7200000, 'Selesai', 'Pembayaran uang muka saat kontrak disepakati.', '2026-10-05T10:00:00.000Z');

PRAGMA defer_foreign_keys = OFF;
