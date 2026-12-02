# Cloudflare Worker + D1 Bundle — Shansus Dzar Indonesia

Direktori ini berisi konfigurasi siap pakai untuk memigrasikan data statis JSON ke Cloudflare D1 (`data-shansusdzar`) melalui Cloudflare Worker (`worker.js`).  
**Seluruh file dirancang agar dapat dipasang langsung lewat Cloudflare Dashboard secara manual (tanpa wajib menjalankan `wrangler.toml` / CLI dari PowerShell)** maupun melalui integrasi GitHub.

## Identitas Infrastruktur
- **Endpoint Worker**: `https://app.shansusdzar.workers.dev/`
- **Nama Database D1**: `data-shansusdzar`
- **Database ID**: `aab8b61d-c080-45f4-bc57-ec1b984559b1`
- **Binding Variable Name pada Worker (Production & Previews)**: `data-shansusdzar` (`env["data-shansusdzar"]`, dengan fallback `env.DB`)

---

## 1. Struktur File

```text
cloudflare/
├── worker.js                         # API Gateway CRUD + CORS + Auth RBAC (1 file mandiri, zero-dependency)
├── wrangler.toml                     # Opsional (hanya jika deploy via Wrangler CLI)
├── schema.sql                        # Skema master gabungan seluruh 34 tabel Bahasa Indonesia
├── seed.sql                          # Seed gabungan seluruh data JSON & dokumen operasional
└── sql/                              # File SQL terpisah per modul (DROP lama + CREATE + INSERT + aman timpa ulang)
    ├── schema.sql                    # 1. Skema master 34 tabel (otomatis hapus tabel lama bahasa Inggris)
    ├── akun.sql                      # 2. Tabel pengguna_admin + seed akun pengelola
    ├── bisnis.sql                    # 3. profil_usaha, rekening_bank, konten_beranda, tahapan_proses, konten_tentang, anggota_tim, sorotan_workshop, info_operasional
    ├── skema-pembayaran.sql          # 4. meta_skema_pembayaran & tahap_skema_pembayaran
    ├── pilihan-warna.sql             # 5. meta_palet_warna & palet_warna
    ├── transparansi-penyimpanan.sql  # 6. transparansi_penyimpanan
    ├── produk.sql                    # 7. meta_katalog & produk
    ├── portofolio.sql                # 8. portofolio_proyek
    ├── artikel-berita.sql            # 9. artikel_berita
    ├── spesifikasi-material.sql      # 10. spesifikasi_material
    ├── faq.sql                       # 11. daftar_faq
    ├── proyek.sql                    # 12. proyek & produk_proyek
    ├── transaksi.sql                 # 13. transaksi_keuangan
    ├── kontrak-tukang.sql            # 14. kontrak_tukang
    ├── arsip-analitik-kunjungan.sql  # 15. trafik_harian_analitik, arsip_bulanan_analitik & meta_rute_analitik
    └── dokumen-operasional.sql       # 16. invoice_proyek, pembayaran_invoice, surat_penawaran, surat_perintah_kerja, surat_jalan, surat_perjanjian_kerja, berita_acara_serah_terima
```

*(Catatan: Modul SEO dan Marketing Admin masih dalam tahap pengembangan sehingga belum memiliki tabel SQL maupun data seed).*

Setiap file `.sql` dibungkus `PRAGMA defer_foreign_keys = ON; DROP TABLE IF EXISTS ...; CREATE TABLE ...; INSERT OR REPLACE ...; PRAGMA defer_foreign_keys = OFF;`, sehingga **aman dieksekusi ulang secara terpisah ("menindih pada yang sama")** serta **otomatis menghapus tabel versi lama bahasa Inggris dan menggantinya dengan tabel Bahasa Indonesia yang baru**.

---

## 2. Panduan Setup Manual di Cloudflare Dashboard (Tanpa Wrangler CLI)

Cocok untuk alur kerja **push ke GitHub via PowerShell + pengaturan manual di Cloudflare Dashboard**.

### A. Eksekusi SQL ke Database D1 (`data-shansusdzar`)
1. Buka **Cloudflare Dashboard → Storage & Databases → D1 SQL Database → `data-shansusdzar`**.
2. Masuk ke tab **Console**.
3. Salin dan tempel isi setiap file di `cloudflare/sql/` lalu klik **Execute** sesuai urutan berikut (atau jalankan `cloudflare/schema.sql` lalu `cloudflare/seed.sql`):
   1. `schema.sql`
   2. `akun.sql`
   3. `bisnis.sql`
   4. `skema-pembayaran.sql`
   5. `pilihan-warna.sql`
   6. `transparansi-penyimpanan.sql`
   7. `produk.sql`
   8. `portofolio.sql`
   9. `artikel-berita.sql`
   10. `spesifikasi-material.sql`
   11. `faq.sql`
   12. `proyek.sql`
   13. `transaksi.sql`
   14. `kontrak-tukang.sql`
   15. `arsip-analitik-kunjungan.sql`
   16. `dokumen-operasional.sql` *(Catatan ukuran editor Console D1: jika Console membatasi panjang tempel ~100 KB, jalankan dalam 2 kali tempel sesuai pemisah dokumen)*

