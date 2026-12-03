# Rencana Matang & Restrukturisasi Analitik Trafik Real-Time (Cloudflare D1 — Tanpa Data Dummy)

Dokumen ini adalah cetak biru arsitektur dan rencana implementasi end-to-end untuk mengganti sistem analitik saat ini (yang masih memakai data dummy di browser dan tertolak `401` di endpoint admin) menjadi sistem **First-Party Real-Time Analytics** berbasis **Cloudflare Worker + Cloudflare D1 (`data-shansusdzar`)**.

Dokumen ini disusun agar siap dieksekusi langsung secara bertahap pada sesi implementasi berikutnya oleh developer maupun asisten AI lain tanpa perlu menebak struktur proyek.

---

## 1. Keputusan Arsitektur Terbaik

### Mengapa First-Party (Cloudflare Worker + D1) Lebih Baik daripada Sekadar GA4 / Cloudflare GraphQL?

| Kriteria | First-Party (Worker + D1) *(Dipilih)* | Cloudflare GraphQL API | Google Analytics 4 (GA4) Data API |
| :--- | :--- | :--- | :--- |
| **Akurasi Pengunjung** | Tinggi (tidak diblokir AdBlocker karena memakai endpoint domain sendiri `/api/data/analytics/track`). | Tinggi di level HTTP/CDN, tetapi mencampur request aset/API jika tidak difilter ketat. | Kehilangan ~15–30% trafik karena AdBlocker & pembatasan privasi Safari/Firefox. |
| **Metrik Bisnis Spesifik** | Melacak langsung **aksi katalog**, **konfigurasi custom**, dan **minat pesanan** sesuai skema dashboard saat ini. | **Tidak bisa** melacak interaksi tombol internal React SPA. | Butuh custom event setup + mapping rumit + jeda agregasi API. |
| **Latensi ke Dashboard** | **Real-time** (hitungan detik via D1 + Smart Polling 10–15 detik). | Near real-time (jeda beberapa menit), butuh domain ter-proxy & API Token. | `runRealtimeReport` hanya mencakup jendela 30 menit dengan kuota limit harian ketat. |
| **Biaya & Infrastruktur** | **Nol layanan tambahan** — memanfaatkan binding D1 `data-shansusdzar` yang sudah aktif. | Butuh pengelolaan `CLOUDFLARE_API_TOKEN` & `ZONE_ID`. | Butuh Google Cloud Project, Service Account JSON, & manajemen OAuth2 JWT di Worker. |

**Kesimpulan Keputusan:**
1. **Sumber Kebenaran Utama:** Gunakan **First-Party Tracking via Cloudflare Worker + D1** untuk seluruh metrik kunjungan, tayangan halaman, pengunjung aktif online, distribusi rute, dan konversi bisnis.
2. **Hapus Total Data Dummy:** Hapus seluruh generator angka sintetis di frontend (`createSeededDailyTraffic`) dan data historis fiktif jika tidak berasal dari trafik nyata.
3. **Mekanisme Real-Time Dashboard:** Gunakan **Live Session Window (5 menit terakhir)** di D1 dikombinasikan dengan **Smart Polling ringan** (cek perubahan versi setiap 10–15 detik hanya ketika tab Dashboard Admin aktif).

---

## 2. Audit Masalah Kondisi Saat Ini

Berdasarkan kode proyek saat ini, terdapat 5 akar masalah yang membuat grafik Dashboard Admin tidak real-time dan tidak akurat:

1. **Data Simulasi di Frontend (`src/store/analytics-store.ts`)**
   - `createSeededDailyTraffic()` menghasilkan data palsu 30 hari apabila cache browser kosong.
   - Browser pengunjung menyimpan state global analitik di `localStorage`/`IndexedDB` (`shansusdzar-analytics-v1`) dan menjadikannya sumber perhitungan.
