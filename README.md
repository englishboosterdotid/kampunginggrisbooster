# English Booster — Company Profile & Blog

Website company profile untuk **English Booster**, lembaga kursus bahasa Inggris di Kampung Inggris Pare, Kediri.
Dibangun untuk SEO, kecepatan, dan kemudahan pengelolaan konten tanpa CMS berbayar.

| | |
|---|---|
| **Framework** | Astro 5 (static-first, SSR hanya untuk halaman dinamis) |
| **Hosting** | Cloudflare Pages (Workers runtime) |
| **Database** | Cloudflare D1 (SQLite) — artikel, pendaftar, pengaturan |
| **Storage gambar** | ImageKit (upload langsung dari browser via signature) |
| **Styling** | Tailwind CSS v4 |
| **Bahasa konten** | Indonesia |

---

## 1. Menjalankan secara lokal

### Prasyarat

- **Node.js 22.x** (proyek ini diuji pada 22.22)
- Akun Cloudflare (untuk deploy) — tidak wajib untuk development
- Akun ImageKit (untuk upload gambar) — tidak wajib untuk development

> ⚠️ Jangan memakai Node di bawah 22. Astro 5 memerlukan Node `>=18.20`, tetapi toolchain di sini
> diuji pada 22.x.

### Langkah

```bash
# 1. Install dependencies
npm install

# 2. Salin variabel environment
cp .dev.vars.example .dev.vars

# 3. Isi SESSION_SECRET dengan string acak
node -e "console.log(crypto.randomBytes(32).toString('hex'))"

# 4. Buat tabel di database lokal (SQLite via wrangler)
npm run db:init

# 5. Buat akun admin pertama
npm run db:seed -- --email=admin@kampunginggrisbooster.com --password=RahasiaSekali123

# 6. Jalankan dev server
npm run dev
```

Buka:
- Website → http://localhost:4321
- Admin → http://localhost:4321/admin

---

## 2. Konfigurasi ImageKit

Upload gambar dilakukan **langsung dari browser ke ImageKit**. Worker hanya membuat
signature HMAC berumur 30 menit, sehingga `IMAGEKIT_PRIVATE_KEY` tidak pernah dikirim ke client.

### Cara A — dari panel admin (tanpa sentuh kode)

