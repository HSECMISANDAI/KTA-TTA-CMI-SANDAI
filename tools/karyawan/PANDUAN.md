# Panduan: mengunci database CITA Mobile untuk karyawan

## Apa yang berubah

- **Sebelumnya:** login NIK + Nama hanya dicek di browser. Database Firebase terbuka (`if true`), jadi siapa pun di internet bisa membaca, mengubah, atau menghapus data tanpa login.
- **Sesudahnya:** setiap karyawan punya akun Firebase sendiri. Login tetap memakai NIK + Nama seperti biasa. Setelah NIK + Nama cocok, aplikasi otomatis masuk ke akun Firebase karyawan tersebut. Database hanya bisa dibuka oleh akun karyawan.
- **Penghapusan data KTA-TTA dan SpeedGun** sekarang juga dikunci di server: hanya akun admin yang bisa menghapus.
- **Pengawas Hebat** dikunci di server: data seorang peserta hanya bisa diisi, diubah, atau dihapus oleh peserta itu sendiri atau tim HSE. Karyawan lain hanya bisa melihat dashboard.
- **Daftar NIK dan nama tim HSE/admin** tidak lagi tertulis polos di kode publik. Yang tersimpan hanya sidik NIK yang tidak bisa dipakai untuk login.
- **Kiriman ke Google Sheet (Daily Activity)** tidak lagi memakai kata sandi yang tertulis di aplikasi. Apps Script memeriksa token login akun karyawan ke server Firebase.
- **Celah penyisipan kode (XSS)** lewat foto, lampiran, dan isian data sudah ditutup.
- **Mitra Kerja** tetap login dengan email + password seperti sekarang. Mitra perlu login ulang sekali setelah pembaruan ini.
- **Karyawan yang resign** cukup dihapus dari CSV, lalu skrip dijalankan lagi. Akunnya otomatis dinonaktifkan.

Catatan: login pertama di sebuah HP butuh internet. Setelah itu, login ulang (misalnya setelah aplikasi ditutup lebih dari 3 menit) tetap bisa dilakukan tanpa sinyal.

## Urutan pemasangan (ikuti berurutan)

> **Penting:** jangan unggah `index.html` ke GitHub sebelum langkah 4. File di repo ini masih berisi daftar karyawan lama yang belum punya password akun. Kalau diunggah lebih dulu, semua karyawan tidak bisa login.

### 1. Siapkan daftar karyawan

Gunakan daftar karyawan yang sama dengan sebelumnya. Simpan dari Excel sebagai CSV dengan kolom `NIK` dan `Nama`, contoh:

```
NIK;Nama
CMI051200006;Budi Santoso
```

Simpan file ini di komputer saja. **Jangan diunggah ke GitHub.**

### 2. Atur Firebase Console (https://console.firebase.google.com, project `kta-tta-cmi-sandai`)

1. Buka **Authentication → Sign-in method**.
   - Pastikan **Email/Password** aktif.
   - Pastikan **Anonymous** nonaktif.
2. Buka **Authentication → Settings → User actions**.
   - Matikan **Enable create (sign-up)**.
   - Matikan **Enable delete**.
   - Tujuannya supaya orang luar tidak bisa membuat akun sendiri.
3. Buka **Project settings → Service accounts → Generate new private key**.
   - Simpan file yang diunduh sebagai `service-account.json`.
   - File ini **sangat rahasia**: jangan diunggah atau dibagikan.

### 3. Buat akun karyawan (di komputer admin, butuh Node.js)

Di folder repo ini, jalankan:

```
npm install firebase-admin
```

Lalu jalankan:

```
GOOGLE_APPLICATION_CREDENTIALS=service-account.json node tools/karyawan/build-akun-karyawan.mjs karyawan.csv --apply
```

Admin dan tim HSE dikenali otomatis dari daftar di `index.html` (`ADMIN_PID` dan `KIMPER_ACCESS_PID`). Untuk menambah admin lain, tambahkan `--admin=NIK` di akhir perintah.

Di Windows (PowerShell), jalankan dua baris ini berurutan:

```
$env:GOOGLE_APPLICATION_CREDENTIALS="service-account.json"
node tools/karyawan/build-akun-karyawan.mjs karyawan.csv --apply
```

Skrip ini melakukan tiga hal:

- membuat file `tools/karyawan/rahasia.key`. **Simpan file ini baik-baik dan jangan diunggah.** Kalau hilang, semua password harus dibuat ulang dengan opsi `--reset-password`;
- memperbarui daftar karyawan terenkripsi di `index.html`;
- membuat atau memperbarui akun Firebase untuk setiap karyawan.

### 4. Perbarui Apps Script Daily Activity

Lakukan sebelum langkah 5, karena aplikasi versi baru tidak lagi mengirim kata sandi lama.

1. Buka Google Sheet Daily Monitoring HSE → **Extensions → Apps Script**.
2. Ganti seluruh isinya dengan isi file `Apps_Script_Daily_Activity.gs` yang baru, lalu simpan.
3. Klik **Deploy → Manage deployments**, pilih deployment yang ada, klik ikon pensil, pilih **Version: New version**, lalu **Deploy**. Dengan cara ini alamat Web App tidak berubah.
4. Buka alamat Web App di browser. Harus tampil `CITA Daily Activity sync aktif · v8`.

### 5. Unggah ke GitHub

Unggah file-file berikut:

- `index.html` (hasil langkah 3)
- `sw.js`
- `Apps_Script_Daily_Activity.gs`
- `firestore.rules`
- `.gitignore`
- `tools/karyawan/build-akun-karyawan.mjs`
- `tools/karyawan/PANDUAN.md`

**Jangan** unggah `karyawan.csv`, `service-account.json`, atau `rahasia.key`.

Tunggu 1–2 menit sampai https://hsecmisandai.github.io/KTA-TTA-CMI-SANDAI/ diperbarui.

### 6. Uji coba

Login dengan 2–3 NIK karyawan, lalu pastikan data tampil dan bisa disimpan. Coba juga simpan satu Daily Activity dan pastikan masuk ke Google Sheet.

HP yang sudah memasang aplikasi mungkin masih menampilkan versi lama sekali. Tutup lalu buka lagi aplikasinya untuk memuat versi baru.

### 7. Pasang aturan database (langkah yang benar-benar mengunci)

1. Buka **Firestore Database → Rules** di Firebase Console.
2. Bandingkan dulu aturan yang sedang aktif dengan `firestore.rules` lama. Kalau ada koleksi yang ada di console tapi tidak ada di file, beri tahu developer sebelum lanjut.
3. Tempel isi `firestore.rules` yang baru, lalu klik **Publish**.

Setelah ini, orang luar tidak bisa lagi membaca atau mengubah data.

Jika ada masalah setelah publish, rules lama bisa dipulihkan dari riwayat di halaman yang sama.

## Mengubah daftar karyawan di kemudian hari

1. Perbarui `karyawan.csv`.
2. Jalankan lagi perintah di langkah 3.
3. Unggah `index.html` yang baru.

Karyawan yang sudah tidak ada di daftar otomatis dinonaktifkan dan tidak bisa membuka data lagi.