2. **Endpoint Tracking Diblokir Auth Admin (`cloudflare/worker.js`)**
   - `handleAnalyticsCrud()` memanggil `requireAdminPermission(request, env, null, 'view')` di baris awal untuk semua method (`GET`, `POST`, `PUT`).
   - Pengunjung situs publik tidak memiliki token admin sehingga setiap `POST /api/data/analytics` gagal (`401 Unauthorized`) dan data kunjungan tidak pernah masuk ke D1.
3. **Logika SQL Menimpa, Bukan Menjumlahkan (`cloudflare/worker.js`)**
   - Query `ON CONFLICT(tanggal) DO UPDATE SET pengunjung = excluded.pengunjung` menimpa nilai D1 dengan snapshot browser pengirim. Jika dua pengunjung masuk bersamaan, data akan saling menimpa (*race condition*).
4. **Ketidakcocokan Zona Waktu Harian**
   - Pengunjung dan Worker harus menggunakan zona waktu bisnis konsisten (**`Asia/Jakarta` / WIB**) agar pergantian hari grafik harian terjadi tepat pukul `00:00 WIB`, bukan `07:00 WIB` (UTC).
5. **Belum Ada Mekanisme Live Update di UI Admin (`src/pages/admin/dashboard/index.tsx`)**
   - Halaman Dashboard Admin hanya membaca store hasil *bootstrap* awal dan tidak melakukan polling berkala maupun menampilkan jumlah pengunjung yang sedang aktif saat ini.

---

## 3. Desain Ulang Skema Database Cloudflare D1

Target file: `cloudflare/schema.sql`, `cloudflare/sql/arsip-analitik-kunjungan.sql`, `cloudflare/seed.sql`, dan inisialisasi aman di `cloudflare/worker.js` (`ensureSyncSchemaReady`).

### 3.1. Tabel Existing yang Dipertahankan (Dengan Perbaikan Mekanisme Write)

1. **`trafik_harian_analitik`**
   - Kolom tetap kompatibel dengan UI/API existing:
     - `tanggal TEXT PRIMARY KEY` (Format `YYYY-MM-DD` zona `Asia/Jakarta`)
     - `pengunjung INTEGER NOT NULL DEFAULT 0`
     - `tayangan_halaman INTEGER NOT NULL DEFAULT 0`
     - `aksi_katalog INTEGER NOT NULL DEFAULT 0`
     - `konfigurasi_custom INTEGER NOT NULL DEFAULT 0`
     - `minat_pesanan INTEGER NOT NULL DEFAULT 0`
     - `rute_json TEXT NOT NULL` (JSON objek `{ beranda, katalog, custom, portofolio, informasi, pesanan }`)
   - **Cara update baru:** Wajib memakai **atomic increment SQL**, termasuk update atomik JSON rute menggunakan fungsi bawaan SQLite/D1 `json_set` & `json_extract`:
     ```sql
     rute_json = json_set(
       CASE WHEN json_valid(rute_json) THEN rute_json ELSE '{}' END,
       '$.katalog',
       COALESCE(CAST(json_extract(rute_json, '$.katalog') AS INTEGER), 0) + 1
     )
     ```
     *(Catatan: `json_set` dan `json_extract` didukung penuh oleh Cloudflare D1 dan Node.js `node:sqlite` di dev lokal).*

2. **`arsip_bulanan_analitik`**
   - Kolom: `kode_bulan TEXT PRIMARY KEY` (`YYYY-MM`), `pengunjung`, `tayangan_halaman`, `minat_pesanan`.
   - **Cara update baru:** Ikut di-increment atomik dalam `db.batch([...])` setiap kali terjadi kunjungan baru (`pengunjung + 1`), tayangan (`tayangan_halaman + 1`), atau minat pesanan (`minat_pesanan + 1`), sehingga grafik **Kas & Kunjungan Bulanan** selalu sinkron real-time dengan trafik harian.

3. **`meta_rute_analitik`**
   - Tetap dipertahankan sebagai metadata label, jalur, dan variabel warna grafik donat.

