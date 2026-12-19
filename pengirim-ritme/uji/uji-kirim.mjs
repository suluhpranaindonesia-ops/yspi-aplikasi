// pengirim-ritme/uji/uji-kirim.mjs — uji pengirim ritme trivia (Tahap 3, bagian E) memakai
// Supabase TIRUAN (objek dalam memori) dan Konsol TIRUAN (pencatat kiriman dalam memori).
//
// Pakai:  node pengirim-ritme/uji/uji-kirim.mjs   (dari root worktree .wt-trivia-tahap3)
//
// Yang diuji (wajib Tahap 3):
//   1. kirim tepat waktu; 2. tidak dua kali (klaim atomik + sesudah galat); 3. kejar 10 jam
//   4. >24 jam kedaluwarsa; 5. 'ditahan' tidak dikirim; 6. grup di luar izin tidak dikirim;
//   7. izin kosong = nol kiriman; 8. pesan lolos pesanTrivia()/ringkasTrivia()/isiTrivia().

import assert from 'node:assert/strict';
import http from 'node:http';
import { jalankan, GalatKirim, kirimKeKonsol, susunPesanTrivia, bacaIzinGrup, sudahKedaluwarsa, terlambatMenit, ringkasanHasil } from '../kirim.mjs';

// Impor baca-saja aturan penghubung 8773 lewat jalur absolut (TIDAK diubah).
const ATURAN = 'file:///C:/Users/suluh/Documents/Codex/2026-09-14/co/outputs/yspi-supabase/aturan.mjs';
const { pesanTrivia, ringkasTrivia, isiTrivia } = await import(ATURAN);

let lulus = 0, gagal = 0;
const cek = (nama, kondisi) => { if (kondisi) { lulus++; console.log('  ok', nama); } else { gagal++; console.log('  GAGAL', nama); } };

const JID_A = '120363000000000001@g.us';
const JID_B = '120363000000000002@g.us';
const SEKARANG = Date.now();
const jam = (n) => new Date(SEKARANG - n * 3600 * 1000).toISOString();
const menit = (n) => new Date(SEKARANG - n * 60 * 1000).toISOString();

// Supabase tiruan: klaim atomik meniru trivia_klaim_kirim (status terjadwal/gagal+<3 -> mengirim).
function buatRestTiruan(rows) {
  const jadwal = new Map(rows.map((r) => [r.id, { dicoba: 0, ...r }]));
  return {
    async bacaJadwalDue(nowMs) {
      return [...jadwal.values()]
        .filter((j) => Date.parse(j.waktu) <= nowMs)
        .filter((j) => j.status === 'terjadwal' || (j.status === 'gagal' && j.dicoba < 3))
        .filter((j) => j.kartu?.status !== 'draf')
        .sort((a, b) => Date.parse(a.waktu) - Date.parse(b.waktu));
    },
    async klaim(id) {
      const j = jadwal.get(id);
      if (!j || !(j.status === 'terjadwal' || (j.status === 'gagal' && j.dicoba < 3))) return false;
      j.status = 'mengirim'; j.dicoba += 1; return true;
    },
    async tandaiTerkirim(id, nowMs) { const j = jadwal.get(id); j.status = 'terkirim'; j.terkirim_pada = new Date(nowMs).toISOString(); },
    async tandaiGagal(id, galat, { final = false } = {}) { const j = jadwal.get(id); j.status = 'gagal'; j.galat = galat; if (final) j.dicoba = 3; },
    state(id) { return { ...jadwal.get(id) }; },
  };
}

const kartu = { judul: 'Allah yang turun', ayat_rujukan: 'Filipi 2:7–8', ayat_teks: 'melainkan telah mengosongkan diri-Nya sendiri', isi: 'Dalam iman Kristen arahnya terbalik.', renungkan: 'Bagian mana dari hidup Anda yang masih terasa seperti mendaki sendiri?', status: 'terbit' };
const baris = (id, status, waktuIso, jid) => ({ id, kartu_id: 'k1', waktu: waktuIso, status, dicoba: 0, galat: '', kartu, komunitas: { jid_grup: jid || JID_A, kode: 'cilacap' } });