1. Masuk ke [ImageKit Dashboard → Developer Options](https://imagekit.io/dashboard/developer/api-keys)
2. Salin **Public key**, **Private key**, dan **URL endpoint**
3. Buka **Admin → Pengaturan → ImageKit — penyimpanan gambar**
4. Tempel ketiga nilai tersebut, lalu klik **Tes koneksi**
5. Kalau muncul "Terhubung ke …", klik **Simpan pengaturan**

Nilai yang disimpan di database **menimpa** environment variable, jadi kredensial bisa
diganti kapan saja tanpa deploy ulang. Private key disimpan sebagai field rahasia: kotak
input selalu kosong, dan mengosongkannya berarti mempertahankan nilai lama.

### Cara B — lewat environment variable

Isi `.dev.vars` (lokal) atau `wrangler pages secret put` (produksi):

```env
IMAGEKIT_PUBLIC_KEY="public_xxxxxxxx"
IMAGEKIT_PRIVATE_KEY="private_xxxxxxxx"
IMAGEKIT_URL_ENDPOINT="https://ik.imagekit.io/your_imagekit_id"
IMAGEKIT_FOLDER="/english-booster/blog"
```

Status integrasi (Cloudflare D1, ImageKit, session secret, setup token) bisa dilihat di
**Admin → Pengaturan** dan di halaman **Admin → Media**.

Gambar yang diunggah otomatis mendapat transformasi `f-auto,q-82,w-<lebar>` saat ditampilkan,
sehingga browser menerima WebP/AVIF sesuai dukungannya.

---

## 3. Deploy ke Cloudflare Pages

### 3.0 Token API Cloudflare — izin yang dibutuhkan

Kalau kamu deploy dari terminal atau CI (bukan lewat dashboard), buat token di
**My Profile → API Tokens → Create Token → Custom token**.

**Pilihan 1 — Custom token (paling aman, rekomendasi):**

| Permission group | Akses | Dipakai untuk |
|---|---|---|
| **Account → Cloudflare Pages** | Edit | `wrangler pages deploy`, baca project Pages |
| **Account → D1** | Edit | `wrangler d1 create` / `execute` (buat tabel & seed admin) |
| **Zone → DNS** | Edit | `npm run setup:domain` (membuat CNAME untuk custom domain) |
| **Zone → Zone Settings** | Read | *opsional* — verifikasi domain |

**Zone Resources:** pilih zone `kampunginggrisbooster.com` (atau *All zones from an account* bila belum ada zone).
**Account Resources:** pilih akun Cloudflare kamu saja.

**Pilihan 2 — Template bawaan Cloudflare:**

- **"Edit Cloudflare Workers"** — sudah mencakup Pages + D1 + Workers Routes. Cukup untuk semua
  perintah di panduan ini, tapi izinnya lebih luas dari yang sebenarnya dipakai.

> Catatan penting:
> - **Pages vs Workers.** Proyek ini memakai **Cloudflare Pages** (adapter `@astrojs/cloudflare`
>   menghasilkan `_worker.js` + `routes.json`). Jadi yang wajib adalah izin *Cloudflare Pages*,
>   **bukan** *Workers Scripts*. `wrangler deploy` (Workers) akan gagal — gunakan
>   `wrangler pages deploy` seperti di skrip `npm run deploy`.
> - **Secrets tidak butuh izin tambahan.** `wrangler pages secret put` memakai izin *Pages: Edit*
>   yang sama.
> - **DNS untuk custom domain.** Menghubungkan domain lewat dashboard Pages tidak butuh izin
>   DNS. Tapi kalau record-nya belum ada (status tetap `pending`, pesan
>   `CNAME record not set`), kamu perlu **Zone → DNS: Edit** agar
>   `npm run setup:domain` bisa membuatnya — atau buat dua CNAME manual di dashboard (§3.6).
> - **R2/KV tidak dipakai.** Website ini tidak menyimpan file di R2 dan tidak memakai KV, jadi
>   jangan aktifkan izin tersebut (prinsip least privilege).
> - **Workers AI tidak butuh izin token.** Binding `ai` di `wrangler.jsonc` diaktifkan saat
>   deploy dan tidak memerlukan scope API tambahan.

Set token sebagai environment variable agar tidak tertulis di shell history:

```bash
export CLOUDFLARE_API_TOKEN="token-kamu"
export CLOUDFLARE_ACCOUNT_ID="account-id-kamu"   # Dashboard → Overview, sisi kanan
```

**Atau simpan sekali di file** `.env.cloudflare` (sudah di-`.gitignore`):

```env
CLOUDFLARE_API_TOKEN=...
CLOUDFLARE_ACCOUNT_ID=...
```

Lalu jalankan perintah lewat pembungkus — token dimuat otomatis, tanpa `export` ulang
setiap buka terminal:

```bash
node scripts/cf.mjs setup:db        # jalankan npm script
node scripts/cf.mjs deploy
node scripts/cf.mjs d1 list         # argumen wrangler langsung
node scripts/cf.mjs whoami          # verifikasi token
```

Verifikasi token sebelum deploy:

```bash
npx wrangler whoami          # atau: node scripts/cf.mjs whoami
```

### 3.1 Buat database D1

**Cara otomatis (rekomendasi)** — membuat database bila belum ada, lalu menulis
`database_id` ke `wrangler.jsonc` sendiri:

```bash
export CLOUDFLARE_API_TOKEN="token-kamu"
npm run setup:db
```

Pratinjau tanpa mengubah apa pun:

```bash
npm run setup:db:dry
```

**Cara manual:**

```bash
npx wrangler login          # atau pakai CLOUDFLARE_API_TOKEN di atas
npx wrangler d1 create english-booster-db
```

Perintah di atas menampilkan `database_id`. Salin ke `wrangler.jsonc`:

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "english-booster-db",
    "database_id": "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
  }
]
```

### 3.2 Buat tabel di database produksi

Hanya untuk **database baru/kosong**:

```bash
npm run db:init:remote
```

> **⚠️ Jangan jalankan `db:init:remote` pada database yang sudah berisi data.**
> `schema.sql` diawali `DROP TABLE IF EXISTS` untuk semua tabel, jadi perintah itu
> akan **menghapus artikel, admin, pendaftar, dan pengaturan**. Untuk menambah
> tabel baru ke database yang sudah jalan, pakai migrasi bertahap di bawah ini.

#### Menambah tabel baru ke database yang sudah berisi data

```bash
npm run db:migrate:payments          # lokal
npm run db:migrate:payments:remote   # produksi
```

Migrasi memakai `CREATE TABLE IF NOT EXISTS` + `INSERT OR IGNORE`, jadi aman
dijalankan berulang dan tidak menimpa nilai pengaturan yang sudah diubah admin.
Skrip ini memverifikasi sendiri bahwa tabel benar-benar terbentuk.

### 3.3 Set secrets produksi

```bash
npx wrangler pages secret put SESSION_SECRET --project-name english-booster
npx wrangler pages secret put IMAGEKIT_PUBLIC_KEY --project-name english-booster
npx wrangler pages secret put IMAGEKIT_PRIVATE_KEY --project-name english-booster
npx wrangler pages secret put IMAGEKIT_URL_ENDPOINT --project-name english-booster
```

`SESSION_SECRET` wajib berupa string acak minimal 32 karakter:

```bash
node -e "console.log(crypto.randomBytes(32).toString('hex'))"
```

> Kredensial ImageKit **juga bisa diisi dari panel admin** (`/admin/settings` → bagian ImageKit)
> tanpa perlu `wrangler secret put`. Nilai yang disimpan di database menimpa environment variable,
> dan ada tombol **Tes koneksi** untuk memverifikasi sebelum disimpan.

### 3.4 Deploy

**Opsi A — dari terminal (paling cepat)**

```bash
npm run deploy
```

Setara dengan:

```bash
astro build && wrangler pages deploy dist --project-name=english-booster --commit-dirty=true
```

Project Pages dibuat otomatis pada deploy pertama. Untuk deploy berikutnya cukup `npm run deploy`.

**Opsi B — Git integration (auto-deploy tiap push)**

Di dashboard Cloudflare Pages:

| Setting | Nilai |
|---|---|
| Framework preset | Astro |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Node version | `22` (set `NODE_VERSION=22` di Environment variables) |

Setelah project dibuat, tambahkan binding **D1 → DB** di *Settings → Functions → D1 database bindings*,
lalu tambahkan environment variables/secrets yang sama seperti langkah 3.3.

### 3.5 Buat admin di produksi

Set `SETUP_TOKEN` sementara, lalu:

```bash
curl -X POST https://kampunginggrisbooster.com/api/setup \
  -H "content-type: application/json" \
  -d '{"token":"SETUP_TOKEN","email":"admin@domain.com","password":"minimal10karakter"}'