### 3.2. Tabel Baru untuk Real-Time Active Visitors & Deduplikasi Unik

Tambahkan tabel **`sesi_aktif_analitik`**:

```sql
CREATE TABLE IF NOT EXISTS sesi_aktif_analitik (
  session_hash TEXT PRIMARY KEY,
  tanggal TEXT NOT NULL,
  rute_terakhir TEXT NOT NULL,
  terlihat_terakhir_ms INTEGER NOT NULL,
  dibuat_pada_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sesi_analitik_tanggal
  ON sesi_aktif_analitik(tanggal);

CREATE INDEX IF NOT EXISTS idx_sesi_analitik_last_seen
  ON sesi_aktif_analitik(terlihat_terakhir_ms);
```

**Fungsi Ganda Tabel `sesi_aktif_analitik`:**
1. **Deduplikasi Pengunjung Unik Harian di Server:**
   - `session_hash` dibentuk di server menggunakan `SHA-256(tanggalWib + ":" + clientTokenAtauIpUa + ":" + serverSalt)` sehingga **tidak pernah menyimpan IP mentah** (aman secara privasi).
   - Jika `INSERT OR IGNORE INTO sesi_aktif_analitik ...` menghasilkan `meta.changes === 1`, berarti ini **pengunjung unik baru hari ini** (`pengunjung + 1`). Jika `0`, lakukan `UPDATE` pada `terlihat_terakhir_ms` dan `rute_terakhir` tanpa menambah `pengunjung`.
2. **Metrik Real-Time "Sedang Online Sekarang":**
   - Query: `SELECT rute_terakhir, COUNT(*) AS total FROM sesi_aktif_analitik WHERE terlihat_terakhir_ms >= ? GROUP BY rute_terakhir` (jendela 5 menit = `nowMs - 300_000`).
3. **Auto-Cleanup (Menjaga D1 Tetap Ringan):**
   - Hapus baris lama (`terlihat_terakhir_ms < nowMs - 48 * 3600 * 1000`) secara berkala (misalnya dijalankan saat admin membaca analitik atau probabilistik 5% pada request tracking).

### 3.3. Pembersihan Data Dummy pada SQL Seed
- Di `cloudflare/sql/arsip-analitik-kunjungan.sql` dan `cloudflare/seed.sql`:
  - **Hapus** baris `INSERT` angka dummy (`2026-09`, `2026-10`, `2026-11`) apabila ingin database benar-benar bersih 100% dari nol.
  - Perbarui deskripsi di `transparansi_penyimpanan` (`shansusdzar-analytics-v1` atau kunci sesi anonim baru) agar jujur menjelaskan bahwa browser hanya menyimpan token sesi anonim untuk menghindari penghitungan ganda, sementara agregat statistik disimpan di server secara anonim.

---

## 4. Desain API & Keamanan di Cloudflare Worker (`cloudflare/worker.js`)

### 4.1. Endpoint Publik Pengiriman Event: `POST /api/data/analytics/track`

Memanfaatkan prefix `/api/data/*` agar otomatis kompatibel dengan `VITE_DATA_API_BASE` di produksi dan proxy `server.ts` di dev lokal (`SQLite D1`).

**Kontrak Request (`Content-Type: application/json`):**
```json
{
  "eventType": "page_view",
  "route": "katalog",
  "visitorId": "v_9f8a7b6c5d4e",
  "path": "/produk/kitchen-set"
}
```
- `eventType` (wajib, whitelist): `'page_view' | 'heartbeat' | 'catalog_action' | 'custom_config' | 'order_inquiry'`
- `route` (wajib, whitelist): `'beranda' | 'katalog' | 'custom' | 'portofolio' | 'informasi' | 'pesanan'`
- `visitorId` (opsional, string alfanumerik maks 64 char dari `sessionStorage` browser). Jika kosong, server fallback ke hash IP + User-Agent.

