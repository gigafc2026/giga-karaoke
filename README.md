# Giga Karaoke

Aplikasi karaoke desktop untuk Windows. Putar lagu karaoke dari folder lokal (**MP4, MKV, AVI, WEBM**, **MP3+LRC**, **CDG**, dan format lain) atau streaming langsung dari **YouTube**, lengkap dengan layar lirik untuk monitor kedua, kontrol nada & tempo terpisah, kanal audio/vocal remover, antrean prioritas, running text, skor, dan efek suara.

Dibangun dengan Electron sehingga berjalan sebagai aplikasi Windows native dengan pemutar video sendiri (tanpa browser eksternal), tetapi tetap memakai mesin video Chromium agar hemat dan cepat.

![Ikon Giga Karaoke](build/icon.png)

## Fitur

**Perpustakaan lagu**
- Pemindaian sekali klik: deteksi otomatis folder lagu yang diarahkan pada Pengaturan, termasuk subfolder.
- Mengindeks video (MP4, MKV, AVI, MOV, WEBM, …), audio (MP3, M4A, WAV, FLAC, OGG, …) beserta file `.lrc`, dan pasangan **CDG + audio**.
- Metadata dasar per lagu: id, judul, artis, genre, path file, dan kanal vokal (stereo/kiri/kanan/vocal remover).
- Pemantauan folder secara langsung: file baru muncul tanpa perlu restart.
- Nama file otomatis dipecah menjadi artis + judul (`Dewa 19 - Kangen (Karaoke).mp4`).
- Pencarian instan, filter (Semua / Lokal / YouTube / Perlu konversi), dan urutan (judul, artis, terbaru, paling diputar).
- Thumbnail otomatis diambil dari frame video saat lagu diputar.
- Favorit, riwayat putar, jumlah pemutaran, sembunyikan lagu, dan edit judul/artis.

**Pemutaran**
- Dukungan beberapa format video dan audio dengan pemutar internal.
- Layar karaoke penuh (fullscreen) dengan lirik besar — tombol `F` atau Esc untuk keluar.
- Play/pause, maju/mundur, seek dengan drag, volume, mute.
- **Nada −6…+6 semitone** dan **tempo 50–150%** yang terpisah: nada digeser pitch-shifter (AudioWorklet), tempo memakai time-stretch bawaan Chromium, jadi tempo berubah tanpa merusak nada.
- **Kanal audio**: Stereo, Kiri saja, Kanan saja, atau **Vocal Remover** (L−R) untuk file karaoke stereo konvensional. Pilihan disimpan per lagu.
- Pemilihan track audio (vokal/instrumental) bila file mendukung banyak track audio.
- Putar otomatis, acak, dan ulang (lagu ini / seluruh antrean).

**Mode layar (1 layar / dual layar)**
- **1 layar** (default): semua kontrol dan lirik tampil di layar operator; tombol layar eksternal disembunyikan.
- **Dual layar**: jendela lirik terpisah, borderless fullscreen, otomatis diarahkan ke monitor/TV kedua saat aplikasi dibuka.
- Menampilkan lirik aktif, baris sebelum/berikutnya, judul lagu, dan overlay skor.
- Teks berjalan di bagian bawah: "Selanjutnya: Artis - Judul".
- Layar operator tetap dipakai untuk mengatur antrean; pilih mode dan monitor target di Pengaturan → Mode layar.

**Skor & efek suara**
- Skor muncul setelah lagu selesai (mode **acak** atau **berdasarkan level mikrofon**).
- Tombol efek suara instan: tepuk tangan, sorakan, tertawa (disintesis, tanpa file tambahan).

**Antrean**
- Tambah ke antrean atau putar berikutnya (prioritas) dari menu lagu.
- Pindahkan lagu langsung ke atas antrean lewat tombol **ke atas** pada baris antrean.
- Ubah urutan, hapus, acak, dan kosongkan antrean.
- Antrean tersimpan saat aplikasi ditutup.

**Lirik**
- Lirik tersinkron dari file `.lrc`, `.srt`, atau `.vtt` dengan nama sama di samping video.
- Panel lirik di samping pemutar dan tampilan lirik besar pada layar karaoke.
- Penggeser waktu lirik untuk koreksi sinkronisasi.

**YouTube**
- Impor lewat tautan (`watch`, `youtu.be`, `Shorts`, `live`) atau pencarian judul di dalam aplikasi.
- Diputar dengan pemutar embed resmi YouTube (butuh koneksi internet, tanpa mengunduh video).

**Mikrofon**
- Monitor mikrofon: suara mic dicampur ke speaker untuk latihan karaoke.
- Pilih perangkat input dan atur volume mikrofon.

**Lainnya**
- **MPG/MPEG** dikenali dan dikonversi otomatis ke MP4 saat pertama kali diputar; format lama lain (MKV, AVI, WMV, FLV, dll.) lewat menu **Konversi ke MP4**. Keduanya memakai FFmpeg bila terpasang.
- Buka lagu di player eksternal atau tampilkan file di Explorer.