```

Atau langsung lewat wrangler:

```bash
npm run db:seed -- --email=admin@domain.com --password=RahasiaSekali123 --remote
```

**Hapus `SETUP_TOKEN` setelah admin pertama dibuat.**

### 3.6 Domain

Tambahkan custom domain di **Pages → Custom domains**. Cloudflare otomatis mengurus SSL, tapi
domain **tidak akan aktif** sampai record DNS-nya ada. Ada dua cara:

**Cara A — lewat script (perlu izin `Zone → DNS: Edit`)**

```bash
npm run setup:domain:check   # lihat status, tanpa mengubah apa pun
npm run setup:domain         # buat record yang kurang
```

Script ini idempoten: membuat `CNAME` apex + `www` yang mengarah ke
`english-booster-1jv.pages.dev`, dan meng-update record yang sudah ada bila targetnya beda.

**Cara B — lewat dashboard** (tanpa menambah izin token)

Buka **DNS → Records → Add record**, lalu buat dua record:

| Type | Name | Target | Proxy |
|---|---|---|---|
| CNAME | `@` | `english-booster-1jv.pages.dev` | Proxied (oranye) |
| CNAME | `www` | `english-booster-1jv.pages.dev` | Proxied (oranye) |

> `@` di Cloudflare otomatis menjadi CNAME flattening, jadi apex tetap valid meski
> secara teknis CNAME tidak boleh dipakai di root domain.

Setelah record dibuat, status domain di **Pages → Custom domains** berubah dari
`pending` → `active` dalam 1–5 menit (Cloudflare menerbitkan sertifikat otomatis).

**Kalau status tetap `pending` dengan pesan `CNAME record not set`**, artinya record DNS
belum ada — bukan masalah di aplikasi. Cek dengan:

```bash
npm run setup:domain:check
```

Terakhir, pastikan `site` di `src/lib/site.ts` dan `SITE_URL` di `wrangler.jsonc` sudah
memakai domain final (sitemap, canonical, dan JSON-LD membaca nilai ini).

---

## 4. Panel Admin

| Halaman | Fungsi |
|---|---|
| `/admin` | Dashboard: statistik artikel, pendaftar baru, jumlah pembaca |
| `/admin/posts` | Daftar artikel, filter status, pencarian |
| `/admin/posts/new` | Editor artikel baru + **generator artikel AI** |
| `/admin/media` | Pustaka gambar ImageKit (upload, salin URL, hapus) |
| `/admin/leads` | Data pendaftar dari formulir, ubah status, chat WhatsApp |
| `/admin/payments` | Transaksi Midtrans: lunas, menunggu, gagal, total diterima |
| `/admin/settings` | Integrasi (ImageKit, AI, **Midtrans**), ganti kata sandi, status sistem |

### Generator artikel AI

Halaman **Artikel baru** punya panel "Generator artikel AI". Isi topik + pengaturan
(kategori, bahasa, pembaca, nada, kata kunci, panjang), lalu tekan **Buat draf artikel**.
Editor otomatis terisi: judul, slug, isi Markdown, ringkasan, tag, dan meta SEO.

Dua penyedia, dicoba berurutan:

| Penyedia | Cara aktifkan | Catatan |
|---|---|---|
| **Workers AI** | binding `ai` di `wrangler.jsonc` | Tanpa API key, ada free tier |
| **Gemini** | isi `gemini_api_key` di `/admin/settings` | Fallback bila binding AI tidak tersedia |

Detail implementasi yang perlu diketahui saat mengubah kode:

- `src/lib/ai.ts` menyimpan prompt, parser, dan pembersih Markdown.
- **Daftar model** (`AI_MODELS`) berisi beberapa ID, dicoba berurutan. Cloudflare
  menonaktifkan model lama secara berkala — daftar ini mencegah satu deprecation
  mematikan fitur.
- **`parseModelJson()`** mengambil objek JSON pertama yang seimbang. Model sering
  membungkus JSON dengan blok kode atau kalimat pengantar, dan sering menaruh `{…}`
  di dalam nilai string (umum pada konten Markdown).
- **`normalizeMarkdown()`** memperbaiki kegagalan paling sering dari model kecil:
  heading ditulis menyambung di tengah paragraf (`…kelas. ## Mengenal Diri Sendiri
  Sebelum…`). Tanpa ini artikel tampil sebagai satu blok teks raksasa.
- **`markdownScore()`** menilai struktur + kedalaman. Kalau model pertama menghasilkan
  draf pendek tanpa heading, kandidat berikutnya ikut dicoba dan yang terbaik dipakai.
- Kalau hasilnya jauh lebih pendek dari target, panel memberi tahu jumlah kata
  sebenarnya — bukan pura-pura berhasil.

### Ganti kata sandi

Di **Pengaturan → Kata sandi**. Butuh kata sandi saat ini, minimal 10 karakter, dan
konfirmasi yang cocok. Ada indikator kekuatan + tombol tampilkan/sembunyikan.

- Aturan panjang & kekuatan ada di `src/lib/password.ts`, dipakai **bersama** oleh API
  (`POST /api/auth/password`) dan UI — jadi meter di browser tidak mungkin berbeda dari
  yang diterima server.
- Setelah berhasil, sesi diterbitkan ulang agar cookie tetap sinkron.
- Dibatasi 6 percobaan / 10 menit per IP+akun.
- Semua input kata sandi (`login`, ganti kata sandi, private key ImageKit, API key)
  memakai `src/components/admin/PasswordField.astro` — satu tempat untuk tombol mata.

### Editor artikel

- **Markdown** dengan toolbar (tebal, heading, tautan, daftar, kutipan, gambar)
- **Pratinjau langsung** — dirender di server, identik dengan tampilan publik
- **Slug otomatis** dari judul (bisa diubah manual)
- **Upload sampul** ke ImageKit dengan preview + alt text
- **SEO** — SERP preview, penghitung karakter title/description
- **Shortcut** `Ctrl/Cmd + S` untuk menyimpan

### Alur status

`Draf` → tidak tampil di publik.
`Terbit` → tampil di `/blog`, sitemap, dan RSS. Tanggal terbit otomatis diisi jika kosong.

> **Terbit tapi belum ada isi = tidak tampil.** Query publik (`getPublishedPosts`,
> `getPostBySlug`, `countPublishedPosts`) mensyaratkan `length(trim(content)) > 0`.
> Ini yang membuat impor massal aman: artikel muncul satu per satu begitu isinya
> selesai dibuat, dan tidak pernah ada halaman kosong yang terindeks Google.

### Impor artikel massal dari CSV

CSV yang didukung minimal punya tiga kolom: **judul**, **URL gambar**, **tanggal**
(format `26, Aug, 2024, 00:00:00`).

```bash
# 1. Pratinjau saja (tidak menulis apa pun)
npm run import:live