**Aturan Keamanan & Anti-Spam di Endpoint `/track`:**
1. **Validasi Origin (`corsHandler`)**: Hanya terima request dari domain yang diizinkan (`ALLOWED_ORIGINS`, preview Vercel/Pages/Run, localhost dev).
2. **Bot & Crawler Filter**: Tolak/abaikan (kembalikan `{ ok: true, ignored: true }` status `202` tanpa menulis ke D1) jika `User-Agent` cocok dengan pola bot umum (`/bot|crawl|spider|slurp|bingpreview|lighthouse|headlesschrome|curl|wget|python-requests/i`) atau jika `path` mengarah ke `/admin` atau `/login`.
3. **Payload Size & Rate Limiting**:
   - Tolak payload > 4 KB.
   - Terapkan rate limit per IP/session hash di Worker (mis. maks 60 event per menit per IP) agar tidak disalahgunakan untuk *metric flooding*.
4. **Eksekusi Atomik (`db.batch`)**:
   - Langkah 1: Hitung `todayWib` (`YYYY-MM-DD`) & `monthWib` (`YYYY-MM`) dengan `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' })`.
   - Langkah 2: `INSERT OR IGNORE INTO sesi_aktif_analitik ...` lalu cek `changes > 0` untuk menentukan `isNewUniqueVisitor`.
   - Langkah 3: Jika sudah ada, jalankan `UPDATE sesi_aktif_analitik SET rute_terakhir = ?, terlihat_terakhir_ms = ? WHERE session_hash = ?`.
   - Langkah 4: Jika `eventType !== 'heartbeat'`, jalankan batch UPSERT atomic increment ke `trafik_harian_analitik`, `arsip_bulanan_analitik`, dan `buildBumpSyncStatements(db, ['analytics', 'admin'])` (jangan bump `public` agar pengunjung publik tidak memicu re-fetch `public bootstrap` satu sama lain!).
   - Gunakan `ctx?.waitUntil(...)` bila sesuai atau tunggu batch singkat lalu kembalikan `202 Accepted`: `{ ok: true, tracked: true }`.

> **Catatan Penting Performa `sync-state`:**
> Jangan bump scope `'public'` saat tracking pengunjung terjadi! Cukup bump scope `'analytics'` dan `'admin'` di `sinkronisasi_versi`, supaya pengunjung publik tidak terus-menerus membatalkan cache katalog/produk publik.

### 4.2. Endpoint Admin Read: `GET /api/data/analytics`

Tetap dilindungi **`requireAdminPermission(request, env, null, 'view')`**.

**Struktur Response Baru:**
```json
{
  "ok": true,
  "resource": "analytics",
  "syncVersion": 42,
  "data": {
    "dailyTraffic": [
      {
        "date": "2026-12-03",
        "visitors": 18,
        "pageViews": 54,
        "catalogActions": 9,
        "customConfigs": 3,
        "orderInquiries": 2,
        "routes": {
          "beranda": 18,
          "katalog": 16,
          "custom": 6,
          "portofolio": 7,
          "informasi": 4,
          "pesanan": 3
        }
      }
    ],
    "monthlyArchive": [
      {
        "kodeBulan": "2026-12",
        "pengunjung": 18,
        "tayanganHalaman": 54,
        "minatPesanan": 2
      }
    ],
    "realtime": {
      "activeVisitorsNow": 4,
      "windowSeconds": 300,
      "activeByRoute": {
        "beranda": 1,
        "katalog": 2,
        "custom": 1,
        "portofolio": 0,
        "informasi": 0,
        "pesanan": 0
      },
      "updatedAt": "2026-12-03T09:58:00.000Z"
    },
    "metaRute": { ... }
  }
}
```
- **Query `trafik_harian_analitik`:** Ambil `ORDER BY tanggal DESC LIMIT 90` lalu balik urutannya menjadi ascending (`ASC`) agar jika database sudah berjalan >120 hari, yang terambil tetap 90 hari **terbaru** (perbaikan bug `ORDER BY tanggal ASC LIMIT 120` di kode lama yang justru berisiko mengambil 120 hari terlama!).
- **Endpoint `POST/PUT /api/data/analytics`:** Tetap khusus admin (untuk keperluan reset/administrasi atau cleanup), bukan untuk tracking pengunjung publik. Tambahkan aksi opsional `DELETE /api/data/analytics` (khusus Owner) jika admin ingin mereset statistik uji coba sebelum launch produksi.

