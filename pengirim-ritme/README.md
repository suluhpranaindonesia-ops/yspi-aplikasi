# Pengirim ritme YSPI

Satu-satunya pengirim terjadwal trivia dan materi pembinaan ke grup komunitas. Dijalankan
Penjadwal Tugas Windows tiap 5 menit lewat `peluncur.vbs` (tanpa jendela).

## Berkas

| Berkas | Isi |
|---|---|
| `kirim.mjs` | pengirim: baca jadwal, klaim atomik, kirim lewat Konsol, tandai status |
| `izin-grup.json` | daftar jid grup yang BOLEH dikirimi. **Kosong = tidak mengirim apa pun.** |
| `peluncur.vbs` | peluncur tanpa jendela untuk Penjadwal Tugas |
| `data/kirim.log` | log (angka, id jadwal, status; tanpa isi kartu). Diabaikan git. |
| `uji/uji-kirim.mjs` | uji dengan Supabase & Konsol tiruan |

## Cara pakai

- Tiruan (aman, tanpa mengirim): `node kirim.mjs`
- Sungguhan (hanya Daniel/penjadwal): `node kirim.mjs --nyata` (baca kunci lokal penghubung)

## Alur satu putaran

1. Kunci berkas (satu proses saja).
2. Baca `izin-grup.json`.
3. Ambil `jadwal_kirim` `terjadwal`/`gagal` (dicoba<3) yang waktunya tiba dan kontennya `terbit`.
4. Per jadwal: cek izin grup → cek kedaluwarsa (>24 jam → `gagal` "kedaluwarsa") →
   klaim atomik (`trivia_klaim_kirim`) → kirim lewat Konsol → `terkirim`/`gagal`.
5. Hanya ECONNREFUSED dan “belum tersambung ke WhatsApp” yang boleh diulang hingga tiga klaim. Galat tak pasti langsung final. Jika pengiriman berhasil tetapi status gagal disimpan, tetap `mengirim` untuk diperiksa.

## Bentuk pesan trivia (dikenali penghubung 8773)

```
*Trivia Renungan YSPI*

*<judul>*

*<ayat_rujukan> (TB 1974)*
> <ayat_teks>

<isi>

*Renungkan:* <renungkan>
```

Ayat diambil apa adanya dari kartu (TB 1974), tidak dibuat model.

## Materi pembinaan

Migrasi 012 harus terpasang sebelum pengirim ini diaktifkan. Pakai penjadwal yang sudah ada. Kiriman materi mencantumkan bab, judul, ringkasan dan ajakan membuka Kelas saya. Peserta menjawab di halaman pribadi. Tidak ada tautan peserta di grup. Fungsi SQL `materi_setelan()` mengatur label dan jam WIB.

Cermin berjalan terpisah secara manual, tanpa mengirim pesan. Jalankan dari folder ini.

- `node cermin-materi.mjs` membaca `uji/materi.csv` ke memori. Setelan lokal diabaikan.
- Daniel membuat `cermin-materi.json` dari `cermin-materi.contoh.json` dan mengisi `url` dari Publikasikan ke web untuk tab CSV khusus materi publik. Jangan masukkan data pribadi, tautan pribadi atau bahan terbatas. Tanpa setelan nyata, cermin tidak mengakses layanan.
- `node cermin-materi.mjs --nyata --kering` menghitung perubahan tanpa menulis. Periksa daftar kode yang akan menjadi draf dan nomor baris rusak. `node cermin-materi.mjs --nyata` hanya untuk Daniel sesudah pemeriksaan.
- Pemetaan `kolom` berisi nama header. Pertahankan semua header, termasuk kolom opsional. Kode unik dan tetap, 1–60 huruf Latin, angka, tanda hubung atau garis bawah. Kelompok `guru-pak`, `ht-pouk` atau `bimbel-paud`. Bab 1–9999. Judul wajib hingga 200 karakter, ringkas 800, isi 30000, tautan HTTPS Drive/Docs 2048, tiap pertanyaan 2000. Status kosong menjadi draf. Hanya `terbit` bisa dijadwalkan.
- Satu CSV harus mencakup semua kelompok. Kode hilang menjadi draf. Kode dengan baris rusak dipertahankan, duplikat dilewati. CSV tanpa baris sah tidak mengubah bank. Pertanyaan yang diedit atau dihapus diarsipkan bersama jawaban lama.
- Uji lokal dengan `node uji/uji-cermin.mjs`, `node uji/uji-kirim.mjs` dan `node uji/uji-dua-pekan.mjs`.