### B. Pasang `worker.js`, Binding D1, dan Secret di Dashboard Worker
1. Buka **Cloudflare Dashboard → Compute (Workers) → Workers & Pages → Worker `app`** (`https://app.shansusdzar.workers.dev/`).
2. Klik **Edit code**, ganti seluruh isi file `worker.js` dengan isi **`cloudflare/worker.js`** (zero-dependency, tanpa import paket eksternal), lalu klik **Deploy**.
3. Buka tab **Settings → Bindings → Add → D1 database**:
   - **Variable name (Production & Previews)**: `data-shansusdzar`
   - **D1 database**: `data-shansusdzar`
4. Buka tab **Settings → Variables and Secrets → Add**:
   - **Wajib (Type: Secret)**:
     - `AUTH_SECRET` — string acak minimal 32 karakter untuk menandatangani token sesi admin.
   - **Opsional — ImageKit.io CDN Upload**:
     - `IMAGEKIT_PRIVATE_KEY` *(Type: **Secret**)* — Private Key dari dashboard ImageKit.
     - `IMAGEKIT_PUBLIC_KEY` *(Type: Text)* — Public Key `public_...`.
     - `IMAGEKIT_URL_ENDPOINT` *(Type: Text)* — URL Endpoint `https://ik.imagekit.io/<id_anda>`.
     - `IMAGEKIT_FOLDER` *(Type: Text)* — nama folder di Media Library (mis. `shansusdzar`).
   - **Opsional — EmailJS OTP Admin**:
     - `EMAILJS_PRIVATE_KEY` *(Type: **Secret**)* — Private Key EmailJS.
     - `EMAILJS_SERVICE_ID` *(Type: Text)* — Service ID (`service_...`).
     - `EMAILJS_TEMPLATE_ID` *(Type: Text)* — Template ID (`template_...`).
     - `EMAILJS_PUBLIC_KEY` *(Type: Text)* — Public Key akun EmailJS.
   - **Opsional — Domain Tambahan**:
     - `ALLOWED_ORIGINS` *(Type: Text)* — daftar origin tambahan dipisahkan koma.
5. Verifikasi langsung di browser dengan membuka **`https://app.shansusdzar.workers.dev/api/health`**:
   - Pastikan JSON mengembalikan `"ok": true`, `"binding": "data-shansusdzar"`, `"d1Connected": true`, `"authSecretConfigured": true`.

### C. Hubungkan Frontend Cloudflare Pages (GitHub Push via PowerShell)
1. Push repositori Anda ke GitHub lewat PowerShell seperti biasa (`git add . && git commit -m "..." && git push`).
2. Di **Cloudflare Dashboard → Workers & Pages → Project Pages Anda → Settings → Builds & deployments**:
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
3. Buka **Settings → Variables and Secrets** (Production & Preview), lalu tambahkan:
   - `VITE_DATA_API_MODE` = `remote`
   - `VITE_DATA_API_BASE` = `https://app.shansusdzar.workers.dev/api/data`
4. Trigger ulang deployment di Cloudflare Pages jika variabel ditambahkan setelah build terakhir.

---

## 3. Aktivasi Kata Sandi Awal & Fitur API

1. **Aktivasi Kata Sandi Akun Seed**:  
   File `akun.sql` (tabel `pengguna_admin`) menyimpan penanda `__REQUIRE_SCRYPT_PASSWORD_HASH__` (tidak pernah menyimpan kata sandi teks biasa). Sebelum login pertama kali, buka `/admin/login` (atau panggil `POST https://app.shansusdzar.workers.dev/api/auth/setup-password` dengan `{ "email": "shansusdzar@gmail.com", "password": "<kata-sandi-kuat>" }`) untuk membuat hash PBKDF2-SHA256 + token sesi awal.
2. **Tahap 1 — CRUD Penuh**:  
   Semua resource aktif (`products`, `portfolio`, `news`, `materials`, `faqs`, `payment-scheme`, `colors`, `business`, `storage-transparency`, `projects`, `transactions`, `artisan-contracts`, `invoices`, `quotations`, `work-orders`, `delivery-orders`, `agreements`, `handover-certificates`, `analytics`, `admin-users`) sudah mendukung `GET`, `POST`, `PUT`, `PATCH`, dan `DELETE` dengan parameter SQL terikat (`?`).
3. **Tahap 2 — Filter & Isolasi Kepemilikan Per Akun**:  
   Semua tabel operasional & konten utama memiliki kolom `created_by_user_id` yang otomatis terisi saat membuat data lewat API. Endpoint daftar & `admin-bootstrap` mendukung query `?mine=1` (berdasarkan Bearer token aktif) atau `?createdBy=<userId>`, serta validasi kepemilikan pada `PUT`/`PATCH`/`DELETE`.

---

## 4. Opsi Alternatif: Wrangler CLI (Jika Suatu Saat Digunakan)

```bash
cd cloudflare
npx wrangler login
npx wrangler secret put AUTH_SECRET
npx wrangler d1 execute data-shansusdzar --remote --file=./schema.sql
npx wrangler d1 execute data-shansusdzar --remote --file=./seed.sql
npx wrangler deploy
```