# 2. Tulis manifest + masukkan ke D1 produksi
node scripts/import-live-contents.mjs --write --seed --remote

# Uji 5 baris dulu bila ingin aman
node scripts/import-live-contents.mjs --write --seed --remote --limit 5
```

Yang dilakukan skrip:

- Parser CSV RFC-4180 (menangani tanda kutip, koma di dalam judul, `""` escape).
- Slug dibuat dari judul, duplikat diberi akhiran `-2`, `-3`, …
- **Tanggal dipertahankan apa adanya** — artikel terbit dengan kronologi aslinya,
  bukan tanggal impor.
- Kategori ditebak dari judul (`Beasiswa`, `Grammar`, `Kosakata`, `Speaking`,
  `TOEFL`, `IELTS`, `Info Kampung Inggris`, `Tips Belajar`).
- `ON CONFLICT(slug) DO UPDATE`, jadi aman dijalankan berulang.

### Membuat thumbnail unik per artikel

Artikel impor memakai thumbnail stok dari Bing (`tse1.mm.bing.net`). Masalahnya dua:
gambar itu bukan milik kita, dan mesin pencari memperlakukannya sebagai gambar stok
— tidak ada nilai tambah untuk image search, dan setiap artikel terlihat sama.

`scripts/generate-og.mjs` mengubahnya menjadi kartu bermerek yang unik per artikel:

```bash
npm run og:test      # 5 artikel dulu
npm run og:generate  # semua artikel terbit yang sudah berisi
```

Cara kerjanya: thumbnail asli di-crop (`position: 'attention'`), dijadikan grayscale,
di-blur ringan, lalu digelapkan — sehingga kartu jelas berasal dari artikel itu tapi
tidak lagi identik dengan foto stok aslinya. Di atasnya dilapisi SVG: ground navy,
pola grid, dua glow (crimson + brand), chip kategori, judul ter-wrap, logo putih, dan
label domain. Ukuran tetap 1200×630 (standar `og:image` & Twitter card).

Detail yang penting:

- **Referensi di situs bersifat build-time.** `src/lib/og.ts` memakai
  `import.meta.glob` untuk membaca isi `public/images/og/` saat build. Worker tidak
  pernah menyentuh disk. Kartu yang ada juga otomatis masuk `_routes.json` sebagai
  `exclude`, jadi dilayani langsung dari edge tanpa invokasi Worker.
- **Ada fallback.** Kalau kartu untuk suatu slug belum dibuat, `og:image` memakai
  `cover_url` artikel — bukan tautan rusak.
- **Pembersihan otomatis.** Pada run penuh (`npm run og:generate`), kartu yang
  artikelnya sudah tidak terbit/berisi akan dihapus. Pada `--limit` / `--slug`
  pembersihan dilewati, supaya tidak menghapus kartu lain.
- **Hasil deterministik.** Pemenggalan baris judul dihitung manual, jadi judul yang
  sama selalu menghasilkan berkas yang sama — tidak ada diff palsu di git.
- Ukuran rata-rata ~66 KB, total ~2 MB untuk 33 artikel.

Kartu yang dihasilkan **bukan** pengganti foto hero di halaman artikel; hero tetap
memakai `cover_url` seperti biasa. Yang diganti hanya `og:image` dan schema
`BlogPosting`, karena di situlah gambar dinilai mesin pencari dan media sosial.

### Mengisi isi artikel dengan AI

CSV hanya berisi judul, jadi isinya dibuat terpisah. Binding Workers AI hanya ada
di dalam runtime, sehingga pengisian berjalan lewat endpoint `POST /api/ai/fill`
(dijaga sesi admin) dan sebuah CLI yang memanggilnya satu per satu.

```bash
export EB_ADMIN_EMAIL="admin@kampunginggrisbooster.com"
export EB_ADMIN_PASSWORD="…"