### 4.3. Pembaruan `handleAdminBootstrap` (`GET /api/data/admin-bootstrap`)
- Ikut sertakan field `realtime` pada `fullOrPartialData.analytics` dan perbaiki query `trafik_harian_analitik` (sudah `DESC LIMIT 120` + reverse, pertahankan).

---

## 5. Restrukturisasi Frontend & State Management

### 5.1. `src/types/analytics.ts`
Tambahkan tipe baru:
- `AnalyticsTrackEventType = 'page_view' | 'heartbeat' | 'catalog_action' | 'custom_config' | 'order_inquiry'`
- `RealtimeTrafficSnapshot`:
  ```ts
  export interface RealtimeTrafficSnapshot {
    activeVisitorsNow: number;
    windowSeconds: number;
    activeByRoute: Record<VisitRouteCategory, number>;
    updatedAt: string;
  }
  ```
- Perbarui `PersistedAnalyticsPayload` dengan field opsional `realtime?: RealtimeTrafficSnapshot | null` serta `hasServerData?: boolean`.

### 5.2. `src/lib/data-repository.ts`
Tambahkan 2 fungsi bersih:
1. `trackPublicAnalyticsEvent(payload: { eventType: AnalyticsTrackEventType; route: VisitRouteCategory; visitorId: string; path?: string })`
   - Memanggil `POST ${baseUrl}/analytics/track` menggunakan `fetch(..., { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), keepalive: true })`.
   - Tidak melempar error ke UI jika jaringan gagal (*fire-and-forget* yang aman), dan hanya berjalan ketika `mode === 'remote'` atau server lokal `/api/data` tersedia.
2. `fetchAdminAnalyticsSnapshot()`
   - Memanggil `GET ${baseUrl}/analytics` dengan header autentikasi admin (`Authorization` / cookie session).
   - Dipakai oleh Dashboard Admin untuk *lightweight refresh* (hanya mengambil analitik, tidak membebani endpoint `admin-bootstrap` yang mengambil proyek, invoice, kontrak, dll).

### 5.3. `src/store/analytics-store.ts`
Restrukturisasi total menjadi **Event Emitter + Server Snapshot Holder**:
1. **Hapus Total:**
   - Hapus fungsi `createSeededDailyTraffic()`.
   - Hapus manipulasi angka agregat harian/bulanan di browser dan jangan lagi menganggap `localStorage`/`IndexedDB` sebagai sumber data trafik global.
   - Nilai awal `dailyTraffic: []`, `monthlyArchive: []`, `realtime: null`.
2. **Kelola Visitor Token Anonim (`sessionStorage`):**
   - Buat helper `getOrCreateAnonymousVisitorId()` yang menghasilkan ID acak sekali per hari/sesi (misal disimpan di `sessionStorage` dengan kunci `shansusdzar-visitor-session-v1`), bukan angka statistik.
3. **Deduplikasi Client-Side Ringan:**
   - Pastikan React StrictMode double-mount tidak mengirim `page_view` 2x untuk rute yang sama dalam < 1.500 ms.
