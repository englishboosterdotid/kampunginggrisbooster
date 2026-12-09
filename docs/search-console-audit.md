# Audit temuan Search Console — 9 Des 2026

Dokumen ini menafsirkan temuan Search Console memakai data yang sebenarnya dipakai
situs: D1 produksi, `sitemap.xml`, peta redirect 301, dan hasil `npm run audit:content`.
Tangkapan layar panel **Why pages aren't indexed** sudah tersedia dan angkanya
dibahas pada bagian "Screenshot 9 Des 2026" di bawah. Bila ada temuan lain di luar
panel itu, unggah gambarnya supaya bisa dipetakan satu per satu.

## Ringkasan angka yang benar

| Angka | Nilai | Artinya |
|---|---:|---|
| Baris `posts` | 196 | Semua baris, termasuk sisa merge |
| Artikel aktif bisa diindeks | 46 |masuk blog, RSS, sitemap, dan bisa dikunjungi |
| Arsip `noindex` | 3 | beasiswa 2025; tetap bisa dibuka lewat URL lama, tapi sengaja tidak ditawarkan ke crawler |
| Sisa artikel duplikat | 145 | isi dikosongkan, URL-nya 301 ke versi kanonik |
| Artikel terjadwal | 2 | belum tampil; tidak punya `published_at` sampai waktunya tiba |
| Tautan internal | 190 | 0 rusak, 0 yatim, 0 artikel dengan <2 atau >8 tautan keluar |
| Sitemap aktif | 60 URL | 8 halaman statis + 6 program + 46 artikel |

## Screenshot 9 Des 2026 — "Why pages aren't indexed"

Angka pada screenshot:

| Reason | Source | Pages | Status |
|---|---|---:|---|
| Not found (404) | Website | 40 | Perlu dibedakan: URL lama yang perlu 301 vs URL yang memang tidak ada |
| Excluded by 'noindex' tag | Website | 3 | **Sesuai rencana** — 3 artikel beasiswa 2025 |
| Page with redirect | Website | 3 | **Normal** — hasil merge/301; tanggalnya masih lama |
| Crawled – currently not indexed | Google systems | 234 | Bukan error teknis; Google memilih tidak mengindeks |
| Discovered – currently not indexed | Google systems | 140 | Normal untuk antrian crawl; status Validasi Passed |

Tiga baris problem sumber-website dibahas satu per satu di bawah. Dua baris
"currently not indexed" berasal dari Google systems dan bukan sesuatu yang bisa
diperbaiki dengan mengubah kode; perbaikan yang relevan adalah kualitas konten,
tautan internal, dan kesegaran sitemap.

## Penjelasan temuan yang paling sering muncul

### 1. "Sitemap hanya 48/49, bukan 193" — bukan bug

145 baris di admin dulunya terbaca sebagai "published", padahal isinya sudah
dikosongkan saat duplikat digabung. URL tersebut sekarang menjawab **301** ke artikel
kanonik. Search Console akan menampilkannya sebagai *Page with redirect* — itu
kondisi yang diharapkan. Jangan memasukkan mereka ke sitemap; biarkan Google
mengonsolidasikan sinyal ke halaman tujuan.

Panel admin sudah memisahkan **Artikel aktif**, **Dialihkan (301)**, **Draf**, dan
**Dijadwalkan** supaya angka 193 tidak lagi menyesatkan tim editor.

### 2. "Excluded by noindex" pada 3 artikel beasiswa 2025 — disengaja

Ketiga artikel beasiswa 2025 sudah kedaluwarsa:

- `beasiswa-lpdp-rp2-triliun-daftar-sekarang`
- `daftar-beasiswa-van-deventer-maas-sebelum-10-maret`
- `beasiswa-s2-rusia-2025-di-mgimo-tanpa-biaya`

Mereka masih dapat dibuka langsung dan menampilkan pemberitahuan arsip, tetapi
tidak lagi muncul di blog, RSS, artikel terkait, daftar kategori, atau sitemap.
Sebelum perbaikan ini, halaman bertanda `noindex` masih ikut masuk sitemap — kontradiksi
yang bisa membuat Search Console melaporkan halaman dikecualikan meski diminta
untuk diindeks. Sekarang sudah konsisten.

**Tindakan:** tidak perlu apa-apa. Bila salah satu beasiswa diperbarui untuk 2026,
ubah judul/tanggal, set `noindex` off, lalu minta indeks ulang lewat URL Inspection.