npm run ai:fill-content -- --limit 3          # uji dulu
npm run ai:fill-content -- --length long      # sisanya
npm run ai:fill-content -- --force --limit 1  # buat ulang yang sudah ada
```

Catatan penting:

- **Satu artikel per request.** Worker punya batas CPU/waktu; batch besar dalam satu
  request akan terpotong tanpa catatan artikel mana yang selesai.
- **Tidak menimpa artikel yang sudah berisi** kecuali `--force`.
- Judul dan slug dari CSV **tidak diubah** — hanya isi, ringkasan, tag, dan meta SEO.
- Model instruksi di Workers AI cenderung berhenti jauh di bawah target (permintaan
  1400 kata dijawab ~400). Karena itu `generateDraft()` punya **satu putaran
  penyambung**: bila hasil < 70% target, ia meminta bagian H2 *tambahan* lalu
  menyisipkannya sebelum `## Kesimpulan`. Hasil nyata: 750–950 kata.
- Artikel yang ditandai `⚠ pendek` tetap disimpan — lebih baik daripada kosong — dan
  bisa dibuat ulang nanti dengan `--force`.

---

## 5. Pembayaran online (Midtrans)

Pendaftar bisa membayar DP atau penuh langsung dari `/pendaftaran` — kartu, transfer
bank, QRIS, atau e-wallet.

### Kenapa Snap, bukan Core API

Memakai **Snap** (halaman pembayaran milik Midtrans). Artinya data kartu **tidak pernah
masuk ke server ini**, sehingga proyek tidak masuk cakupan PCI-DSS. Kalau nanti butuh
tampilan checkout sendiri, itu berarti pindah ke Core API + 3DS dan menanggung seluruh
kewajiban kepatuhannya — jangan dilakukan tanpa alasan kuat.

### Konfigurasi

**Pengaturan → Midtrans** di panel admin:

| Field | Nilai |
|---|---|
| Server key | Midtrans Dashboard → Settings → Access Keys (`SB-Mid-server-…` untuk sandbox) |
| Client key | Pasangannya (`SB-Mid-client-…`) |
| Lingkungan | Sandbox untuk uji coba, Production untuk uang sungguhan |
| Persentase DP | Default 30%. Sisanya dibayar tunai saat datang. |

Lalu set **Payment Notification URL** di dashboard Midtrans ke:

```
https://kampunginggrisbooster.com/api/payments/notification
```

Tombol **Tes kredensial** menguji key tanpa menyimpannya. Tidak ada endpoint "who am I"
di Snap, jadi probe-nya adalah request transaksi dengan payload kosong: key benar
menghasilkan error *parameter* (4xx), key salah menghasilkan 401/403.

### Empat hal yang mudah salah

1. **`gross_amount` harus string apa adanya.** Midtrans menghitung
   `SHA512(order_id + status_code + gross_amount + ServerKey)`. Kalau `"195000.00"`
   di-parse jadi float lalu di-stringify ulang jadi `"195000"`, hash tidak cocok dan
   **semua notifikasi ditolak**. Di tabel `payments`, nominal disimpan sebagai
   `INTEGER` rupiah untuk alasan yang sama.
2. **Notifikasi dikirim berulang.** Midtrans mencoba ulang hingga 5× (2, 10, 30, 90,
   210 menit). Handler memakai `UPDATE` idempoten per `order_id`, bukan insert.
3. **Jangan pernah percaya body notifikasi tanpa verifikasi.** Signature diperiksa
   dengan perbandingan waktu-konstan sebelum satu baris pun ditulis.
4. **"Berhasil" bukan sekadar `settlement`.** Kartu kredit memakai `capture` +
   `fraud_status: accept`. Selain itu masih `pending`. Untuk notifikasi dengan tanda
   tangan salah, handler membalas **401** supaya Midtrans berhenti mencoba.

### Halaman yang terlibat

| Path | Isi |
|---|---|
| `/pendaftaran` | Formulir pendaftaran + panel **Bayar DP online** (hanya muncul kalau Midtrans aktif) |
| `/api/payments/create` | Membuat transaksi Snap, mengembalikan token + redirect URL |
| `/api/payments/notification` | Webhook Midtrans — satu-satunya penulis status pembayaran |
| `/pembayaran/[orderId]` | Status publik untuk pendaftar; menyegarkan sendiri tiap 15 detik. `noindex`. |
| `/admin/payments` | Daftar transaksi + total diterima |

Kalau kredensial belum diisi, `/pendaftaran` tetap berjalan seperti biasa (formulir
saja) — tidak ada error, tidak ada tombol mati.

---

## 6. Fitur SEO

| Fitur | Implementasi |
|---|---|
| Meta title & description per halaman | `src/lib/seo.ts` + props `BaseLayout` |
| Judul tidak terpotong | `composeTitle()` membuang brand alih-alih memotongnya saat melebihi 62 karakter |
| Canonical URL | otomatis dari `site.url` + path |
| Open Graph & Twitter Card | per halaman, gambar dari ImageKit |
| Structured data (JSON-LD) | `EducationalOrganization`, `LocalBusiness`, `WebSite`, `Course`, `BlogPosting`, `FAQPage`, `BreadcrumbList` |
| Sitemap dinamis | `/sitemap.xml` — halaman statis + program + artikel dari D1 |
| RSS feed | `/rss.xml` |
| `robots.txt` | memblokir `/admin` dan `/api` |
| Local SEO | geo meta tags (`geo.region`, `geo.position`, ICBM), `geo` + `hasMap` + `sameAs` di JSON-LD, NAP konsisten dari `src/lib/site.ts` |
| Semantic HTML | satu `h1` per halaman, hierarki heading, `alt` wajib pada gambar |
| Performance | halaman marketing diprerender, CSS inline otomatis, font `display=swap`, `loading=lazy` |
| Accessibility | skip-link, `aria-*`, fokus terlihat, `prefers-reduced-motion` |