4. **Action Store Baru:**
   - `recordPageVisit(pathname)` → tentukan `route = resolveVisitRouteCategory(pathname)`. Jika `null` (admin/login), abaikan. Jika valid, panggil `trackPublicAnalyticsEvent({ eventType: 'page_view', route, visitorId, path: pathname })`.
   - `sendPresenceHeartbeat(pathname)` → dipanggil setiap 60 detik ketika pengunjung masih aktif membuka tab (`document.visibilityState === 'visible'`), mengirim `eventType: 'heartbeat'`.
   - `recordCatalogAction()` → kirim `eventType: 'catalog_action'` dengan rute aktif saat ini (`katalog`/`beranda`).
   - `recordCustomConfiguration()` → kirim `eventType: 'custom_config'` dengan rute `'custom'`.
   - `recordOrderInquiry()` → kirim `eventType: 'order_inquiry'` dengan rute `'pesanan'`.
   - `refreshFromRemote()` → memanggil `fetchAdminAnalyticsSnapshot()` lalu memperbarui `dailyTraffic`, `monthlyArchive`, dan `realtime` di store.
   - `replaceAnalyticsFromRemote(payload)` → sinkron dari `admin-bootstrap` dan `GET /api/data/analytics`.

### 5.4. `src/components/layout/app-shell.tsx`
- Pertahankan pemanggilan `recordPageVisit(normalizedPath)` saat navigasi rute publik.
- Tambahkan `useEffect` interval **60 detik** untuk `sendPresenceHeartbeat(normalizedPath)` yang hanya aktif pada rute publik (bukan `/admin` / `/login`) dan hanya menembak jika `document.visibilityState === 'visible'`.

### 5.5. `src/lib/dashboard-analytics.ts` (Zero-Fill Tanggal & Edge Case 0 Data)
Karena tidak lagi memakai data dummy 30 hari, hari-hari tanpa kunjungan di D1 tidak akan punya baris di tabel `trafik_harian_analitik`.
1. **Tambahkan fungsi `buildContinuousDailyWindow(dailyTraffic, timeframe, anchorDateWib)`:**
   - Menghasilkan tepat `7`, `14`, atau `30` hari berurutan hingga hari ini (`Asia/Jakarta`), ditambah `7/14/30` hari sebelumnya untuk perhitungan delta (`visitorsDeltaPct`, `pageViewsDeltaPct`, `inquiriesDeltaPct`).
   - Hari yang tidak ada di D1 otomatis diisi nilai `0` untuk semua metrik dan rute.
   - Manfaat: Grafik garis `LineTrendChart` tetap rapi, kontinu per tanggal, dan jujur menampilkan `0` bila belum ada kunjungan.
2. **Validasi Pembagian Nol:**
   - Pastikan `conversionRatePct`, `avgPagesPerVisit`, `visitorsDeltaPct`, dan `buildStudioPentagonScores` aman saat total kunjungan = `0` (sudah cukup baik, tambahkan unit test khusus skenario kosong/sparse).

### 5.6. `src/pages/admin/dashboard/index.tsx` (Real-Time UI & Smart Polling)
1. **Smart Polling Otomatis (15 Detik):**
   - Tambahkan `useEffect` di `AdminDashboardPage`:
     - Saat komponen mount, langsung panggil `refreshFromRemote()` sekali agar angka langsung segar.
     - Jalankan interval setiap **15.000 ms** ketika `document.visibilityState === 'visible'`.
     - Optimasi: Cek `/api/data/sync-state` terlebih dahulu atau langsung panggil `fetchAdminAnalyticsSnapshot()` (karena payload analitik sangat kecil ~2–5 KB dan sekaligus menyegarkan hitungan `activeVisitorsNow` yang bergantung pada waktu berjalan meski tidak ada hit baru).
