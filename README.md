# asesmen-sman1kk

Aplikasi Asesmen Akhir SMAN 1 Kuala Kapuas yang siap dijalankan secara lokal maupun di-deploy ke **Cloudflare Workers (Static Assets + Worker API + D1 Database)**.

## Struktur Proyek

- `index.html` & `Gemini_Generated_Image_68c0b3c95dd4e513.jpeg` — Antarmuka aplikasi statis (PWA).
- `src/worker.js` — Cloudflare Worker API (`/api/health`, `/api/sync`, `/api/results`) dan penyajian aset statis.
- `migrations/0001_init.sql` — Skema awal database Cloudflare D1 (`app_state` dan `exam_results`).
- `wrangler.jsonc` — Konfigurasi Wrangler untuk Workers Static Assets + D1.
- `.assetsignore` — Daftar file/folder yang tidak ikut diunggah sebagai aset statis publik.

## Langkah Setup & Deploy Wrangler

1. Pasang dependensi (jika menjalankan Wrangler dari proyek ini):
   ```bash
   npm install
   ```
2. Login ke akun Cloudflare:
   ```bash
   npx wrangler login
   ```
3. Buat database D1 (untuk deploy produksi) lalu salin `database_id` ke `wrangler.jsonc`:
   ```bash
   npm run db:create
   ```
4. Jalankan migrasi D1:
   - Lokal: `npm run db:migrate:local`
   - Produksi (remote): `npm run db:migrate:remote`
5. Jalankan preview lokal atau deploy ke Cloudflare:
   ```bash
   npm run dev
   npm run deploy
   ```
