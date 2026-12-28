# Short Link

Aplikasi pemendek tautan (URL shortener) dengan kode kustom, kode QR siap unduh, batas masa aktif, dan analitik klik secara langsung. Mengusung **Ubuntu Yaru Design System** lengkap dengan **Dark Mode** dan **Light Mode**.

## Fitur Utama

- **Pemendek tautan instan** — kode acak otomatis atau kode kustom (3–40 karakter) dengan validasi kata tercadangkan.
- **Label & tanggal kedaluwarsa opsional** — tautan kedaluwarsa otomatis mengembalikan halaman status `410`.
- **Kode QR siap unduh** — pratinjau langsung serta ekspor format **SVG** dan **PNG** (1024px).
- **Analitik klik** — jumlah klik total, klik terakhir, kategori perangkat, sumber kunjungan (referrer host), dan riwayat klik terbaru tanpa menyimpan alamat IP pengunjung.
- **Manajemen real-time** — pencarian, filter status (`Semua`, `Aktif`, `Nonaktif`), tombol aktif/nonaktif cepat, edit, dan hapus dengan konfirmasi.
- **Tema Ubuntu Yaru** — tombol ubah tema Dark/Light yang tersimpan di `localStorage` (`adi_lp_theme`).
- **Autentikasi Google** — isolasi data per pemilik menggunakan Firebase Auth dan aturan keamanan Firestore.
- **QR Code Generator mandiri (`/qr`)** — buat kode QR untuk URL, teks, WhatsApp, Wi-Fi, email, atau telepon tanpa login dan tanpa menyimpan riwayat di server (kustomisasi warna, ukuran, margin, koreksi error, serta logo tengah).
- **Dashboard Super Admin (`/admin`)** — manajemen seluruh pengguna terdaftar (tangguhkan/aktifkan kembali/hapus beserta blokir permanen), ringkasan statistik global, serta moderasi penuh seluruh tautan singkat.

## Teknologi

- **Backend:** Node.js (ESM), Express, `firebase-admin`
- **Frontend:** Vite, Vanilla JavaScript, Vanilla CSS, `qrcode`, Google Fonts (`Ubuntu` & `Ubuntu Mono`)
- **Platform:** Google Cloud Run, Firestore Enterprise, Firebase Authentication

## Pengembangan Lokal

Salin file template konfigurasi terlebih dahulu lalu isi dengan kredensial Firebase Web App Anda:

```bash
cp firebase-applet-config.example.json firebase-applet-config.json
```

```bash
# Instal seluruh dependensi
bun install

# Jalankan build produksi
bun run build

# Jalankan server (default port 8080)
npm start
```

Untuk mode pengembangan frontend dengan proxy API ke server lokal:

```bash
bun run dev
```

## Deploy ke Google Cloud Run

```bash
# Pangkas devDependencies sebelum upload --no-build
rm -rf node_modules && bun install --production

# Deploy sumber ke Cloud Run (pisahkan beberapa email admin dengan tanda titik koma)
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy ringkas \
  --source . --no-build --base-image=nodejs22 --run-upload \
  --region=asia-east1 --allow-unauthenticated \
  --max=1 --no-cpu-boost \
  --set-env-vars="ADMIN_EMAILS=admin1@example.com;admin2@example.com" --quiet
```

## Lisensi & Kredit

Dikembangkan oleh [adi-muhamad.my.id](https://adi-muhamad.my.id).
