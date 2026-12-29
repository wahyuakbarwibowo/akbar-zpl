# AkbarZPL

Label designer berbasis web dengan export **ZPL II** untuk printer Zebra.
Tanpa build step, tanpa `npm install` — cukup file statis.

Ini bukan kloning BarTender Enterprise. Yang ada di sini: designer + export ZPL.

## Jalankan

```bash
python3 -m http.server 8787
# buka http://localhost:8787
```

Butuh HTTP server (bukan `file://`) karena `index.html` memuat `zpl.js`
sebagai ES module.

## Fitur

- Objek: **teks**, **kotak**, **barcode 1D** (Code 128 / Code 39 / EAN-13), **QR / Data Matrix**, **gambar/logo**
- Data dari CSV: tulis `{{nama kolom}}` di teks/barcode, satu label per baris
- Nomor seri: tulis `{{no}}`, atur nomor awal (mis. `SN-0001`)
- Cetak langsung lewat Zebra Browser Print
- Drag untuk pindah, handle sudut untuk resize, arrow-key untuk nudge 0.1 mm (`Shift` = 1 mm)
- Panel properti: posisi, ukuran, rotasi, tinggi huruf, simbologi, lebar modul, HRI text
- Ukuran label bebas (mm), zoom
- Autosave ke `localStorage`; simpan/buka template sebagai JSON
- Import file `.zpl` / `.prn` / `.txt` berisi ZPL — termasuk output tool lain
  (`^FT`, `^BY` terpisah, HRI, `~SD`, `^PQ`); lihat batasannya di
  [PANDUAN.md](PANDUAN.md)
- Export `.zpl`, atau cetak/PDF lewat dialog print browser

Penjelasan perintah ZPL yang dipakai (darkness/"power", speed, konversi
mm→dots, dst) ada di **[PANDUAN.md](PANDUAN.md)**.

## Kenapa layout pakai unit `mm`

Semua posisi dan ukuran di-set dengan unit `mm` CSS asli, jadi preview
WYSIWYG dan hasil print browser 1:1 dengan ukuran fisik — tanpa konversi
px↔mm di kode. Zoom cuma `transform: scale()` di wrapper.

## ZPL

`zpl.js` menghasilkan ZPL II dan **tidak** meng-encode barcode sendiri —
printer melakukannya via perintah nativenya:

| Objek | Perintah |
|---|---|
| Teks | `^A0` (rotasi `N`/`R`/`I`/`B`) |
| Code 128 | `^BY` + `^BC` |
| Code 39 | `^BY` + `^B3` |
| EAN-13 | `^BY` + `^BE` |
| QR Code | `^BQ` |
| Data Matrix | `^BX` |
| Kotak | `^GB` |
| Gambar | `^GFA` (hitam-putih, ambang bisa diatur) |

Karakter kontrol `^ ~ \` di dalam data di-escape jadi hex lewat `^FH\`.
`^CI28` mengaktifkan UTF-8. Copies pakai `^PQ`, darkness pakai `~SD`.

bwip-js (CDN) dipakai **hanya** untuk preview di layar, tidak menyentuh
jalur cetak.

### Kalibrasi teks

Tinggi font `^A0` pada printer tidak persis sama dengan tinggi font di layar.
Field **Kalibrasi teks** (default `1.0`) mengalikan tinggi font di output ZPL
— sesuaikan setelah tes cetak pertama pada printer Anda.

## Kirim ke printer

**Cetak ke Zebra** butuh aplikasi [Zebra Browser Print](https://www.zebra.com/us/en/support-downloads/software/printer-software/browser-print.html)
berjalan di komputer yang sama, dengan printer default sudah dipilih. Saat
pertama kali, izinkan situs ini di Browser Print dan di browser. Nomor seri
awal maju otomatis setelah data terkirim; kalau memakai file unduhan, majukan
sendiri.

Alternatif tanpa Browser Print, unduh `.zpl` lalu:

```bash
nc printer.local 9100 < label.zpl        # raw TCP, port 9100
lpr -P zebra -o raw label.zpl            # via CUPS raw queue
```

## Test

```bash
node zpl.test.mjs
```

Memverifikasi konversi mm→dots, escaping karakter kontrol, dan perintah yang
dihasilkan tiap jenis objek.

## Belum ada

Baca `.xlsx` langsung (simpan sebagai CSV dulu), koneksi database, font
custom, teks multi-baris, PDF417/UPC/ITF/GS1-128, multi-template library,
auth/audit trail. Teks **Tebal** hanya tampil di preview/PDF, tidak di ZPL.