### 3. "Not found (404)" — bedakan URL lama dan URL yang tidak pernah ada

- Jika URL lama memang pernah jadi artikel, tambahkan aturan 301 di
  `src/lib/redirects.ts` / `scripts/build-redirects.mjs`, bukan dengan membuat
  halaman kosong.
- Jika URL tidak pernah ada (salah ketik, hasil tautan rusak), biarkan 404.
  Halaman 404 sudah punya kotak pencarian dan kategori populer, jadi pengunjung
  tetap punya jalan keluar.
- Artikel berisi yang dihapus sengaja mengembalikan 404, bukan redirect 302 —
  302 membuat crawler terus menganggap URL itu hidup.

Hasil audit terbaru: 0 tautan rusak dari halaman aktif, dan 0 tautan yang mengarah
ke artikel kosong. Artinya 40 temuan 404 pada screenshot tidak berasal dari tautan
internal situs sendiri; kemungkinan besar gabungan URL lama yang dihapus, URL pihak
ketiga, dan permintaan crawler. Bila daftar 404 di Search Console masih bisa
dibuka, kelompokkan menurut pola slug:

1. `blog/<slug>` yang dulu artikel → tambah 301 ke artikel kanonik.
2. `/program/<slug>` yang sudah diganti → 301 ke halaman program baru.
3. `wp-admin`, `wp-content`, `.php`, atau `?...` → biarkan 404.
4. Artikel aktif yang salah eja → perbaiki sumber tautannya bila ada.

Jangan menambahkan 301 untuk URL yang tidak pernah berisi konten; itu hanya
menambah aturan yang perlu dirawat.

### 4. "Crawled – currently not indexed" / "Discovered – currently not indexed"

Ini bukan error teknis; Google menunda indeksasi karena nilai relatif halaman.
Angka 234 + 140 pada screenshot besar karena Search Console menghitung semua URL
yang pernah ditemukan, termasuk variasi lama dari hasil merge. D1 produksi
mengonfirmasi hanya 46 artikel aktif yang layak diindeks; sisanya bukan halaman
baru yang perlu diperbaiki satu per satu.

Yang sudah dilakukan:

- semua 46 artikel aktif punya minimal 2 tautan keluar dan minimal 1 tautan masuk;
- 27 tautan prioritas ditambahkan ke 19 artikel, terutama ke artikel yang dulu
  punya 0 tautan masuk;
- 3 artikel dengan niat belajar kuat kini menautkan ke program spesifik
  (IELTS Preparation, Grammar Fundamental, Speaking Intensive, Business English,
  TOEFL ITP Preparation), sisanya ke katalog `/program`.

**Tindakan:** kirim ulang sitemap di Search Console, lalu pakai *Request Indexing*
hanya untuk halaman yang benar-benar prioritas. Hindari request massal — itu tidak
mempercepat indeksasi dan menambah noise.

### 5. "Duplicate without user-selected canonical"

Setiap halaman artikel memakai canonical absolut ke `/blog/<slug>` dari
`src/lib/seo.ts`. Halaman artikel yang digabung sudah 301, bukan duplikat konten.
Jika temuan ini masih muncul, cek apakah URL tersebut memakai `www`, trailing slash,
atau parameter UTM yang berbeda; canonical tetap menunjuk ke versi tanpa parameter.

### 6. Halaman terjadwal dan OG

Artikel dengan status `scheduled` belum masuk sitemap sebelum waktunya. Begitu
waktunya tiba, halaman langsung terlihat tanpa deploy karena sitemap dihasilkan
saat request. Kartu OG memakai `/images/og-default.jpg` bila kartu khusus untuk
slug itu belum ikut terdeploy — sehingga artikel yang tayang otomatis tetap punya
pratinjau yang benar.

## Cara verifikasi setelah deploy

```bash
curl -s https://kampunginggrisbooster.com/api/health
curl -s https://kampunginggrisbooster.com/sitemap.xml | grep -c '<loc>'
npm run audit:content
```

`/api/health` mengembalikan `published: 46` dan `minimum: 1`. Jika angka turun ke
0, endpoint mengembalikan 503 dan mengirim alert ke `ALERT_WEBHOOK_URL` bila
variabel itu diset.

Status live 9 Des 2026 13:53 WIB: health 200, sitemap 60 URL, dan contoh halaman
artikel/program/beasiswa arsip semuanya 200. Angka 3 `noindex` serta 3 redirect
pada screenshot sudah sesuai dengan D1 produksi (3 arsip, 145 baris 301, 46 aktif).
