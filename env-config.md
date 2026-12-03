# Panduan Konfigurasi Environment (`env-config.md`)

Dokumen ini menjelaskan seluruh variabel environment yang digunakan aplikasi **Shansus Dzar Indonesia**, di mana variabel tersebut ditempatkan (langsung di **Cloudflare Worker / Pages**), serta cara mendapatkan nilainya.

---

## 1. Mengapa `.env.example` Hanya Memuat `GEMINI_API_KEY` & `APP_URL`?

Seluruh kredensial eksternal (**ImageKit.io** dan **EmailJS**) tidak lagi dicantumkan di `.env.example` agar pratinjau/build di AI Studio tidak meminta input environment variable sebelum aplikasi dijalankan.

Saat deployment produksi, seluruh variabel ImageKit dan EmailJS **dimuat langsung di Cloudflare Worker** (`Settings → Variables and Secrets` pada Worker `app` atau via `cloudflare/wrangler.toml`). Frontend otomatis mengambil konfigurasi publik ImageKit (`publicKey`, `urlEndpoint`, `folder`) dari endpoint Worker `/api/cdn/imagekit-auth` dan mengirim OTP admin melalui proxy Worker `/api/email/send-otp` tanpa perlu menaruh variabel tersebut di `.env.example` ataupun di bundle frontend.

---

## 2. Variabel di Cloudflare Worker (`Settings → Variables and Secrets`)

Buka **Cloudflare Dashboard → Compute (Workers) → Worker `app` → Settings → Variables and Secrets**, lalu tambahkan variabel berikut sesuai kebutuhan:

### A. Rahasia Wajib Worker (Type: **Secret**)

| Variabel | Keterangan |
| :--- | :--- |
| `AUTH_SECRET` | String acak minimal 32 karakter untuk menandatangani token sesi admin (JWT HMAC-SHA256). |

### B. ImageKit.io — CDN Upload Gambar (Opsional)

| Variabel | Type di Cloudflare | Lokasi di Dashboard ImageKit.io | Contoh / Catatan |
| :--- | :--- | :--- | :--- |
| `IMAGEKIT_FOLDER` | **Text** | **Media Library** → **+ New → Folder** | Misal `shansusdzar`. Default: `sdi`. |
| `IMAGEKIT_URL_ENDPOINT` | **Text** | **Developer Options** → **URL-endpoints** | Format: `https://ik.imagekit.io/<id_akun_anda>` |
| `IMAGEKIT_PUBLIC_KEY` | **Text** | **Developer Options** → **API Keys** → **Public Key** | Berawalan `public_...` |
| `IMAGEKIT_PRIVATE_KEY` | **Secret** | **Developer Options** → **API Keys** → **Private Key** | Berawalan `private_...`. **Wajib Type: Secret**, jangan pakai prefix `VITE_`. |

> **Catatan:** Worker juga tetap mendukung nama berawalan `VITE_IMAGEKIT_FOLDER`, `VITE_IMAGEKIT_URL_ENDPOINT`, dan `VITE_IMAGEKIT_PUBLIC_KEY` sebagai fallback bila sudah terlanjur dibuat di dashboard Cloudflare.

### C. EmailJS — Pengiriman OTP & Verifikasi Admin (Opsional)

| Variabel | Type di Cloudflare | Lokasi di Dashboard EmailJS | Contoh / Catatan |
| :--- | :--- | :--- | :--- |
| `EMAILJS_SERVICE_ID` | **Text** | Menu **Email Services** → pilih layanan email Anda | Salin **Service ID** (mis. `service_xxxxxxx`). |
| `EMAILJS_TEMPLATE_ID` | **Text** | Menu **Email Templates** → template OTP admin | Gunakan referensi HTML di `public/email/otp-verification.html`. |
| `EMAILJS_PUBLIC_KEY` | **Text** | Menu **Account** → **General / API Keys** | Salin **Public Key**. |
| `EMAILJS_PRIVATE_KEY` | **Secret** | Menu **Account** → **Security / API Keys** | Aktifkan **Allow EmailJS API for non-browser applications**, lalu salin **Private Key**. **Wajib Type: Secret**. |

> **Catatan:** Worker juga mendukung nama berawalan `VITE_EMAILJS_SERVICE_ID`, `VITE_EMAILJS_TEMPLATE_ID`, dan `VITE_EMAILJS_PUBLIC_KEY` sebagai fallback di Cloudflare.

#### Variabel Template yang Wajib Ada di Template EmailJS
Pastikan template email OTP Anda memakai placeholder berikut (sesuai `public/email/otp-verification.html`):
- Penerima (*To Email*): `{{to_email}}`
- Konten & Tautan: `{{to_name}}`, `{{otp_code}}`, `{{verify_url}}`, `{{login_url}}`, `{{expires_in}}`, `{{valid_until}}`, `{{brand_name}}`, `{{purpose_label}}`

---

## 3. Variabel di Cloudflare Pages (Frontend)

Di **Cloudflare Dashboard → Workers & Pages → Project Pages Anda → Settings → Variables and Secrets**:

| Variabel | Nilai | Keterangan |
| :--- | :--- | :--- |
| `VITE_DATA_API_MODE` | `remote` | Menghubungkan frontend dengan Cloudflare Worker + D1. |
| `VITE_DATA_API_BASE` | `https://app.shansusdzar.workers.dev/api/data` | URL API Worker (opsional bila `/api/*` sudah di-route di domain yang sama). |

---

## 4. Ringkasan Praktis Keamanan

1. **Jangan** menaruh kunci rahasia asli ke dalam file `.env.example`, `wrangler.toml`, atau repositori Git.
2. **Jangan** menambahkan awalan `VITE_` pada `IMAGEKIT_PRIVATE_KEY`, `EMAILJS_PRIVATE_KEY`, maupun `AUTH_SECRET` agar tidak bocor ke bundle browser publik.
3. Simpan seluruh kunci rahasia hanya di panel **Secrets** pada **Cloudflare Worker** (atau file `.env` lokal yang diabaikan `.gitignore` bila menguji lokal).