## Rilis bertanda tangan

Installer/portable Windows bisa ditandatangani dengan sertifikat code-signing (file `.pfx`). electron-builder membaca kredensial dari variabel lingkungan, jadi sertifikat tidak pernah disimpan di repositori:

```bash
export CSC_LINK=/path/ke/sertifikat.pfx
export CSC_KEY_PASSWORD='kata-sandi-pfx'
npm run dist
```

- `CSC_LINK` menerima path file, isi base64, atau URL; `WIN_CSC_LINK` juga didukung.
- Sertifikat wajib punya Extended Key Usage **Code Signing**; tanpa itu build berhenti dengan pesan `No certificate with ExtKeyUsageCodeSigning found`.
- Tanpa `CSC_LINK`, build tetap berjalan tetapi aplikasi tidak ditandatangani (electron-builder menulis "no code signing certificate configured, signing is skipped").
- Saat build dari Linux/macOS, NSIS membuat uninstaller dengan menjalankan installer di Wine, jadi Wine wajib tersedia.

Periksa hasilnya di Windows dengan `Get-AuthenticodeSignature "Giga Karaoke Setup 1.0.0.exe"`, atau di Linux/macOS dengan `osslsigncode verify`.

## Persyaratan

- Windows 10/11 (x64)
- Node.js 20+ (hanya untuk menjalankan dari source atau membuat installer)
- FFmpeg di `PATH` — opsional, untuk fitur konversi format (termasuk MPG/MPEG otomatis)

## Menjalankan dari source

```bash
npm install
npm start
```

Mode pengembangan (menu + DevTools):

```bash
npm run dev
```

## Membuat installer Windows

```bash
npm run dist
```

Hasil ada di folder `release/` berupa installer NSIS (`Giga Karaoke Setup 1.0.0.exe`) dan versi portable. Untuk sekadar membuat folder aplikasi tanpa installer:

```bash
npm run pack
```

## Cara pakai

1. **Tambahkan folder lagu** — tombol `+ Tambah folder` di sidebar atau di Pengaturan. Semua video di dalam folder (termasuk subfolder) otomatis masuk perpustakaan.
2. **Putar lagu** — klik kartu lagu. Gunakan ikon `+` pada kartu untuk memasukkan ke antrean.
3. **Tambahkan lagu YouTube** — tombol `YouTube` di kanan atas, tempel tautan atau cari judul.
4. **Lirik** — letakkan file `.lrc`/`.srt`/`.vtt` dengan nama sama seperti video, contoh:
   ```text
   D:\Karaoke\Dewa 19 - Kangen.mp4
   D:\Karaoke\Dewa 19 - Kangen.lrc
   ```
5. **Layar karaoke** — klik ikon layar penuh di panel kanan atau tekan `F`.
6. **Ubah nada & tempo** — tombol **Audio** di player membuka panel nada, tempo, dan kanal audio. Cocokkan dengan suara penyanyi.
7. **Kanal vokal** — pada file karaoke stereo (satu sisi musik, satu sisi vokal), pilih **Kiri** atau **Kanan**; gunakan **Vocal remover** untuk menekan vokal di tengah.
8. **Mode layar** — di Pengaturan → Mode layar, pilih **1 layar** (default) atau **Dual layar**. Pada mode dual, klik ikon monitor di player (atau tombol Buka layar) untuk menampilkan jendela lirik fullscreen di TV; Esc menutupnya.
9. **Skor & efek suara** — lagu selesai → skor tampil otomatis (bisa diatur di Pengaturan). Tombol pengeras suara di player memicu tepuk tangan/sorakan/tertawa.
10. **Mikrofon** — klik ikon mikrofon di player untuk mendengar suara sendiri. Disarankan memakai headphone.

## Pintasan keyboard

| Tombol | Fungsi |
| --- | --- |
| `Spasi` | Putar / jeda |
| `←` / `→` | Mundur / maju 5 detik (`Shift` = 30 detik) |
| `↑` / `↓` | Volume naik / turun |
| `N` / `P` | Lagu berikutnya / sebelumnya |
| `M` | Bisukan audio |
| `L` | Tampilkan / sembunyikan lirik |
| `F` | Layar karaoke penuh |
| `/` | Fokus ke kotak pencarian |
| `Esc` | Keluar dari layar karaoke / tutup dialog |

## Format media

- **Video langsung diputar:** `.mp4`, `.m4v`, `.mov`, `.webm`, `.ogv` (kodek H.264/AAC, VP8/VP9, Opus/Vorbis).
- **Audio langsung diputar:** `.mp3`, `.m4a`, `.aac`, `.wav`, `.flac`, `.ogg`, `.opus`, `.wma` — dengan lirik `.lrc`/`.srt`/`.vtt` di sampingnya.
- **CDG:** file `.cdg` dipasangkan otomatis dengan audio bernama sama; pemutaran CDG memerlukan konversi lewat FFmpeg.
- **MPG/MPEG (VCD/SVCD):** dikenali otomatis, lalu dikonversi ke MP4 saat pertama kali diputar (butuh FFmpeg). Hasilnya disimpan di folder `converted`, jadi putaran berikutnya langsung diputar tanpa menunggu konversi.
- **Butuh konversi manual:** `.mkv`, `.avi`, `.wmv`, `.ts`, `.m2ts`, `.flv`, `.vob`, `.3gp` — mesin video Chromium tidak mendukung kontainer ini. Pasang FFmpeg lalu gunakan menu **Konversi ke MP4** pada lagu. Lagu tetap bisa dibuka dengan player eksternal (mis. VLC).

