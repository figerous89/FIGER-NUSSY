# AutoEdit 1-Klik — Plugin Adobe Premiere Pro

Plugin ekstensi **CEP** minimalis dengan antarmuka **1-Klik** untuk **Adobe Premiere Pro (CC 2020 – 2026+)** agar proses editing jauh lebih cepat tanpa pengaturan rumit.

## ⬇️ Download Plugin Siap Pakai

- **Download ZIP (Windows & macOS):** [AutoEdit-1-Klik-PremierePro-v1.0.0.zip](https://github.com/figerous89/FIGER-NUSSY/raw/main/release/AutoEdit-1-Klik-PremierePro-v1.0.0.zip)
- Setelah di-download, ekstrak ZIP lalu klik 2x **`INSTALL-WINDOWS.bat`** (Windows) atau **`INSTALL-MACOS.command`** (macOS).

## Fitur Utama (1-Klik)

- **⚡ AUTO EDIT PENUH (1-Klik)** — Menjalankan seluruh alur otomatis dalam sekali klik: menduplikasi sequence (aman, timeline asli tetap utuh) → memotong bagian hening → merapatkan celah + transisi audio halus → menerapkan zoom dinamis (*punch-in*).
- **✂️ Potong Hening** — Mendeteksi dan menghapus jeda diam (*dead air*) secara otomatis dengan *padding* alami agar akhir kalimat tidak terpotong kasar.
- **🔍 Zoom Dinamis (Auto Punch-In)** — Menerapkan variasi skala (*100% ↔ 112%*) secara bergantian pada setiap potongan klip *talking-head* di V1.
- **🎵 Auto Beat Video (Sesuai Lagu & Beat)** — Pilih atau tarik (*drag & drop*) file lagu `.mp3`/`.wav`/`.m4a` langsung ke panel (atau pakai musik di timeline `A2`/`A1`). Plugin otomatis mengimpor lagu ke Premiere Pro, mendeteksi **BPM & ketukan beat**, memasang *Beat Markers*, lalu **menyusun beberapa klip video menjadi montage** (dari Project Panel / `V1`) atau **memotong 1 video panjang** tepat mengikuti ritme lagu (`Tiap Beat`, `2 Beat`, atau `4 Beat`) lengkap dengan *pulse zoom* halus.
- **🧲 Rapatkan & Haluskan** — Menutup seluruh celah kosong di timeline secara sinkron dan menambahkan transisi audio *Constant Power* tipis agar sambungan tidak terdengar "klik".
- **Opsi Cepat (opsional, tersembunyi)** — Pilih 3 gaya edit 1-tap (**Cepat**, **Normal**, **Santai**) serta toggle duplikasi sequence aman.

---

## Cara Instalasi (1-Klik)

### Windows
1. Tutup Adobe Premiere Pro terlebih dahulu.
2. Klik dua kali file [`install/install-windows.bat`](install/install-windows.bat).
   *(Script otomatis mengaktifkan `PlayerDebugMode` di Registry dan menyalin plugin ke `%APPDATA%\Adobe\CEP\extensions\com.figernussy.autoedit`)*
3. Buka kembali **Adobe Premiere Pro**.
4. Masuk ke menu: **`Window` → `Extensions` → `AutoEdit 1-Klik`**.

### macOS
1. Tutup Adobe Premiere Pro terlebih dahulu.
2. Buka Terminal di folder proyek ini, lalu jalankan:
   ```bash
   chmod +x install/install-macos.sh
   ./install/install-macos.sh
   ```
3. Buka kembali **Adobe Premiere Pro**.
4. Masuk ke menu: **`Window` → `Extensions` → `AutoEdit 1-Klik`**.

---

## Dukungan Format Audio & Video

- **File `.wav`**: Langsung berjalan tanpa instalasi tambahan (*pure JavaScript WAV engine* bawaan).
- **File `.mp4`, `.mov`, `.mkv`, `.mp3`, `.aac`, dll.**: Menggunakan **FFmpeg** secara otomatis.
  - **Windows**: `winget install Gyan.FFmpeg` (atau letakkan di `C:\ffmpeg\bin\ffmpeg.exe`)
  - **macOS**: `brew install ffmpeg`

---

## Cara Pakai

1. Buka sequence yang berisi video/audio di Timeline Premiere Pro.
2. Buka panel **`Window` → `Extensions` → `AutoEdit 1-Klik`**.
3. Klik **`AUTO EDIT PENUH`** (atau pilih salah satu tombol 1-klik sesuai kebutuhan).
4. Hasil edit otomatis dibuat pada sequence baru berakhiran **`- AutoEdit`** sehingga timeline asli Anda selalu aman.

---

## Pengujian & Packaging (Developer)

```bash
# Jalankan seluruh unit test (Audio Analyzer + ExtendScript ES3)
npm test

# Kemas file plugin bersih ke folder dist/com.figernussy.autoedit
npm run build
```

## Struktur Proyek

```
├── CSXS/manifest.xml            # Manifest CEP Premiere Pro (CC 2020 - 2026+)
├── .debug                       # Konfigurasi remote debug CEP (port 8088)
├── client/
│   ├── index.html               # UI panel minimalis 1-klik
│   ├── styles.css               # Tema gelap Adobe Premiere Pro
│   └── js/
│       ├── CSInterface.js       # Bridge CEP <-> ExtendScript
│       ├── audioAnalyzer.js     # Mesin deteksi hening & beat (FFmpeg + WAV JS)
│       └── main.js              # Kontroler alur kerja 1-klik
├── host/
│   └── index.jsx                # Engine ExtendScript (ES3 strict) untuk Premiere Pro
├── install/
│   ├── install-windows.bat      # Installer otomatis Windows
│   └── install-macos.sh         # Installer otomatis macOS
├── scripts/
│   └── package-plugin.js        # Script packaging distribusi
└── tests/
    ├── audioAnalyzer.test.js    # Unit test deteksi silence & beat
    └── extendscript.test.js     # Validasi sintaks ES3 & simulasi DOM Premiere Pro
```