// 8. pesan lolos recognizer penghubung 8773.
{
  const p = susunPesanTrivia(kartu);
  cek('pesan memuat kepala "*Trivia Renungan YSPI*"', p.includes('*Trivia Renungan YSPI*'));
  cek('pesan memuat judul tebal', p.includes('*Allah yang turun*'));
  cek('pesan memuat ayat "(TB 1974)"', p.includes('*Filipi 2:7–8 (TB 1974)*'));
  cek('pesan memuat "> ayat_teks"', p.includes('> melainkan telah mengosongkan diri-Nya sendiri'));
  cek('pesan memuat "*Renungkan:* ..."', p.includes('*Renungkan:* Bagian mana dari hidup Anda yang masih terasa seperti mendaki sendiri?'));
  cek('pesanTrivia(pesan) === true', pesanTrivia(p) === true);
  cek('ringkasTrivia(pesan) = judul + Renungkan', ringkasTrivia(p) === 'Allah yang turun\nRenungkan: Bagian mana dari hidup Anda yang masih terasa seperti mendaki sendiri?');
  cek('isiTrivia jawaban terpotong tag', isiTrivia('#trivia\nJawaban saya berserah.') === 'Jawaban saya berserah.');
}

// 1. kirim tepat waktu.
{
  const rest = buatRestTiruan([baris('j1', 'terjadwal', menit(1), JID_A)]);
  const kirim = [];
  const hasil = await jalankan({ rest, kirimPesan: async (to, teks) => kirim.push({ to, teks }), izinGrup: [JID_A], sekarang: () => SEKARANG });
  cek('tepat waktu: 1 terkirim', hasil.terkirim === 1 && kirim.length === 1);
  cek('tepat waktu: status jadi terkirim', rest.state('j1').status === 'terkirim');
  cek('tepat waktu: dikirim ke grup yang benar', kirim[0]?.to === JID_A);
}

// 2a. tidak dua kali: klaim atomik (dua proses).
{
  const rest = buatRestTiruan([baris('j2', 'terjadwal', menit(1), JID_A)]);
  cek('klaim pertama menang', (await rest.klaim('j2')) === true);
  cek('klaim kedua ditolak (sudah mengirim)', (await rest.klaim('j2')) === false);
}

// 2b. tidak dua kali: kirim sukses -> putaran berikut nol; sesudah galat -> retry, bukan ganda.
{
  const rest = buatRestTiruan([baris('j3', 'terjadwal', menit(1), JID_A)]);
  let panggilan = 0;
  let gagalkan = true;
  const kirimPesan = async () => { panggilan++; if (gagalkan) throw new GalatKirim('belum tersambung ke WhatsApp', true); };
  const h1 = await jalankan({ rest, kirimPesan, izinGrup: [JID_A], sekarang: () => SEKARANG });
  cek('galat pertama: dicatat gagal + dicoba 1', h1.gagal === 1 && rest.state('j3').status === 'gagal' && rest.state('j3').dicoba === 1);
  cek('galat pertama: tidak terkirim ganda (1 panggilan)', panggilan === 1);
  gagalkan = false;
  const h2 = await jalankan({ rest, kirimPesan, izinGrup: [JID_A], sekarang: () => SEKARANG });
  cek('retry berikutnya: terkirim', h2.terkirim === 1 && rest.state('j3').status === 'terkirim');
  const h3 = await jalankan({ rest, kirimPesan, izinGrup: [JID_A], sekarang: () => SEKARANG });
  cek('setelah terkirim: putaran lagi nol kiriman', h3.terkirim === 0 && panggilan === 2);
}