Format yang tidak didukung akan menampilkan dialog berisi opsi konversi atau membuka player eksternal.

## Lokasi data

Database perpustakaan, pengaturan, thumbnail, dan hasil konversi disimpan di:

```text
%APPDATA%\Giga Karaoke\
├─ giga-karaoke.json   # daftar lagu, favorit, riwayat, pengaturan
├─ thumbnails\         # thumbnail hasil tangkapan frame
└─ converted\          # hasil konversi MP4
```

Folder video asli tidak pernah diubah atau dihapus.

## Struktur proyek

```text
src/
├─ main/                 # proses utama Electron
│  ├─ main.js            # jendela, IPC, watcher, siklus aplikasi
│  ├─ library.js         # pemindaian folder + parsing nama file
│  ├─ media-server.js    # server loopback: UI + streaming video (HTTP Range)
│  ├─ store.js           # penyimpanan JSON
│  ├─ youtube.js         # parsing tautan, oEmbed, pencarian
│  └─ transcoder.js      # deteksi FFmpeg + konversi
├─ preload/preload.js    # jembatan contextBridge yang aman
└─ renderer/             # antarmuka (HTML/CSS/ES modules)
   ├─ index.html
   ├─ screen.html        # layar lirik eksternal (Smart Screen)
   ├─ styles.css
   ├─ features.css
   ├─ screen.css
   └─ js/
      ├─ app.js          # state, routing, interaksi, skor, sinkron layar kedua
      ├─ player.js       # pemutar video lokal + YouTube
      ├─ audio-engine.js # graf Web Audio: pitch, tempo, kanal
      ├─ pitch-worklet.js# pitch shifter (AudioWorklet)
      ├─ sfx.js          # efek suara sintetis
      ├─ score.mjs       # perhitungan skor
      ├─ screen.js       # renderer layar lirik eksternal
      ├─ lyrics-parser.mjs
      ├─ ui.js           # kartu lagu, baris antrean, riwayat
      ├─ settings-view.js
      ├─ mic.js
      └─ api.js
scripts/                 # ikon & server pratinjau browser
test/                    # pengujian unit (node:test)
```

## Pengujian

```bash
npm test        # unit test parsing nama lagu, pemindaian folder, lirik, tautan YouTube
npm run smoke   # menjalankan aplikasi Electron sebentar lalu memeriksa UI
npm run preview # UI di browser untuk pratinjau tampilan
```

`npm run preview` memakai data contoh dan **audio demo** (60 detik) yang dihasilkan server, sehingga lagu contoh bisa langsung diputar di browser tanpa file media. Tombol **+ Tambah folder** juga berfungsi di pratinjau: browser meminta izin membaca folder, lalu file diputar langsung dari komputer lewat object URL (tidak diunggah ke mana pun). Di aplikasi desktop, lagu tetap berasal dari folder lokal atau YouTube.

## Catatan & batasan

- Nada dan tempo independen untuk lagu lokal (pitch shifter + time-stretch). Untuk YouTube, hanya tempo yang didukung (batasan pemutar embed).
- Pitch shifter bekerja real-time dengan granular synthesis; pada pergeseran nada ekstrem suara bisa terdengar sedikit "metalik".
- Vocal remover memakai pembatalan fase L−R, efektif hanya bila vokal berada di tengah dan file benar-benar stereo.
- Mode skor "berdasarkan mikrofon" memakai level suara (kenyaringan + konsistensi), bukan analisis melodi; hasilnya indikatif, bukan penilaian profesional.
- Pemilihan track audio vokal/instrumental mengikuti dukungan mesin video terhadap track audio ganda pada file.
- Pemutaran file `.cdg` membutuhkan konversi ke MP4 (FFmpeg); MP3+LRC diputar langsung.
- File `.mpg`/`.mpeg` dikonversi otomatis sekali ke MP4 (FFmpeg); selama FFmpeg belum terpasang, lagu masih bisa dibuka lewat player eksternal.
- Mode dual layar butuh dua monitor untuk terbuka otomatis; bila hanya satu monitor terdeteksi, layar lirik tidak dibuka otomatis dan tetap bisa dibuka manual dari Pengaturan (jendela akan menutupi layar operator, tekan Esc untuk menutup).
- YouTube diputar memakai embed resmi; aplikasi tidak mengunduh video.
- Fitur konversi membutuhkan FFmpeg yang terpasang di sistem.
