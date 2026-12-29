# Panduan Kode & Perintah ZPL

Peta antara **kode aplikasi**, **perintah ZPL** yang dihasilkan, dan **efeknya
di printer**. Baca ini kalau mau tahu "bagian mana yang mengatur X".

## Struktur kode

| File | Isi |
|---|---|
| `index.html` | UI: kanvas designer, panel properti, tombol import/export. Tidak tahu apa-apa soal ZPL. |
| `zpl.js` | Semua logika ZPL: `toZpl()` (export), `fromZpl()` (import), `MM()` (konversi mm→dots). |
| `zpl.test.mjs` | Test: jalankan `node zpl.test.mjs`. |

## Satu label, dari atas ke bawah

Contoh output `toZpl()`:

```zpl
^XA              <- mulai format label
^PW400           <- lebar label dalam DOTS (50 mm x 203 dpi / 25.4)
^LL200           <- panjang/tinggi label dalam dots
^LH0,0           <- titik origin (0,0) di pojok kiri-atas
^CI28            <- encoding UTF-8 (biar huruf non-ASCII benar)
~SD20            <- DARKNESS / "power" pemanasan head (opsional)
^FO24,24^A0N,32,0^FH\^FDHalo^FS      <- satu objek teks
^FO24,80^BY2^BCN,88,Y,N,N^FH\^FD123^FS  <- satu barcode
^PQ3             <- jumlah cetak (opsional, hanya kalau > 1)
^XZ              <- selesai
```

Dibangun di `toZpl()` (`zpl.js`): array `head` → satu baris per elemen dari
`elementToZpl()` → `tail`.

## Yang sering ditanya: darkness / "power"

**`~SD` (Set Darkness)** mengatur seberapa panas print head — makin tinggi
makin hitam/tebal hasil cetak. Range `00–30`.

- Di UI: field **Darkness (0–30)** di panel Cetak.
- Di kode: `toZpl()` — baris `` o.darkness != null ? `~SD...` `` .
- Kosongkan field = perintah tidak dikirim = printer pakai setting-nya sendiri.
- Alternatif per-label yang relatif: `^MD` (Media Darkness, -30..30) — saat
  import, keduanya (`~SD`/`^MD`) dibaca dan diisikan ke field Darkness.

Terkait tapi **tidak** di-emit aplikasi (tambahkan manual di textarea ZPL
sebelum unduh kalau perlu):

- `^PR<a>` — print speed, mis. `^PR2` = 2 inch/detik. Lebih lambat = lebih
  hitam/presisi.
- `^MMT` / `^MMC` — print mode (tear-off / cutter).
- `^MNY` / `^MNN` — media tracking (gap sensor / continuous).

## Konversi ukuran: kenapa semua mm?

Printer berpikir dalam **dots**; 1 inch = `dpi` dots. Aplikasi berpikir dalam
**mm** supaya WYSIWYG dengan CSS `mm`. Jembatannya:

```js
MM(mm, dpi)      = mm / 25.4 * dpi     // export, zpl.js paling atas
MM_BACK(dots, …) = dots / dpi * 25.4   // import
```

Karena itu **DPI printer harus dipilih benar** (203/300/600) baik saat export
maupun saat import file `.zpl` — angka dots yang sama berarti ukuran fisik
berbeda di DPI berbeda.

## Perintah per objek (fungsi `elementToZpl`)

| Objek | ZPL | Parameter penting |
|---|---|---|
| Posisi (semua) | `^FOx,y` | koordinat pojok kiri-atas, dots |
| Teks | `^A0<rot>,<tinggi>,0` | font `0` = font skalabel bawaan; tinggi dots × field **Kalibrasi teks** |
| Kotak | `^GBw,h,tebal` | tebal garis min 1 dot |
| Lebar modul barcode | `^BY<dots>` | dari field **Lebar modul (mm)** |
| Code 128 | `^BC<rot>,<h>,<Y/N>,N,N,A` | param ke-3 = HRI (teks di bawah barcode); `A` = subset otomatis |
| Code 39 | `^B3<rot>,N,<h>,<Y/N>,N` | param ke-4 = HRI |
| EAN-13 | `^BE<rot>,<h>,<Y/N>,N` | param ke-3 = HRI |
| QR | `^BQ<rot>,2,<mag>` | mag 1–10, terbesar yang muat di kotak sesuai isi data; data diprefix `LA,` (auto-mode) |
| Data Matrix | `^BX<rot>,<mod>,200` | mod = terbesar yang muat di kotak; 200 = kualitas ECC |
| Gambar | `^GFA,…` | bitmap 1-bit seukuran dot printer |
| Data | `^FH\^FD…^FS` | `^FH\` = hex-escape aktif; `^ ~ \` di data jadi `\5E` dll (fungsi `fd`) |

Rotasi: `N`=0°, `R`=90°, `I`=180°, `B`=270° (tabel `ROT`).

Barcode **di-render printer sendiri** dari perintah di atas — bwip-js hanya
untuk preview layar, tidak ikut jalur cetak.

## Import (`fromZpl`)

Menerima `.zpl` / `.prn` / `.txt` berisi ZPL (dideteksi dari adanya `^XA`),
atau template `.json` aplikasi ini.

Yang dibaca:

- `^PW`/`^LL` → ukuran label; `~SD`/`^MD` → field Darkness; `^PQ` → Jumlah.
- Posisi `^FO` **dan** `^FT` (`^FT` menjangkar di baseline/bawah, jadi Y
  dikoreksi setinggi objek — umum di output ZebraDesigner).
- `^BY` inline maupun berdiri sendiri di awal file (berlaku untuk barcode
  setelahnya).
- `^GB`, semua font `^A*`, `^BC`/`^B3`/`^BE` (termasuk flag HRI), `^BQ`, `^BX`.

Yang **dilewati, dengan peringatan** setelah import: `^GF` (gambar bitmap), `^SN` (serial number),
format tersimpan `^DF`/`^XF`, simbologi lain (PDF417, UPC, dsb). Perintah
lain yang tidak dikenali (mis. `^PR`, `^MM`) juga disebut di peringatan.

## Alur data lengkap

```
UI (mm) ──save──> localStorage / label.json
   │
   ├─ Buat ZPL ──> toZplBatch(label, barisCSV, {dpi, copies, …}) ──> textarea / label.zpl
   │
   └─ Buka file ──> JSON.parse  ──gagal──> fromZpl(text, {dpi}) ──> UI
```