Halaman yang **diprerender** (HTML statis): `/tentang`, `/program`, `/program/*`,
`/kontak`, `/pendaftaran`, `/galeri`, `/kebijakan-privasi`, `/404`.

Halaman yang **dirender di server** (butuh D1): `/`, `/blog`, `/blog/*`, `/admin/*`, `/api/*`,
`/sitemap.xml`, `/rss.xml`.

> Catatan: `/` (beranda) memakai SSR karena menampilkan artikel terbaru dari D1.
> Jika ingin beranda 100% statis, hapus `export const prerender = false` di `src/pages/index.astro`
> dan hapus blok "Blog" yang membaca database.

### Audit SEO cepat

Jalankan situs (`npm run dev`) lalu periksa seluruh halaman sekaligus:

```bash
node scripts/seo-audit.mjs http://localhost:4321
```

Skrip memeriksa: status HTTP, panjang & duplikasi title/description, canonical, jumlah `h1`,
kelengkapan Open Graph/Twitter, validitas JSON-LD, `alt` gambar, serta isi `sitemap.xml`
dan `robots.txt`.

---

## 7. Struktur proyek

```
├── astro.config.mjs
├── wrangler.jsonc          # konfigurasi Cloudflare Pages + D1
├── schema.sql              # skema lengkap — ⚠️ berisi DROP TABLE, untuk DB baru saja
├── .dev.vars.example       # template secrets lokal
├── public/
│   ├── _headers            # cache & security headers Cloudflare
│   ├── robots.txt
│   └── images/             # gambar statis
├── scripts/
│   ├── seed-admin.mjs      # membuat akun admin (PBKDF2)
│   ├── migrate-payments.mjs  # migrasi bertahap (CREATE TABLE IF NOT EXISTS)
│   ├── setup-d1.mjs        # buat D1 + tulis database_id
│   ├── setup-domain.mjs    # CNAME custom domain via API
│   └── seo-audit.mjs       # audit SEO seluruh halaman
└── src/
    ├── middleware.ts       # proteksi /admin, resolve user, security headers
    ├── layouts/
    │   ├── BaseLayout.astro   # SEO, font, JSON-LD, header/footer
    │   └── AdminLayout.astro  # sidebar admin
    ├── components/         # Header, Footer, ProgramCard, FAQ, PostCard, ...
    │   ├── PaymentCheckout.astro   # panel bayar DP di /pendaftaran
    │   └── admin/
    │       ├── PasswordField.astro # input sandi + tombol mata
    │       ├── PasswordCard.astro  # form ganti kata sandi
    │       └── AIGenerator.astro   # panel generator artikel AI
    ├── data/               # konten statis: program, testimoni, FAQ
    ├── lib/
    │   ├── site.ts         # identitas brand + NAP (satu sumber kebenaran)
    │   ├── db.ts           # query D1
    │   ├── auth.ts         # PBKDF2 + session cookie HMAC
    │   ├── password.ts     # aturan panjang & kekuatan (dipakai server + UI)
    │   ├── imagekit.ts     # signature upload + transformasi URL
    │   ├── ai.ts           # generator artikel (Workers AI + Gemini)
    │   ├── midtrans.ts     # Snap, verifikasi signature, idempoten
    │   ├── markdown.ts     # renderer + TOC
    │   └── seo.ts          # meta + JSON-LD builder
    └── pages/
        ├── index.astro, tentang.astro, program/, blog/, kontak.astro, ...
        ├── pembayaran/[orderId].astro  # status pembayaran publik
        ├── api/            # contact, auth, posts, imagekit, leads, settings
        │   └── payments/   # create + notification (webhook Midtrans)
        └── admin/          # dashboard, posts, media, leads, payments, settings
```

---

## 8. Kustomisasi

### Data brand, alamat, dan kontak

Semua ada di **`src/lib/site.ts`** — nama, tagline, telepon, WhatsApp, email, alamat, geo,
sosial media, statistik, dan badge kepercayaan. Mengubah satu nilai di sini akan memperbarui
header, footer, halaman kontak, link WhatsApp, dan JSON-LD sekaligus.

### Program kursus

Edit **`src/data/programs.ts`** — nama, harga, durasi, kurikulum, dan target capaian.
Halaman `/program` dan `/program/[slug]` dibuat otomatis dari data ini.

### Testimoni, fitur, langkah, FAQ

Edit **`src/data/content.ts`**.

### Warna & tipografi

Semua design token ada di **`src/styles/global.css`** pada blok `@theme`:
navy (netral), brand (biru aksi), amber (aksen), teal (sukses).

### Gambar

Ganti file di `public/images/`:
`hero.jpg`, `about.jpg`, `og-default.jpg` (1200×630), `gallery-1.jpg` … `gallery-9.jpg`.

#### Bisakah thumbnail dibuat lewat Modal?

Bisa, dan **Modal jauh lebih cocok daripada Render** — tapi kesimpulan akhirnya tetap
sama: untuk 33 gambar, tidak perlu layanan tambahan. Bagian ini menjelaskan alasannya.

**Yang sudah dipakai sekarang.** `scripts/generate-og.mjs` merender kartu 1200×630
per artikel dengan `sharp`, lalu hasilnya disimpan sebagai aset statis:

```bash
npm run og:test      # 5 artikel dulu, untuk cek tampilan
npm run og:generate  # semua artikel yang sudah terbit & berisi
```

Hasilnya masuk ke `public/images/og/<slug>.png`, otomatis terdaftar di
`_routes.json` sebagai `exclude` (jadi dilayani langsung dari edge Cloudflare,
**nol** invokasi Worker), dan `og:image` + schema `BlogPosting` memakai kartu itu
lewat `src/lib/og.ts`. Kalau kartu belum ada, halaman otomatis memakai `cover_url`.

