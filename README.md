# Short Link

[![License: MIT](https://img.shields.io/badge/License-MIT-e95420.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933.svg?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646cff.svg?logo=vite&logoColor=white)](https://vitejs.dev/)
[![Firebase](https://img.shields.io/badge/Firebase-Auth%20%26%20Firestore-ffca28.svg?logo=firebase&logoColor=black)](https://firebase.google.com/)
[![Google Cloud Run](https://img.shields.io/badge/Deploy-Cloud%20Run-4285f4.svg?logo=googlecloud&logoColor=white)](https://cloud.google.com/run)

Aplikasi web **open source** pemendek tautan (*URL shortener*) dan **QR Code Generator** mandiri dengan kode kustom, batas masa aktif, analitik klik real-time, serta dukungan PWA. Mengusung **Ubuntu Yaru Design System** lengkap dengan **Dark Mode** dan **Light Mode**.

🌐 **Live Demo:** [short-link.cloud.run](https://short-link.cloud.run/)

## Tampilan Aplikasi

### Pemendek Tautan (`/`)
![Tampilan Pemendek Tautan Short Link](docs/screenshots/short-link.jpg)

### QR Code Generator (`/qr`)
![Tampilan QR Code Generator](docs/screenshots/qr-generator.jpg)

## Fitur Utama

- **Pemendek tautan instan** — kode acak otomatis atau alias kustom (3–40 karakter) dengan validasi kata tercadangkan.
- **Label & tanggal kedaluwarsa opsional** — tautan yang sudah kedaluwarsa otomatis mengembalikan halaman status `410`.
- **QR Code Generator mandiri (`/qr`)** — buat kode QR tanpa login dan 100% lokal di browser (tidak disimpan di server) untuk **URL**, **Teks**, **WhatsApp**, **Wi-Fi**, **Email**, dan **Telepon**. Mendukung preset/warna kustom, ukuran PNG (`512`, `1024`, `2048` px), margin, level koreksi error (`L`/`M`/`Q`/`H`), logo di tengah QR, unduh **PNG/SVG**, serta salin gambar/isi.
- **Kode QR siap unduh untuk tautan singkat** — pratinjau langsung serta ekspor format **SVG** dan **PNG** (`1024` px) untuk setiap tautan yang dibuat.
- **Analitik klik real-time** — jumlah klik total, klik terakhir, kategori perangkat, sumber kunjungan (*referrer host*), dan riwayat klik terbaru tanpa menyimpan alamat IP pengunjung.
- **Manajemen tautan real-time** — pencarian, filter status (`Semua`, `Aktif`, `Nonaktif`), tombol aktif/nonaktif cepat, edit, dan hapus dengan dialog konfirmasi.
- **Navigasi ringkas** — navbar minimalis (nama aplikasi, tombol tema, dan login/menu akun Google) dengan *segmented switcher* di atas konten untuk berpindah cepat antara **Short Link** dan **QR Generator**.
- **Progressive Web App (PWA)** — siap dipasang langsung ke layar utama perangkat mobile maupun desktop.
- **Tema Ubuntu Yaru** — tombol ubah tema Dark/Light yang tersimpan di `localStorage` (`adi_lp_theme`).
- **Autentikasi Google & keamanan data** — isolasi data per pemilik menggunakan Firebase Authentication dan aturan keamanan [`firestore.rules`](firestore.rules).
- **Statistik pengunjung & pengguna** — penghitung pengunjung unik dan pengguna terdaftar yang ramah privasi (tanpa menyimpan IP mentah) di footer minimalis serta tren 7 hari terakhir di Dashboard Admin.
- **Dashboard Super Admin (`/admin`)** — manajemen seluruh pengguna terdaftar (tangguhkan/aktifkan kembali/hapus beserta blokir permanen), ringkasan statistik global, serta moderasi penuh seluruh tautan singkat.

## Teknologi

- **Backend:** Node.js (ESM), Express, `firebase-admin`
- **Frontend:** Vite, Vanilla JavaScript, Vanilla CSS, `qrcode`, Google Fonts (`Ubuntu` & `Ubuntu Mono`)
- **Platform:** Google Cloud Run, Cloud Firestore, Firebase Authentication

## Struktur Proyek

```text
short-link/
├── docs/
│   └── screenshots/                    # Gambar pratinjau untuk README
├── public/                             # Aset statis, ikon PWA, manifest, & service worker
├── src/
│   ├── admin.js                        # Logika Dashboard Super Admin (/admin)
│   ├── firebase.js                     # Inisialisasi Firebase Client SDK
│   ├── main.js                         # Logika utama SPA, autentikasi, & manajemen tautan
│   ├── qr-generator.js                 # Logika QR Code Generator mandiri (/qr)
│   └── styles.css                      # Desain Ubuntu Yaru Dark/Light & layout responsif
├── index.html                          # Entry HTML utama
├── server.js                           # Server Express (redirect, API, SSR status page)
├── firestore.rules                     # Aturan keamanan Cloud Firestore
├── firebase-applet-config.example.json # Template konfigurasi Firebase Web App
├── package.json
└── LICENSE                             # Lisensi MIT
```

## Pengembangan Lokal

### Prasyarat

- **Node.js 22+** atau **Bun**
- Proyek **Firebase** dengan **Authentication (Google Sign-In)** dan **Cloud Firestore** aktif

### 1. Konfigurasi Firebase

Salin template konfigurasi lalu isi dengan kredensial Firebase Web App Anda:

```bash
cp firebase-applet-config.example.json firebase-applet-config.json
```

> File `firebase-applet-config.json` sudah masuk `.gitignore` agar kredensial lokal tidak ikut ter-commit.

Variabel lingkungan opsional yang didukung oleh `server.js`:

| Variabel | Keterangan | Default |
| --- | --- | --- |
| `PORT` | Port server HTTP | `8080` |
| `ADMIN_EMAILS` | Daftar email Super Admin (pisahkan dengan titik koma `;`) | *(kosong)* |

### 2. Instalasi, Build, dan Menjalankan Server

Menggunakan **Bun**:

```bash
# Instal seluruh dependensi
bun install

# Jalankan build produksi
bun run build

# Jalankan server (default port 8080)
npm start
```

Atau menggunakan **npm**:

```bash
# Instal seluruh dependensi
npm install

# Jalankan build produksi
npm run build

# Jalankan server (default port 8080)
npm start
```

Untuk mode pengembangan frontend dengan *hot reload* dan proxy API ke server lokal:

```bash
bun run dev
# atau
npm run dev
```

### 3. Deploy Aturan Keamanan Firestore

Pastikan aturan keamanan di [`firestore.rules`](firestore.rules) sudah di-deploy ke proyek Firebase Anda (misalnya melalui Firebase CLI):

```bash
npx firebase-tools deploy --only firestore:rules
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

## Kontribusi

Kontribusi sangat terbuka untuk siapa pun! Untuk berkontribusi:

1. **Fork** repositori ini.
2. Buat branch baru untuk fitur atau perbaikan Anda (`git checkout -b feat/nama-fitur`).
3. Commit perubahan Anda dengan pesan yang jelas (`git commit -m "feat: deskripsi singkat"`).
4. Push branch ke fork Anda (`git push origin feat/nama-fitur`).
5. Buat **Pull Request** ke branch `main`.

Untuk laporan bug atau usulan fitur, silakan buka **Issue** baru di repositori GitHub ini.

## Lisensi & Kredit

Proyek ini bersifat **open source** dan dirilis di bawah [Lisensi MIT](LICENSE).

Dikembangkan oleh [Adi Muhamad Muhsidi](https://adi-muhamad.my.id).