// 3. kejar ketinggalan 10 jam (masih dikirim, dicatat terlambat).
{
  const rest = buatRestTiruan([baris('j4', 'terjadwal', jam(10), JID_A)]);
  const catatan = [];
  const hasil = await jalankan({ rest, kirimPesan: async () => {}, izinGrup: [JID_A], sekarang: () => SEKARANG, catat: (s, id, k) => catatan.push(k) });
  cek('terlambat 10 jam: dikirim', hasil.terkirim === 1);
  cek('terlambat 10 jam: ada catatan terlambat', catatan.some((k) => /terlambat/.test(k)));
}

// 4. >24 jam kedaluwarsa.
{
  const rest = buatRestTiruan([baris('j5', 'terjadwal', jam(25), JID_A)]);
  let kirim = 0;
  const hasil = await jalankan({ rest, kirimPesan: async () => { kirim++; }, izinGrup: [JID_A], sekarang: () => SEKARANG });
  cek('>24 jam: kedaluwarsa + tidak dikirim', hasil.kedaluwarsa === 1 && kirim === 0);
  cek('>24 jam: status gagal galat kedaluwarsa', rest.state('j5').status === 'gagal' && rest.state('j5').galat === 'kedaluwarsa');
}

// 5. 'ditahan' tidak dikirim.
{
  const rest = buatRestTiruan([baris('j6', 'ditahan', menit(1), JID_A)]);
  let kirim = 0;
  const hasil = await jalankan({ rest, kirimPesan: async () => { kirim++; }, izinGrup: [JID_A], sekarang: () => SEKARANG });
  cek("'ditahan': tidak diproses & tidak dikirim", hasil.diproses === 0 && kirim === 0);
}

// 6. grup di luar izin-grup tidak dikirim.
{
  const rest = buatRestTiruan([baris('j7', 'terjadwal', menit(1), JID_B)]);
  let kirim = 0;
  const hasil = await jalankan({ rest, kirimPesan: async () => { kirim++; }, izinGrup: [JID_A], sekarang: () => SEKARANG });
  cek('grup di luar izin: tidak dikirim', kirim === 0 && hasil.tidakDiizinkan === 1);
  cek('grup di luar izin: status tetap terjadwal', rest.state('j7').status === 'terjadwal');
}

// 7. izin kosong = nol kiriman.
{
  const rest = buatRestTiruan([baris('j8', 'terjadwal', menit(1), JID_A)]);
  let kirim = 0;
  const hasil = await jalankan({ rest, kirimPesan: async () => { kirim++; }, izinGrup: [], sekarang: () => SEKARANG });
  cek('izin kosong: nol kiriman', kirim === 0 && hasil.terkirim === 0);
}

// Tambahan: bacaIzinGrup & pembantu murni.
{
  cek('bacaIzinGrup: kosong/rusak -> []', bacaIzinGrup('{}').length === 0 && bacaIzinGrup('bukan json').length === 0);
  cek('bacaIzinGrup: hanya jid @g.us', bacaIzinGrup(JSON.stringify({ grup: [JID_A, '62812@s.whatsapp.net'] })).length === 1);
  cek('sudahKedaluwarsa: 25 jam true, 10 jam false', sudahKedaluwarsa(jam(25), SEKARANG) === true && sudahKedaluwarsa(jam(10), SEKARANG) === false);
  cek('terlambatMenit: 30 menit', terlambatMenit(menit(30), SEKARANG) === 30);
  cek('ringkasanHasil memuat angka', /terkirim/.test(ringkasanHasil({ terkirim: 0, gagal: 0, tidakDiizinkan: 0, kedaluwarsa: 0, dilewati: 0, diproses: 0 })));
}

