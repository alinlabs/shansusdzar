-- Cloudflare D1 SQL Module: Kontrak Borongan Tukang (kontrak-tukang.json)
-- Database: data-shansusdzar (aab8b61d-c080-45f4-bc57-ec1b984559b1)
-- Overwrite-safe: menghapus tabel lama (jika ada) & menindih ulang struktur serta isi secara bersih.

PRAGMA defer_foreign_keys = ON;

DROP TABLE IF EXISTS artisan_contracts;
DROP TABLE IF EXISTS kontrak_tukang;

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

CREATE INDEX IF NOT EXISTS idx_kontrak_tukang_project ON kontrak_tukang(project_id);
CREATE INDEX IF NOT EXISTS idx_kontrak_tukang_created_by ON kontrak_tukang(created_by_user_id);

INSERT OR REPLACE INTO kontrak_tukang (id, project_id, nomor_kontrak, tanggal_kontrak, kota_penandatanganan, status, nama_proyek, nama_klien, lokasi_proyek, nilai_proyek, persentase_kontrak, nilai_kontrak_tukang, perusahaan, nama_pemilik, jabatan_pemilik, telepon_pemilik, alamat_workshop, nama_perwakilan_tukang, jabatan_perwakilan_tukang, telepon_perwakilan_tukang, nomor_identitas_tukang, alamat_perwakilan_tukang, tanggal_mulai, tanggal_target_selesai, syarat_ketentuan, catatan_tambahan) VALUES ('auto-pks-K-003', 'K-003', '001/PKS/SDI-K/003/IX/2026', '', 'Purwakarta', 'Selesai', 'Kitchen Set & Island Table Modular', 'Bapak Hendra Wijaya', 'Jatikarya, Kec. Jatisampurna, Kota Bekasi, Jawa Barat 17435', 29000000, 13, 3770000, 'Shansus Dzar Indonesia', 'Hilman Aziz Napis', 'Owner SDI Furniture', '0813-15000-234', 'Kp. Tegal Jati, RT. 019/RW. 010, Desa Cibogohilir, Kecamatan Plered, Kabupaten Purwakarta, Jawa Barat - 41162', 'Wahyu Prasetyo', 'Kepala Tukang Konstruksi & Perakitan', '0813-2240-1890', '3214011805880002', 'Kp. Cibogohilir RT. 012/RW. 005, Kec. Plered, Kab. Purwakarta', '2026-09-24', '2026-11-20', '', '');
INSERT OR REPLACE INTO kontrak_tukang (id, project_id, nomor_kontrak, tanggal_kontrak, kota_penandatanganan, status, nama_proyek, nama_klien, lokasi_proyek, nilai_proyek, persentase_kontrak, nilai_kontrak_tukang, perusahaan, nama_pemilik, jabatan_pemilik, telepon_pemilik, alamat_workshop, nama_perwakilan_tukang, jabatan_perwakilan_tukang, telepon_perwakilan_tukang, nomor_identitas_tukang, alamat_perwakilan_tukang, tanggal_mulai, tanggal_target_selesai, syarat_ketentuan, catatan_tambahan) VALUES ('auto-pks-K-005', 'K-005', '002/PKS/SDI-K/005/X/2026', '', 'Purwakarta', 'Aktif', 'Meja Kerja & Wall Panel', 'PT Sinar Cipta Karawang', 'Nagasari, Kec. Karawang Barat, Kabupaten Karawang, Jawa Barat 41312', 24000000, 14.5, 3480000, 'Shansus Dzar Indonesia', 'Hilman Aziz Napis', 'Owner SDI Furniture', '0813-15000-234', 'Kp. Tegal Jati, RT. 019/RW. 010, Desa Cibogohilir, Kecamatan Plered, Kabupaten Purwakarta, Jawa Barat - 41162', 'Dedi Suryadi', 'Koordinator Tim Finishing HPL & Instalasi', '0812-8834-5521', '3214032409900004', 'Desa Sindangsari, Kec. Plered, Kab. Purwakarta', '2026-10-05', '2026-11-28', '', '');
INSERT OR REPLACE INTO kontrak_tukang (id, project_id, nomor_kontrak, tanggal_kontrak, kota_penandatanganan, status, nama_proyek, nama_klien, lokasi_proyek, nilai_proyek, persentase_kontrak, nilai_kontrak_tukang, perusahaan, nama_pemilik, jabatan_pemilik, telepon_pemilik, alamat_workshop, nama_perwakilan_tukang, jabatan_perwakilan_tukang, telepon_perwakilan_tukang, nomor_identitas_tukang, alamat_perwakilan_tukang, tanggal_mulai, tanggal_target_selesai, syarat_ketentuan, catatan_tambahan) VALUES ('auto-pks-K-002', 'K-002', '003/PKS/SDI-K/002/XI/2026', '', 'Purwakarta', 'Ditandatangani', 'Wardrobe & Bufet TV', 'Ibu Nadia Kusuma', 'Nagri Kidul, Kec. Purwakarta, Kabupaten Purwakarta, Jawa Barat 41111', 22500000, 13, 2925000, 'Shansus Dzar Indonesia', 'Hilman Aziz Napis', 'Owner SDI Furniture', '0813-15000-234', 'Kp. Tegal Jati, RT. 019/RW. 010, Desa Cibogohilir, Kecamatan Plered, Kabupaten Purwakarta, Jawa Barat - 41162', 'Fajar Maulana', 'Kepala Tim Produksi & Material Workshop', '0815-7102-4498', '3214011103870001', 'Kp. Sukamaju, Kec. Purwakarta, Kab. Purwakarta', '2026-11-15', '2026-12-06', '', '');

PRAGMA defer_foreign_keys = OFF;