**Kalau nanti dipindah ke Modal**, ini yang perlu diketahui:

| Aspek | Kondisi |
|---|---|
| Biaya | **$0/bulan + $30 kredit gratis** setiap bulan (plan Starter). Tanpa kartu kredit untuk mulai. |
| Harga komputasi | CPU $0.0000131/core/detik, memori $0.00000222/GiB/detik — **ditagih per detik**, tidak ada biaya saat idle. |
| Volume | Termasuk **1 TiB/bulan gratis**. Bisa dipakai menyimpan hasil render secara permanen — inilah yang tidak dimiliki Render free tier. |
| Scheduled Function | Tersedia di plan Starter (**"limited"**; tanpa batas di Team). Ini mesin cron-nya. |
| SDK | Python, ditulis sebagai dekorator (`@app.function(schedule=modal.Cron("0 3 * * *"))`). Butuh versi Python dari pipeline render. |

**Hitungan biayanya.** Satu kartu ≈ 3 detik CPU dengan 1 core + 1 GiB:

```
33 kartu × 3 detik = ~100 detik ≈ 0.03 core-jam
0.03 × $0.0000131 × 3600 ≈ $0.0014  →  sepersepuluh sen
```

Bahkan kalau seluruh 190 artikel dirender ulang setiap malam selama sebulan penuh,
totalnya masih **di bawah $1** — dan itu pun tertutup kredit gratis $30. Jadi
soal biaya bukan pertimbangan di sini.

**Kenapa tetap tidak disarankan sekarang:**

1. **Tidak ada yang perlu diotomatiskan.** Kartu hanya perlu dibuat ulang kalau ada
   artikel baru atau judul berubah. Itu kejadiannya beberapa kali sebulan, bukan
   tiap jam. Cron harian untuk pekerjaan yang berubah sebulan sekali adalah
   kompleksitas tanpa manfaat.
2. **Ada dua sumber kebenaran.** Sekarang `public/images/og/` ikut ter-commit dan
   ikut ter-deploy bersama situs. Kalau Modal yang merender, hasilnya harus
   dikirim balik ke repo atau ke R2/ImageKit — menambah satu titik gagal dan satu
   set kredensial yang harus dijaga, demi pekerjaan 100 detik.
3. **`sharp` sudah ada dan deterministik.** Skrip yang sama menghasilkan berkas
   yang sama setiap kali dijalankan, tanpa jaringan, tanpa cold start.

**Kapan Modal benar-benar masuk akal:** ketika jumlah artikel menembus ribuan,
judulnya berubah terus (misal dari CMS), dan render jalan otomatis di CI. Pada
titik itu, memindahkan `buildSvg` + `render` ke Modal Scheduled Function dengan
volume 1 TiB gratis adalah keputusan yang tepat — kodenya sudah terpisah rapi
(`buildSvg()` murni, `render()` hanya I/O), jadi porting-nya sederhana.

Untuk kebutuhan gambar saat ini, urutan yang benar tetap: **ImageKit** (transformasi
on-the-fly, sudah dipakai), **Cloudflare Image Resizing** (edge, tanpa server),
lalu **batch lokal** seperti sekarang. Modal adalah langkah berikutnya kalau volume
sudah menuntut, bukan langkah pertama.

---

### Back-to-top

Tombol muncul setelah pengunjung menggulir ~60% tinggi layar, di atas tombol WhatsApp,
dan disembunyikan dari keyboard (`tabindex="-1"`) saat tidak terlihat. Menghormati
`prefers-reduced-motion`: tanpa animasi halus bila pengguna memilih itu.

---

## 9. Keamanan

- **Session**: cookie `HttpOnly`, `SameSite=Lax`, `Secure` (HTTPS), ditandatangani HMAC-SHA256.
  Stateless — tidak perlu round-trip database per request.
- **Password**: PBKDF2-SHA256, 100.000 iterasi, salt 16 byte acak.
- **Login throttle**: maksimal 8 percobaan per 10 menit per IP.
- **Markdown**: `html: false` — HTML mentah dari editor di-escape, mencegah XSS.
- **Form publik**: honeypot field + validasi server-side.
- **Admin**: `noindex`, `no-store`, tidak diizinkan di `robots.txt`.
- **Security headers**: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
  `Permissions-Policy` — di middleware (SSR) dan `public/_headers` (aset statis).

---

## 10. Troubleshooting