// Perbaikan Claude: galat yang tidak pasti (waktu habis) = gagal FINAL, tidak dikirim ulang.
{
  const rest = buatRestTiruan([baris('j9', 'terjadwal', menit(1), JID_A)]);
  let panggilan = 0;
  const kirimPesan = async () => { panggilan++; throw new GalatKirim('Konsol tidak terjangkau: TimeoutError', false); };
  await jalankan({ rest, kirimPesan, izinGrup: [JID_A], sekarang: () => SEKARANG });
  await jalankan({ rest, kirimPesan, izinGrup: [JID_A], sekarang: () => SEKARANG });
  cek('galat tidak pasti: gagal final, tidak dikirim ulang', panggilan === 1 && rest.state('j9').status === 'gagal' && rest.state('j9').dicoba >= 3);
}
// Perbaikan Claude: terkirim tetapi pencatatan status gagal -> tidak jadi 'gagal', tidak dikirim ulang.
{
  const rest = buatRestTiruan([baris('j10', 'terjadwal', menit(1), JID_A)]);
  rest.tandaiTerkirim = async () => { throw new Error('Supabase HTTP 503'); };
  let panggilan = 0;
  const h1 = await jalankan({ rest, kirimPesan: async () => { panggilan++; }, izinGrup: [JID_A], sekarang: () => SEKARANG });
  const h2 = await jalankan({ rest, kirimPesan: async () => { panggilan++; }, izinGrup: [JID_A], sekarang: () => SEKARANG });
  cek('terkirim tapi status gagal dicatat: tidak dikirim ulang', panggilan === 1 && h1.gagal === 0 && rest.state('j10').status === 'mengirim' && h2.terkirim === 0);
}
// Perbaikan Claude: kedaluwarsa ditandai final, tidak diproses ulang tiap 5 menit.
{
  const rest = buatRestTiruan([baris('j11', 'terjadwal', jam(30), JID_A)]);
  const h1 = await jalankan({ rest, kirimPesan: async () => {}, izinGrup: [JID_A], sekarang: () => SEKARANG });
  const h2 = await jalankan({ rest, kirimPesan: async () => {}, izinGrup: [JID_A], sekarang: () => SEKARANG });
  cek('kedaluwarsa final: putaran berikut tidak memprosesnya lagi', h1.kedaluwarsa === 1 && h2.diproses === 0);
}

// Perbaikan Claude: kirimKeKonsol memilah galat (Konsol tiruan lewat HTTP lokal).
{
  let jawab = { status: 500, body: { error: 'belum tersambung ke WhatsApp' } };
  const srv = http.createServer((q, r) => { r.writeHead(jawab.status, { 'content-type': 'application/json' }); r.end(JSON.stringify(jawab.body)); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = 'http://127.0.0.1:' + srv.address().port;
  const coba = async () => { try { await kirimKeKonsol(url, JID_A, 'x'); return 'ok'; } catch (e) { return e.bolehUlang; } };
  cek('Konsol belum tersambung -> boleh dicoba lagi', (await coba()) === true);
  jawab = { status: 500, body: { error: 'galat lain' } };
  cek('Konsol 500 lain -> final', (await coba()) === false);
  jawab = { status: 200, body: { ok: true } };
  cek('Konsol ok -> terkirim', (await coba()) === 'ok');
  await new Promise((ok) => srv.close(ok));
  // Port yang belum pernah tersambung (koneksi lama ke srv bisa dipakai ulang dan memberi galat lain).
  const kosong = http.createServer(); await new Promise((ok) => kosong.listen(0, '127.0.0.1', ok));
  const portKosong = kosong.address().port; await new Promise((ok) => kosong.close(ok));
  let ulangMati; try { await kirimKeKonsol('http://127.0.0.1:' + portKosong, JID_A, 'x'); } catch (e) { ulangMati = e.bolehUlang; }
  cek('Konsol mati (ECONNREFUSED) -> boleh dicoba lagi', ulangMati === true);
  let tolak = false; try { await kirimKeKonsol('http://contoh.invalid', JID_A, 'x'); } catch { tolak = true; }
  cek('Konsol di luar komputer lokal ditolak', tolak);
}

console.log(`\n${gagal === 0 ? 'PASS' : 'FAIL'} — ${lulus} pemeriksaan pengirim-ritme lolos, ${gagal} gagal.`);
if (gagal > 0) process.exit(1);
