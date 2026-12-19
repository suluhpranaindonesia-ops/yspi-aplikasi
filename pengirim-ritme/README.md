# Pengirim ritme trivia (Tahap 3)

Satu-satunya pengirim terjadwal kartu trivia renungan ke grup komunitas. Dijalankan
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
3. Ambil `jadwal_kirim` `terjadwal`/`gagal` (dicoba<3) yang waktunya tiba dan kartunya `terbit`.
4. Per jadwal: cek izin grup → cek kedaluwarsa (>24 jam → `gagal` "kedaluwarsa") →
   klaim atomik (`trivia_klaim_kirim`) → kirim lewat Konsol → `terkirim`/`gagal`.
5. Gagal dicoba ulang sampai 3 kali total (dicoba bertambah tiap klaim).

## Bentuk pesan (dikenali penghubung 8773)

```
*Trivia Renungan YSPI*

*<judul>*

*<ayat_rujukan> (TB 1974)*
> <ayat_teks>

<isi>

*Renungkan:* <renungkan>
```

Ayat diambil apa adanya dari kartu (TB 1974), tidak dibuat model.
