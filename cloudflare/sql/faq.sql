-- Cloudflare D1 SQL Module: FAQ Publik (faq.json)
-- Database: data-shansusdzar (aab8b61d-c080-45f4-bc57-ec1b984559b1)
-- Overwrite-safe: menghapus tabel lama (jika ada) & menindih ulang struktur serta isi secara bersih.

PRAGMA defer_foreign_keys = ON;

DROP TABLE IF EXISTS faqs;
DROP TABLE IF EXISTS daftar_faq;

CREATE TABLE daftar_faq (
  id TEXT PRIMARY KEY,
  kategori TEXT NOT NULL,
  pertanyaan TEXT NOT NULL,
  jawaban TEXT NOT NULL,
  urutan INTEGER NOT NULL DEFAULT 1,
  terbit INTEGER NOT NULL DEFAULT 1 CHECK (terbit IN (0, 1)),
  created_by_user_id TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_faq_created_by ON daftar_faq(created_by_user_id);

INSERT OR REPLACE INTO daftar_faq (id, kategori, pertanyaan, jawaban, urutan, terbit) VALUES ('faq-survei', 'Alur & Survei', 'Bagaimana alur pemesanan dan layanan survei ke lokasi di SDI?', 'Pemesanan mengikuti 6 tahap terstruktur: Konsultasi kebutuhan awal, Survei pengukuran presisi di lokasi, penyusunan Design & RAB final, pembayaran Termin 1 : Down Payment, Produksi workshop, serta Instalasi/Pemasangan hingga serah terima bergaransi.', 1, 1);
INSERT OR REPLACE INTO daftar_faq (id, kategori, pertanyaan, jawaban, urutan, terbit) VALUES ('faq-jam-layanan', 'Alur & Survei', 'Kapan jam operasional workshop dan jadwal survei lapangan?', 'Workshop Shansus Dzar Indonesia beroperasi setiap hari pukul 07.00 – 20.00 WIB. Layanan survei pengukuran ke lokasi juga selalu tersedia setiap hari dengan jadwal fleksibel yang menyesuaikan kebutuhan dan kesepakatan waktu Anda bersama tim melalui WhatsApp resmi studio.', 2, 1);
INSERT OR REPLACE INTO daftar_faq (id, kategori, pertanyaan, jawaban, urutan, terbit) VALUES ('faq-area-jangkauan', 'Alur & Survei', 'Wilayah mana saja yang masuk area jangkauan survei dan pemasangan?', 'Layanan survei pengukuran lapangan hingga pemasangan langsung mencakup Kabupaten Purwakarta, Karawang & Cikampek, Subang, Bandung Raya, serta Bekasi & Cikarang. Untuk proyek di luar wilayah tersebut, silakan konsultasikan terlebih dahulu via WhatsApp agar tim dapat menyesuaikan jadwal rute kunjungan.', 3, 1);
INSERT OR REPLACE INTO daftar_faq (id, kategori, pertanyaan, jawaban, urutan, terbit) VALUES ('faq-durasi', 'Produksi & Waktu', 'Berapa lama estimasi proses produksi hingga instalasi di lokasi?', 'Setelah tahap Design disetujui dan DP diterima, estimasi waktu produksi di workshop rata-rata memakan waktu 10 hingga 21 hari kerja (tergantung kompleksitas unit & antrean produksi) sebelum masuk ke tahap instalasi/pemasangan di lokasi.', 4, 1);
INSERT OR REPLACE INTO daftar_faq (id, kategori, pertanyaan, jawaban, urutan, terbit) VALUES ('faq-material-dapur', 'Material & Teknis', 'Berapa ketebalan bahan yang digunakan dan material apa yang cocok untuk area dapur?', 'Seluruh material utama di Shansus Dzar Indonesia — baik Blockboard, Multipleks, maupun PVC Board — menggunakan ketebalan seragam yaitu 18 mm. Untuk kabinet bawah area sink atau area lembap, kami sangat menyarankan PVC Board 18 mm, sedangkan area kering ideal memakai Multipleks atau Blockboard 18 mm dengan finishing HPL atau Cat Duco.', 5, 1);
INSERT OR REPLACE INTO daftar_faq (id, kategori, pertanyaan, jawaban, urutan, terbit) VALUES ('faq-pembayaran', 'Harga & Pembayaran', 'Bagaimana skema pembayaran termin, tarif desain, dan konfirmasi harga resmi?', 'Setiap pemesanan produksi (Build) di Shansus Dzar otomatis sudah Gratis Desain 3D (Desain & Build), sedangkan bila Anda hanya membutuhkan jasa desain saja silakan klik konsultasi langsung via WhatsApp. Estimasi awal Build dihitung sesuai produk — menggunakan meter lari (/m) untuk unit horizontal bertinggi standar atau luas panjang × tinggi (/m²) untuk kabinet/bidang vertikal — bersama material 18 mm dan finishing pilihan. Pembayaran proyek mengikuti 4 tahap termin resmi workshop: 1) Termin 1 : Down Payment 30% saat kontrak ditandatangani dan disepakati, 2) Termin 2 : Progress Produksi 40% saat produksi sudah berjalan 50% progress, 3) Termin 3 : Pra-Instalasi 20% setelah produksi selesai dan siap diinstal atau sebelum diinstal, serta 4) Termin 4 : Serah Terima 10% sebagai masa tunggu revisi atau perbaikan saat penandatanganan BAST melalui rekening resmi workshop.', 6, 1);
INSERT OR REPLACE INTO daftar_faq (id, kategori, pertanyaan, jawaban, urutan, terbit) VALUES ('faq-garansi', 'Garansi & Perawatan', 'Apakah ada garansi setelah unit terpasang di rumah?', 'Ya, setelah tahap Instalasi/Pemasangan dan penandatanganan BAST selesai, kami memberikan garansi penyetelan hardware (engsel, rel laci, dan konstruksi pemasangan) hingga 6 bulan beserta panduan perawatan sesuai jenis material utama 18 mm dan finishing yang dipilih.', 7, 1);
INSERT OR REPLACE INTO daftar_faq (id, kategori, pertanyaan, jawaban, urutan, terbit) VALUES ('faq-komitmen', 'Produksi & Waktu', 'Bagaimana komitmen layanan dan pemantauan progres pengerjaan di workshop?', 'Tim kami memberikan konsultasi kebutuhan serta estimasi awal terbuka tanpa biaya tersembunyi, melakukan survei pengukuran langsung untuk memastikan presisi terhadap kolom dan jalur instalasi, serta mengirimkan pembaruan progres pengerjaan workshop secara berkala sebelum jadwal pengiriman dan pemasangan.', 8, 1);

PRAGMA defer_foreign_keys = OFF;
