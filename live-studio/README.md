# Figer Live Studio (Windows)

Aplikasi live streaming berbasis Electron + FFmpeg.

## Fitur
- Multi-platform restream sekaligus (YouTube, Twitch, Facebook, TikTok/Kick/custom RTMP)
- Tampilan ala vMix: monitor Preview + Output, tombol Cut/Fade, bar Inputs dengan thumbnail live, hotkey (1-9, Space, Enter)
- Scene tak terbatas; sumber: layar/jendela, webcam, gambar, teks (posisi, ukuran, urutan, bulat)
- Mixer audio: mic, audio sistem, perangkat audio tambahan, file musik/jingle (loop), volume per sumber, VU meter
- Pengaturan resolusi (360p–1080p), FPS, bitrate, preset x264
- Rekam lokal (.mkv) bersamaan dengan live atau rekam saja
- **Broadcast**: overlay pesan di video (lower third / banner / running text), kirim ke chat Twitch, loop berulang, template pesan
- Input kamera (pilih perangkat, resolusi, multi-kamera, mirror)
- Video Capture Device (HDMI/USB capture card, hingga 4K, FPS, audio device ikut ditambahkan ke mixer)
- Game Capture (capture jendela game 30/60/120 fps)
- Filter per sumber: LUT 3D `.cube` (WebGL, dengan intensitas), brightness, kontras, saturasi
- Grafik: Lower Third (3 gaya, warna, auto-hide, daftar tersimpan, F1) dan Teks Berjalan/Ticker (label, kecepatan, posisi, F2)
- Panel chat penonton (embed popout chat)
- Jadwal live otomatis + auto stop

## Jalankan
```
cd live-studio
npm install
npm start
```
## Build .exe (di Windows)
```
npm run build
```
Hasil di `dist/` (installer NSIS + portable).

Catatan: stream key disimpan lokal (localStorage); jangan bagikan. Pesan broadcast ke chat YouTube/Facebook memerlukan OAuth API (belum disertakan); gunakan overlay video untuk semua platform.
