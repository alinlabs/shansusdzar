-- Cloudflare D1 SQL Module: Profil Usaha, Beranda, Tentang, & Operasional (bisnis.json)
-- Database: data-shansusdzar (aab8b61d-c080-45f4-bc57-ec1b984559b1)
-- Overwrite-safe: menghapus tabel lama (jika ada) & menindih ulang struktur serta isi secara bersih.

PRAGMA defer_foreign_keys = ON;

DROP TABLE IF EXISTS bank_accounts;
DROP TABLE IF EXISTS business_profile;
DROP TABLE IF EXISTS home_content;
DROP TABLE IF EXISTS process_steps;
DROP TABLE IF EXISTS about_content;
DROP TABLE IF EXISTS team_members;
DROP TABLE IF EXISTS workshop_highlights;
DROP TABLE IF EXISTS operational_info;
DROP TABLE IF EXISTS rekening_bank;
DROP TABLE IF EXISTS profil_usaha;
DROP TABLE IF EXISTS konten_beranda;
DROP TABLE IF EXISTS tahapan_proses;
DROP TABLE IF EXISTS konten_tentang;
DROP TABLE IF EXISTS anggota_tim;
DROP TABLE IF EXISTS sorotan_workshop;
DROP TABLE IF EXISTS info_operasional;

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