2. **Tampilan Metrik Real-Time di Dashboard (Bersih & Informatif):**
   - Pada grid ringkasan atas atau sub-teks kartu **Kunjungan**:
     - Tampilkan jumlah pengunjung aktif saat ini: mis. **`{activeVisitorsNow} pengunjung aktif sekarang`** (jendela 5 menit terakhir) beserta ringkasan rute yang sedang dilihat, atau kartu status ringkas tanpa badge teknis/log sistem.
   - Tampilkan *empty state* yang jelas pada grafik apabila seluruh periode memang bernilai 0 kunjungan (mis. *"Belum ada kunjungan tercatat di database D1 pada rentang waktu ini."*).
   - Tambahkan tombol ringan **"Segarkan"** (opsional di header atau biarkan otomatis + sinkronisasi waktu terakhir diperbarui dalam format jam WIB, mis. `Diperbarui 09:58 WIB`).

---

## 6. Kompatibilitas Dev Lokal (`server.ts` & `src/server/sqlite-d1.ts`)

1. Karena `server.ts` sudah meneruskan `/api/data/*` ke `cloudflare/worker.js` menggunakan adapter SQLite (`createSqliteD1Database`), endpoint baru `POST /api/data/analytics/track` dan `GET /api/data/analytics` akan **otomatis berjalan di environment lokal (`npm run dev`) dan test suite** tanpa perlu duplikasi logic di `server.ts`.
2. Pastikan `src/server/sqlite-d1.ts` berjalan lancar dengan query `json_set` dan `INSERT OR IGNORE` (Node 22 `node:sqlite` mendukung keduanya secara native; wajib diverifikasi lewat test suite).
3. Pastikan `src/lib/admin-storage-audit.ts` dan `src/lib/sql-migration.ts` disesuaikan jika masih mereferensikan data lokal dummy `shansusdzar-analytics-v1` agar tidak terjadi kebingungan audit penyimpanan di pengaturan admin.

---

## 7. Urutan Eksekusi Implementasi (Step-by-Step)

Agar implementasi berjalan mulus tanpa regresi, ikuti urutan fase berikut:

### Fase 1: Skema Database & SQL
- [ ] Update `cloudflare/schema.sql` dan `cloudflare/sql/arsip-analitik-kunjungan.sql` untuk menambahkan tabel `sesi_aktif_analitik` dan index-nya.
- [ ] Bersihkan data dummy dari `cloudflare/sql/arsip-analitik-kunjungan.sql` dan `cloudflare/seed.sql` (pertahankan `meta_rute_analitik` dan perbarui teks `transparansi_penyimpanan`).
- [ ] Perbarui `ensureSyncSchemaReady()` di `cloudflare/worker.js` agar otomatis membuat `sesi_aktif_analitik` jika D1 produksi belum menjalankan schema ulang.

### Fase 2: Backend Cloudflare Worker (`cloudflare/worker.js`)
- [ ] Tambahkan helper timezone `Asia/Jakarta` (`getWibDateParts()`), bot UA detector, dan SHA-256 session hash generator.
- [ ] Tambahkan handler publik `handleAnalyticsTrack(request, env, corsHeaders, ctx)` untuk `POST /api/data/analytics/track` dengan rate limiter, validasi whitelist, deduplikasi `sesi_aktif_analitik`, dan atomic increment D1 (`trafik_harian_analitik` + `arsip_bulanan_analitik` + `sinkronisasi_versi`).
- [ ] Perbarui `handleAnalyticsCrud` (`GET /api/data/analytics`) dan `handleAdminBootstrap` untuk menyertakan objek `realtime` (`activeVisitorsNow`, `activeByRoute`, `windowSeconds`, `updatedAt`) dan memperbaiki urutan `ORDER BY tanggal DESC LIMIT 90` + reverse.
- [ ] Tambahkan pembersihan baris `sesi_aktif_analitik` yang kedaluwarsa (> 48 jam) saat read/periodik.