| Gejala | Penyebab & solusi |
|---|---|
| `Node.js vX is not supported by Astro` | Pakai Node 22.x. |
| `Cannot find native binding` / `rolldown` | Tree `node_modules` tidak konsisten. Hapus `node_modules` + `package-lock.json`, lalu `npm install`. Pastikan `vite` terpasang di versi 6 (lihat `devDependencies`). |
| `D1 binding "DB" is not available` | Jalankan `npm run db:init`, dan pastikan `wrangler.jsonc` punya binding `DB`. |
| Blog kosong / "Database belum terhubung" | Tabel belum dibuat, atau `database_id` masih placeholder saat deploy. |
| Upload gambar gagal | Cek tiga variabel ImageKit di `Admin → Pengaturan`. Signature berlaku 30 menit — muat ulang halaman jika kedaluwarsa. |
| Login selalu gagal | `SESSION_SECRET` belum diset, atau tabel `users` kosong. Jalankan `npm run db:seed`. |
| Admin redirect loop | Sudah diperbaiki: `/admin/login` di-render sebagai SSR (`prerender = false`) dan middleware menormalkan trailing slash. Kalau muncul lagi, pastikan halaman login **tidak** ikut diprerender — kalau statis, parameter `?next=` tidak pernah terbaca. |
| Custom domain `pending`, pesan `CNAME record not set` | Record DNS belum ada. Jalankan `npm run setup:domain`, atau buat CNAME apex + `www` → `english-booster-1jv.pages.dev` di dashboard (§3.6). |
| Tombol bayar tidak muncul di `/pendaftaran` | Server key **dan** client key harus terisi di **Pengaturan → Midtrans**. Badge di panel harus hijau (bukan "Belum aktif"). |
| `Midtrans menolak permintaan (401)` saat bayar | Key sandbox dipakai dengan lingkungan Production, atau sebaliknya. Samakan pilihan **Lingkungan** dengan asal key. |
| Pembayaran sudah dibayar tapi status masih "Menunggu" | Notification URL belum diset di dashboard Midtrans, atau signature ditolak (server key berbeda). Cek `wrangler pages deployment tail` untuk baris `notification`. |
| `Total item (…) tidak sama dengan gross_amount` | Pembulatan DP. Nominal DP dihitung `Math.round(price * percent / 100)` dan item Snap memakai angka yang sama — kalau error ini muncul, ada perubahan yang membuat keduanya berbeda. |
| `no such table: payments` | Jalankan `npm run db:migrate:payments:remote` (jangan `db:init:remote`, itu menghapus data). |

---

## 11. Perintah

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Dev server (localhost:4321) |
| `npm run build` | Build ke `dist/` |
| `npm run preview` | Preview hasil build |
| `npm run setup:db` | Buat D1 bila belum ada + tulis `database_id` ke `wrangler.jsonc` |
| `npm run setup:db:dry` | Pratinjau `setup:db` tanpa mengubah file |
| `npm run setup:domain` | Buat/update CNAME custom domain (butuh `Zone → DNS: Edit`) |
| `npm run setup:domain:check` | Lihat status domain & DNS tanpa mengubah apa pun |
| `npm run deploy` | Build + deploy ke Cloudflare Pages |
| `npm run db:init` | Buat tabel di D1 lokal |
| `npm run db:init:remote` | Buat tabel di D1 produksi — **⚠️ menghapus data yang ada** |
| `npm run db:migrate:payments` | Tambah tabel `payments` di D1 lokal (aman, tidak menghapus) |
| `npm run db:migrate:payments:remote` | Tambah tabel `payments` di D1 produksi (aman, tidak menghapus) |
| `npm run db:seed -- --email=... --password=...` | Buat/reset admin (lokal) |
| `npm run db:seed:remote -- --email=... --password=...` | Buat/reset admin (produksi) |
| `npm run ai:fill-content` | Isi isi artikel impor lewat AI (butuh `EB_ADMIN_EMAIL` + `EB_ADMIN_PASSWORD`) |
| `npm run og:generate` | Buat kartu thumbnail 1200×630 untuk semua artikel + hapus kartu usang |
| `npm run og:test` | Uji buat 5 kartu saja, untuk cek tampilan sebelum semua |
| `npm run import:live` | Pratinjau impor CSV (tanpa menulis) |
| `npm run import:live:write` | Tulis manifest CSV ke `scripts/content/live-contents.json` |
| `npm run links:suggest` | Buat peta tautan internal dari 46 artikel yang bisa diindeks |
| `npm run links:apply -- --dry` | Pratinjau penerapan tautan prioritas (tanpa `--dry` = tulis ke D1) |
| `npm run content:sync:files` | Samakan `content/posts/*.md` dengan isi D1 setelah edit di admin |
| `npm run seo:audit` | Audit SEO semua halaman (butuh situs berjalan) |
| `npm run cf-typegen` | Generate tipe binding Cloudflare |

### Alur deploy pertama kali

```bash
export CLOUDFLARE_API_TOKEN="..."     # Pages: Edit + D1: Edit + DNS: Edit
export CLOUDFLARE_ACCOUNT_ID="..."

npm run setup:db                      # buat D1 + patch wrangler.jsonc
npm run db:init:remote                # buat tabel
npx wrangler pages secret put SESSION_SECRET --project-name english-booster
npm run deploy                        # build + upload ke Pages
npm run db:seed:remote -- --email=admin@domain.com --password="RahasiaKuat123"
npm run setup:domain                  # sambungkan custom domain (CNAME apex + www)
```

Setelah `setup:domain`, tunggu 1–5 menit sampai sertifikat terbit, lalu cek:

```bash
npm run setup:domain:check            # status domain harus "active"
```

---

### Monitoring & alert

Satu endpoint untuk dipantau: `https://kampunginggrisbooster.com/api/health`.
Balas `200` bila Worker hidup, D1 bisa dibaca, dan jumlah artikel publik tidak
kosong. Balas `503` bila database mati atau jumlah artikel turun di bawah
`HEALTH_MIN_PUBLISHED`.

Untuk mengirim notifikasi ke Slack/Discord (opsional):

```bash
npx wrangler pages secret put ALERT_WEBHOOK_URL --project-name english-booster
```

Variabel ini dipakai dua tempat:

- `src/middleware.ts` — exception dan respons 5xx;
- `src/pages/api/health.ts` — D1 mati atau jumlah artikel di bawah batas.

Webhook menerima JSON `{ text, event, path, ...detail }`. Kosongkan variabel
bila cukup mengandalkan log Worker.

© English Booster. Dibangun dengan Astro + Cloudflare.