INSERT OR REPLACE INTO profil_usaha (id, nama_merek, draf_slogan, alamat_json, whatsapp_json, media_sosial_json, rekening_utama_json, draf_pemilik_json, updated_at) VALUES ('default', 'Shansus Dzar Indonesia', 'Interior Design & Building dari Purwakarta dengan pendekatan material alami dan ukuran yang menyesuaikan ruang Anda.', '{"jalan":"Kp. Tegal Jati","rtRw":"RT. 019/RW. 010","desa":"Desa Cibogohilir, Kecamatan Plered","kabupaten":"Kabupaten Purwakarta","kodePos":"41162","negara":"Indonesia","alamatLengkap":"Kp. Tegal Jati, RT. 019/RW. 010, Desa Cibogohilir, Kecamatan Plered, Kabupaten Purwakarta, Jawa Barat - 41162"}', '{"nomorTampil":"0813-15000-234","digitTerstandar":"6281315000234","urlDasar":"https://wa.me/6281315000234"}', '{"urlFacebook":"https://www.facebook.com/shansusdzar.indonesia","urlInstagram":"https://www.instagram.com/shansusdzar.indonesia","urlTiktok":"https://www.tiktok.com/@shansusdzar.indonesia"}', '{"namaBank":"BNI","namaLengkapBank":"Bank Negara Indonesia (BNI)","kodeBank":"009","nomorRekening":"1905207398","atasNama":"Hilman Aziz Napis","cabang":"KC Purwakarta","logoUrl":"/bni.webp"}', '{"terverifikasi":true,"namaPemilik":"Hilman Aziz Napis","jabatanPemilik":"Owner SDI Furniture","kutipanPemilik":"Ketelitian pengerjaan dan kejujuran material untuk ruang yang nyaman serta bertahan lama.","jalurFoto":"/owner.png","teksAltFoto":"Foto profil Hilman Aziz Napis, Pemilik Shansus Dzar Indonesia"}', '2026-11-25T09:00:00.000Z');
INSERT OR REPLACE INTO rekening_bank (id, business_id, nama_bank, nama_lengkap_bank, kode_bank, nomor_rekening, atas_nama, cabang, logo_url, aktif, sort_order) VALUES ('bank-bni-utama', 'default', 'BNI', 'Bank Negara Indonesia (BNI)', '009', '1905207398', 'Hilman Aziz Napis', 'KC Purwakarta', '/bni.webp', 1, 1);
INSERT OR REPLACE INTO rekening_bank (id, business_id, nama_bank, nama_lengkap_bank, kode_bank, nomor_rekening, atas_nama, cabang, logo_url, aktif, sort_order) VALUES ('bank-bsi-kedua', 'default', 'BSI', 'Bank Syariah Indonesia (BSI)', '451', '7370860534', 'Hilman Aziz Napis', 'KC Purwakarta', '/bsi.webp', 1, 2);
INSERT OR REPLACE INTO konten_beranda (id, label_hero, judul_hero, judul_hero_baris_dua, deskripsi_hero, deskripsi_hero_baris_dua, media_hero_json, label_portofolio, judul_portofolio, label_unggulan, judul_unggulan, label_proses, judul_proses, deskripsi_proses, label_testimoni, judul_testimoni, updated_at) VALUES ('default', 'Interior No. #1', 'Shansus Dzar', 'Indonesia', 'Ciptakan Ruang Cerdas', 'Untuk Hidup Yang Berkualitas', '{"sumberVideo":"/hero.webm","sumberGambar":"/images/hero-interior-studio.webp"}', 'Maha Karya Shansus Dzar', 'Portofolio Kami', 'Koleksi Pilihan', 'Pilihan Furniture & Kabinet', 'Alur Konsultasi & Pengerjaan', '6 Alur Layanan Kami', '', 'Apa Kata Mereka', 'Pengalaman Terbaik', '2026-11-25T09:00:00.000Z');
INSERT OR REPLACE INTO tahapan_proses (id, nomor, judul, deskripsi, detail, gambar, teks_alt_gambar, sort_order) VALUES ('konsultasi', '01', 'Konsultasi', 'Diskusi kebutuhan ruang, referensi desain, estimasi anggaran awal, serta pemilihan material 18 mm dan finishing.', 'Pada tahap awal ini, tim kami membantu memetakan fungsi ruang, jumlah unit, pilihan material utama 18 mm (Blockboard, Multipleks, atau PVC Board), opsi finishing (HPL atau Cat Duco), serta perkiraan biaya sebelum penjadwalan survei.', '/ilustrasi/konsultasi.webp', 'Konsultasi desain interior bersama klien menggunakan tablet referensi dan buku sampel material', 1);
INSERT OR REPLACE INTO tahapan_proses (id, nomor, judul, deskripsi, detail, gambar, teks_alt_gambar, sort_order) VALUES ('survei', '02', 'Survei', 'Kunjungan pengukuran presisi di lokasi untuk memvalidasi dimensi ruangan, jalur kelistrikan, dan titik instalasi air.', 'Tim teknis mendatangi lokasi secara langsung guna mengukur bidang dinding, elevasi lantai, bukaan pintu/jendela, serta membawa sampel fisik material 18 mm dan contoh finishing agar Anda dapat menilai tekstur serta warnanya langsung di pencahayaan ruang.', '/ilustrasi/survei.webp', 'Tim survei mencatat pengukuran dan arahan penataan ruang langsung bersama klien di lokasi', 2);
INSERT OR REPLACE INTO tahapan_proses (id, nomor, judul, deskripsi, detail, gambar, teks_alt_gambar, sort_order) VALUES ('design', '03', 'Design', 'Penyusunan tata letak teknis, visualisasi 3D proporsional (Gratis Desain untuk pemesanan Build), serta finalisasi RAB resmi.', 'Berdasarkan data akurat hasil survei, tim perencana menyusun gambar kerja dan visualisasi 3D lengkap dengan pembagian kompartemen, warna akhir, aksesori soft-close, serta Rencana Anggaran Biaya (RAB) final. Pemesanan pembuatan (Build) sudah otomatis gratis biaya desain.', '/ilustrasi/design.webp', 'Desainer interior menyusun pemodelan tata letak dan visualisasi 3D ruangan pada monitor kerja', 3);
INSERT OR REPLACE INTO tahapan_proses (id, nomor, judul, deskripsi, detail, gambar, teks_alt_gambar, sort_order) VALUES ('dp', '04', 'DP (Uang Muka)', 'Persetujuan desain final dan pembayaran uang muka (DP) untuk pengadaan material serta penguncian jadwal produksi.', 'Setelah desain dan RAB disepakati, klien menandatangani Surat Perjanjian Kerja (SPK) dan melakukan pembayaran DP sesuai termin awal agar material utama 18 mm pilihan Anda segera disiapkan dan masuk antrean produksi workshop.', '/ilustrasi/downpayment.webp', 'Serah terima pembayaran uang muka (DP) antara klien dan tim setelah kesepakatan desain', 4);
INSERT OR REPLACE INTO tahapan_proses (id, nomor, judul, deskripsi, detail, gambar, teks_alt_gambar, sort_order) VALUES ('produksi', '05', 'Produksi', 'Proses pemotongan presisi, perakitan konstruksi, pelapisan finishing, serta uji kontrol kualitas di workshop.', 'Pengerjaan dilakukan terpadu di workshop Purwakarta oleh tim pengrajin dan para santri—meliputi pemotongan panel 18 mm, aplikasi HPL atau pengecatan Cat Duco, uji rakit kering, serta pemeriksaan ketat engsel dan rel laci.', '/ilustrasi/produksi.webp', 'Tim workshop mengukur dan merakit panel kayu 18 mm pada proses produksi furniture custom', 5);
INSERT OR REPLACE INTO tahapan_proses (id, nomor, judul, deskripsi, detail, gambar, teks_alt_gambar, sort_order) VALUES ('instalasi', '06', 'Instalasi / Pemasangan', 'Pengiriman unit secara aman, pemasangan presisi di lokasi, penyetelan akhir, hingga serah terima bergaransi.', 'Tim instalasi mengirimkan unit dengan pelindung khusus, merakit kabinet rapat mengikuti kondisi dinding lokasi, menyetel kelurusan pintu serta rel laci, membersihkan area kerja, dan menandatangani Berita Acara Serah Terima (BAST) disertai garansi.', '/ilustrasi/instalasi.webp', 'Tim teknisi memasang panel dinding kisi kayu, ambalan LED, dan bracket TV secara presisi di lokasi', 6);
INSERT OR REPLACE INTO konten_tentang (id, pengantar, gambar_workshop, teks_alt_workshop, daftar_paragraf_json, pernyataan_visi, daftar_misi_json, updated_at) VALUES ('default', 'Interior Design & Building dari Purwakarta dengan material utama pilihan serta ukuran yang menyesuaikan ruang Anda.', '/images/atelier-studio-craft.webp', 'Meja kerja workshop Shansus Dzar Indonesia dengan sampel material utama papan, finishing/laminasi, dan gulungan gambar kerja', '["Layanan furniture dan penataan interior dari Purwakarta yang berfokus pada pengerjaan unit furniture serta interior custom sesuai kondisi ruang aktual mulai dari ruang tamu, area makan, kamar tidur, hingga kabinet dapur.","Setiap perencanaan diawali dengan memahami kebutuhan harian penghuni, ketepatan dimensi ruangan, serta pemilihan material utama berketebalan standar 18 mm (Blockboard, Multipleks, PVC Board) dan finishing/laminasi (HPL, Cat Duco) agar hasil akhir nyaman digunakan dalam jangka panjang."]', 'Menjadi workshop furniture dan interior custom terpercaya yang menghadirkan ruang hunian serta ruang kerja berkualitas tinggi, proporsional, jujur dalam spesifikasi material, dan memberdayakan keterampilan pengrajin serta para santri.', '["Merancang setiap unit furniture dan kabinet berdasarkan dimensi ruang aktual agar sirkulasi dan fungsi penyimpanan maksimal.","Menyajikan pilihan material utama dengan ketebalan seragam 18 mm (Blockboard, Multipleks, PVC Board) serta finishing/laminasi (HPL, Cat Duco) secara terbuka dan sesuai kebutuhan ruang.","Membina keterampilan teknis pengrajin dan santri pada standar sambungan, finishing/laminasi, dan perakitan presisi di workshop.","Memberikan estimasi awal yang transparan, alur kerja 6 tahap yang terukur (Konsultasi, Survei, Design, DP, Produksi, hingga Instalasi/Pemasangan)."]', '2026-11-25T09:00:00.000Z');
INSERT OR REPLACE INTO anggota_tim (id, nama, inisial, jabatan, foto_profil, teks_alt_foto, sort_order) VALUES ('tim-fajar', 'Fajar Maulana', 'FM', 'Kepala Produksi & Material', '', 'Foto Fajar Maulana', 1);
INSERT OR REPLACE INTO anggota_tim (id, nama, inisial, jabatan, foto_profil, teks_alt_foto, sort_order) VALUES ('tim-aisyah', 'Aisyah Rahma', 'AR', 'Perencana Interior & Estimasi', '', 'Foto Aisyah Rahma', 2);
INSERT OR REPLACE INTO anggota_tim (id, nama, inisial, jabatan, foto_profil, teks_alt_foto, sort_order) VALUES ('tim-ridwan', 'Ridwan Hakim', 'RH', 'Desainer 3D & Gambar Kerja', '', 'Foto Ridwan Hakim', 3);
INSERT OR REPLACE INTO anggota_tim (id, nama, inisial, jabatan, foto_profil, teks_alt_foto, sort_order) VALUES ('tim-wahyu', 'Wahyu Prasetyo', 'WP', 'Pengrajin Konstruksi & Potong', '', 'Foto Wahyu Prasetyo', 4);
INSERT OR REPLACE INTO anggota_tim (id, nama, inisial, jabatan, foto_profil, teks_alt_foto, sort_order) VALUES ('tim-dedi', 'Dedi Suryadi', 'DS', 'Spesialis Finishing HPL & Duco', '', 'Foto Dedi Suryadi', 5);
INSERT OR REPLACE INTO anggota_tim (id, nama, inisial, jabatan, foto_profil, teks_alt_foto, sort_order) VALUES ('tim-rizky', 'Rizky Fauzan', 'RF', 'Koordinator Santri & Instalasi', '', 'Foto Rizky Fauzan', 6);
INSERT OR REPLACE INTO sorotan_workshop (id, nilai, label, detail, sort_order) VALUES ('hl-projects', '50+ Proyek', 'Proyek Terselesaikan', 'Pengerjaan kabinet, dapur, kamar tidur, dan penataan ruang kerja secara presisi.', 1);
INSERT OR REPLACE INTO sorotan_workshop (id, nilai, label, detail, sort_order) VALUES ('hl-survey', '5 Wilayah', 'Area Survei Langsung', 'Melayani Purwakarta, Karawang, Subang, Bandung, hingga Jabodetabek.', 2);
INSERT OR REPLACE INTO sorotan_workshop (id, nilai, label, detail, sort_order) VALUES ('hl-experience', '9+ Tahun', 'Pengalaman Pengerjaan', 'Menangani proyek furniture dan interior custom untuk hunian maupun ruang kerja.', 3);
INSERT OR REPLACE INTO sorotan_workshop (id, nilai, label, detail, sort_order) VALUES ('hl-team', '6 Ahli', 'Tim Profesional', 'Perencana interior, desainer 3D, pengrajin kayu, spesialis finishing, dan instalasi.', 4);
INSERT OR REPLACE INTO info_operasional (id, jam_operasional, catatan_jadwal_survei, estimasi_waktu_produksi, ringkasan_garansi, area_jangkauan_survei_json, updated_at) VALUES ('default', 'Setiap Hari, 07.00 – 20.00 WIB', 'Survei lapangan selalu tersedia setiap hari, fleksibel menyesuaikan kebutuhan & jadwal Anda.', '10 – 21 hari kerja (tergantung kompleksitas & antrean produksi)', 'Garansi penyetelan hardware & konstruksi pemasangan hingga 6 bulan.', '["Kabupaten Purwakarta","Karawang & Cikampek","Subang","Bandung Raya","Bekasi & Cikarang"]', '2026-11-25T09:00:00.000Z');

PRAGMA defer_foreign_keys = OFF;