### Fase 3: Client Repository & Zustand Store
- [ ] Perbarui `src/types/analytics.ts` dengan tipe tracking & `RealtimeTrafficSnapshot`.
- [ ] Tambahkan `trackPublicAnalyticsEvent()` dan `fetchAdminAnalyticsSnapshot()` di `src/lib/data-repository.ts`.
- [ ] Restrukturisasi `src/store/analytics-store.ts`: hapus `createSeededDailyTraffic()`, hapus penyimpanan agregat lokal sebagai sumber data, tambahkan `sendPresenceHeartbeat` dan `refreshFromRemote`.
- [ ] Perbarui `src/components/layout/app-shell.tsx` untuk heartbeat 60 detik pada rute publik.

### Fase 4: Logika Grafik & UI Dashboard Admin
- [ ] Perbarui `src/lib/dashboard-analytics.ts` dengan `buildContinuousDailyWindow()` (zero-fill tanggal kosong dalam zona WIB).
- [ ] Perbarui `src/pages/admin/dashboard/index.tsx` dengan **Smart Polling 15 detik** (saat tab aktif), tampilan metrik **"Pengunjung Aktif"** real-time, timestamp pembaruan WIB, dan empty state jujur.
- [ ] Audit `src/lib/admin-storage-audit.ts` & `src/pages/pengaturan` jika ada referensi key `shansusdzar-analytics-v1`.

### Fase 5: Pengujian & Verifikasi End-to-End
- [ ] Tambah unit test di `test/lib/dashboard-analytics.test.ts` untuk skenario data kosong (`[]`), tanggal berlubang (*sparse dates*), dan zero-division safety.
- [ ] Tambah integration test di `test/lib/cloudflare-worker-crud.test.ts` (menggunakan `createApp` / `worker.fetch` + SQLite in-memory) yang menguji:
  1. Pengunjung tanpa auth admin berhasil `POST /api/data/analytics/track` (`202`/`200`).
  2. Request paralel/ganda dari visitor berbeda melakukan increment atomik (`pengunjung` dan `tayangan_halaman` bertambah akurat, tidak saling menimpa).
  3. Pengunjung yang sama me-refresh halaman berkali-kali di hari yang sama hanya dihitung `1` pengunjung unik, tetapi `tayangan_halaman` bertambah.
  4. User-Agent bot diabaikan (`ignored: true`).
  5. `GET /api/data/analytics` tetap ditolak `401` tanpa auth admin, dan mengembalikan `dailyTraffic`, `monthlyArchive`, serta `realtime.activeVisitorsNow` ketika login sebagai admin.
- [ ] Jalankan `npm run lint`, `npm run build`, dan seluruh unit test (`node --test`).
- [ ] Verifikasi langsung di browser (`http://localhost:3000`): buka halaman katalog di jendela normal/incognito, lalu pantau Dashboard Admin di tab lain dan pastikan angka kunjungan, distribusi rute, dan pengunjung aktif bertambah otomatis dalam <= 15 detik tanpa refresh manual.
- [ ] Setelah deploy ke Cloudflare, jalankan migrasi SQL (`wrangler d1 execute data-shansusdzar ...`) dan deploy Worker (`wrangler deploy`).

---

## 8. Risiko Teknis & Mitigasi

1. **Kuota Write D1 Saat Trafik Tinggi:**
   - *Mitigasi:* Heartbeat diatur minimal setiap **60 detik** dan hanya saat tab aktif (`visibilityState === 'visible'`), serta bot/crawler langsung difilter sebelum menyentuh D1.
2. **Perbedaan Jam Server (UTC) vs Jam Bisnis (WIB):**
   - *Mitigasi:* Seluruh penentuan tanggal (`YYYY-MM-DD`) dan bulan (`YYYY-MM`) untuk pengelompokan D1 dan zero-fill UI wajib mengacu pada `Asia/Jakarta` (`UTC+7`).
3. **Cache Lama di Browser Admin/Pengunjung:**
   - *Mitigasi:* Hapus sisa data lama `shansusdzar-analytics-v1` saat `analytics-store` versi baru melakukan boot pertama kali (migrasi versi schema store `schemaVersion: 3`), sehingga angka dummy lama tidak pernah muncul lagi di layar admin.
