// pengirim-ritme/kirim.mjs — SATU-SATUNYA pengirim terjadwal trivia dan materi ke grup komunitas.
//
// Dijalankan Penjadwal Tugas Windows tiap 5 menit lewat peluncur.vbs (tanpa jendela).
// Membaca jadwal_kirim berstatus 'terjadwal' (atau 'gagal' dengan dicoba<3) yang waktunya
// sudah tiba dan kartunya 'terbit', lalu mengirimnya ke grup lewat Konsol WhatsApp
// (http://127.0.0.1:3458/api/send, Host 127.0.0.1, POST JSON — perlindungan CSRF Konsol).
//
// Anti ganda: kunci berkas (satu proses) + klaim atomik di database (fungsi
// trivia_klaim_kirim: 'terjadwal'/'gagal' -> 'mengirim' + dicoba+1 dalam satu UPDATE).
// Kejar ketinggalan: terlambat <= 24 jam tetap dikirim (dicatat terlambat); > 24 jam ->
// 'gagal' galat 'kedaluwarsa' (tidak dikirim, supaya grup tidak dibanjiri setelah PC mati lama).
// Daftar grup yang BOLEH dikirimi ada di izin-grup.json; KOSONG = tidak mengirim apa pun.
//
// Mode:
//   (bawaan)  tiruan — rest & kirim tiruan, mencatat saja. TIDAK mengirim ke WhatsApp/Supabase.
//   --nyata   sungguhan — Supabase + Konsol nyata (HANYA Daniel/penjadwal yang menjalankan).
//
// Khusus trivia, bentuk pesan HARUS dikenali penghubung 8773 (kata "Trivia" + "Renungkan"); ayat diambil
// apa adanya dari kartu (TB 1974), tidak dibuat model.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.PENGIRIM_DATA || path.join(DIR, 'data');
const IZIN = process.env.PENGIRIM_IZIN || path.join(DIR, 'izin-grup.json');
const PENGHUBUNG = process.env.LAPORAN_GURU_PENGHUBUNG || 'C:\\Users\\suluh\\Documents\\Codex\\2026-09-14\\co\\outputs\\yspi-supabase';
const KONSOL = process.env.WA_CONSOLE_URL || 'http://127.0.0.1:3458';
export const BATAS_JAM = 24;
const BATAS_MS = BATAS_JAM * 3600 * 1000;

// ---------- murni (dapat diuji tanpa I/O) ----------

// Susun pesan trivia dari kartu. Kepala "*Trivia Renungan YSPI*", judul, ayat "(TB 1974)",
// isi, lalu "*Renungkan:* ...". Dikenali penghubung 8773 (memuat "Trivia" & "Renungkan").
export function susunPesanTrivia(k) {
  const baris = ['*Trivia Renungan YSPI*', '', '*' + String(k.judul || '') + '*'];
  if (k.ayat_rujukan || k.ayat_teks) {
    baris.push('');
    if (k.ayat_rujukan) baris.push('*' + k.ayat_rujukan + ' (TB 1974)*');
    if (k.ayat_teks) baris.push('> ' + k.ayat_teks);
  }
  if (k.isi) { baris.push(''); baris.push(k.isi); }
  if (k.renungkan) { baris.push(''); baris.push('*Renungkan:* ' + k.renungkan); }
  return baris.join('\n');
}

// Tolak konten berisiko, jangan menulis ulang materi atau kutipan pengurus.
export const teksGrupAman = teks => !/trivia|renungkan|\b(?:tugas|pr)\b|https?:|www\.|\/t\/|@lid/iu.test(teks);

export function susunPesanMateri(m) {
  const baris = ['*Materi Pembinaan YSPI*', '', 'Bab ' + m.bab + ': ' + m.judul];
  if (m.ringkas) baris.push('', m.ringkas);
  const ada = m.tugas?.some(t => t.aktif);
  if (ada && !m.label) throw new Error('Label belum tersedia');
  baris.push('', 'Buka Kelas saya melalui tautan pribadi Anda untuk membaca materi' +
    (ada ? ' dan menjawab ' + m.label : '') + '.');
  const teks = baris.join('\n');
  if (!teksGrupAman(teks)) throw new Error('Teks materi tidak aman untuk grup');
  return teks;
}

function layak(j) {
  const m = j.materi;
  return m?.status === 'terbit' && j.komunitas?.aktif === true && m.kelompok === j.komunitas.kelompok;
}

// Baca izin-grup.json -> daftar jid grup yang BOLEH dikirimi. Kosong/rusak = [].
export function bacaIzinGrup(teks) {
  try {
    const o = JSON.parse(String(teks || ''));
    const g = o?.grup;
    return Array.isArray(g) ? g.filter((j) => typeof j === 'string' && j.endsWith('@g.us')) : [];
  } catch { return []; }
}

// Galat kirim. bolehUlang = PASTI belum terkirim (Konsol mati / belum tersambung ke WhatsApp), jadi
// aman dicoba lagi. Galat lain (waktu habis, 5xx tanpa penjelasan) bisa saja sudah terkirim:
// ditandai gagal FINAL supaya grup tidak menerima kartu yang sama dua kali (perbaikan Claude).
export class GalatKirim extends Error {
  constructor(pesan, bolehUlang = false) { super(pesan); this.bolehUlang = bolehUlang; }
}

export const sudahKedaluwarsa = (waktuIso, sekarangMs) => sekarangMs - Date.parse(waktuIso) > BATAS_MS;
export const terlambatMenit = (waktuIso, sekarangMs) => Math.max(0, Math.round((sekarangMs - Date.parse(waktuIso)) / 60000));

// ---------- orkestrasi (inti, dengan dependensi disuntikkan untuk uji) ----------

export async function jalankan({ rest, kirimPesan, izinGrup = [], sekarang = () => Date.now(), catat = () => {} }) {
  const hasil = { diproses: 0, terkirim: 0, gagal: 0, tidakDiizinkan: 0, kedaluwarsa: 0, dilewati: 0 };
  const jadwal = await rest.bacaJadwalDue(sekarang());
  for (const j of jadwal) {
    hasil.diproses++;
    if ((j.materi_id || j.materi) && !layak(j)) { hasil.dilewati++; continue; }
    const jid = j.komunitas?.jid_grup || '';
    const kode = j.komunitas?.kode || '';
    if (!izinGrup.includes(jid)) { hasil.tidakDiizinkan++; catat('tidak diizinkan', j.id, kode); continue; }
    if (sudahKedaluwarsa(j.waktu, sekarang())) {
      await rest.tandaiGagal(j.id, 'kedaluwarsa', { final: true });
      hasil.kedaluwarsa++; catat('kedaluwarsa', j.id, kode); continue;
    }
    const diklaim = await rest.klaim(j.id);
    if (!diklaim) { hasil.dilewati++; catat('sudah diklaim', j.id, kode); continue; }
    const telat = terlambatMenit(j.waktu, sekarang());
    try {
      await kirimPesan(jid, j.materi ? susunPesanMateri(j.materi) : susunPesanTrivia(j.kartu || {}));
    } catch (e) {
      const ulang = e?.bolehUlang === true;
      await rest.tandaiGagal(j.id, String(e?.message || e).slice(0, 300), { final: !ulang });
      hasil.gagal++; catat(ulang ? 'gagal (dicoba lagi nanti)' : 'gagal final', j.id, kode);
      continue;
    }
    // Pesan SUDAH terkirim. Bila pencatatan status gagal, baris dibiarkan 'mengirim' (tidak
    // pernah dikirim ulang) dan dicatat di log supaya pengurus memeriksanya.
    try {
      await rest.tandaiTerkirim(j.id, sekarang());
      hasil.terkirim++; catat('terkirim', j.id, kode + (telat > 0 ? ` (terlambat ${telat} menit)` : ''));
    } catch {
      hasil.terkirim++; catat('terkirim, status gagal dicatat (tetap mengirim, tidak diulang)', j.id, kode);
    }
  }
  return hasil;
}

export function ringkasanHasil(h) {
  return `Pengirim ritme: ${h.terkirim} terkirim, ${h.gagal} gagal, ${h.tidakDiizinkan} tidak diizinkan, ${h.kedaluwarsa} kedaluwarsa, ${h.dilewati} sudah diklaim (dari ${h.diproses} diproses).`;
}

// ---------- REST Supabase nyata (service role, mode --nyata) ----------

export function buatRest(dasar, kunci) {
  const H = { apikey: kunci, ...(String(kunci).startsWith('eyJ') ? { Authorization: 'Bearer ' + kunci } : {}), 'Content-Type': 'application/json' };
  const periksa = async (r) => { if (!r.ok) throw new Error('Supabase HTTP ' + r.status); return r; };
  return {
    async bacaJadwalDue(nowMs) {
      const iso = new Date(nowMs).toISOString();
      const kolom = 'id,kartu_id,materi_id,waktu,status,dicoba,kartu:trivia_kartu(judul,ayat_rujukan,ayat_teks,isi,renungkan,status),' +
        'materi:materi(bab,judul,ringkas,status,kelompok,tugas(aktif)),komunitas:komunitas(jid_grup,kode,aktif,kelompok)';
      const url = dasar + '/rest/v1/jadwal_kirim?select=' + kolom +
        '&or=(status.eq.terjadwal,and(status.eq.gagal,dicoba.lt.3))&waktu=lte.' + iso + '&order=waktu.asc,id.asc';
      const due = [];
      for (let offset=0; ; offset+=500) {
        const r = await periksa(await fetch(url + '&limit=500&offset=' + offset, { headers: H }));
        const rows = await r.json();
        due.push(...rows.filter(j => (j.status === 'terjadwal' || (j.status === 'gagal' && j.dicoba < 3)) &&
          (j.materi_id ? layak(j) : j.kartu?.status === 'terbit')));
        if (rows.length < 500) break;
      }
      const latihan = due.filter(j => j.materi?.tugas?.some(t => t.aktif));
      if (latihan.length) {
        const r = await periksa(await fetch(dasar + '/rest/v1/rpc/materi_setelan', { headers: H }));
        const { label } = await r.json();
        for (const j of latihan) j.materi.label = label;
      }
      return due;
    },
    async klaim(id) {
      const r = await periksa(await fetch(`${dasar}/rest/v1/rpc/trivia_klaim_kirim`, { method: 'POST', headers: H, body: JSON.stringify({ p_id: id }) }));
      return (await r.json()) === true;
    },
    async tandaiTerkirim(id, nowMs) {
      await periksa(await fetch(`${dasar}/rest/v1/jadwal_kirim?id=eq.${id}`, { method: 'PATCH', headers: { ...H, Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'terkirim', terkirim_pada: new Date(nowMs).toISOString() }) }));
    },
    async tandaiGagal(id, galat, { final = false } = {}) {
      // final: dicoba=3 supaya tidak diambil lagi (bacaJadwalDue & trivia_klaim_kirim memakai dicoba<3).
      const badan = { status: 'gagal', galat: String(galat).slice(0, 300), ...(final ? { dicoba: 3 } : {}) };
      await periksa(await fetch(`${dasar}/rest/v1/jadwal_kirim?id=eq.${id}`, { method: 'PATCH', headers: { ...H, Prefer: 'return=minimal' }, body: JSON.stringify(badan) }));
    },
  };
}

// ---------- kirim lewat Konsol WhatsApp ----------

export async function kirimKeKonsol(konsol, to, teks) {
  const url = new URL(konsol);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('Konsol harus tetap di komputer lokal.');
  let r;
  try {
    r = await fetch(url.origin + '/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to, text: teks }), signal: AbortSignal.timeout(120000), redirect: 'error' });
  } catch (e) {
    const kode = e?.cause?.code || e?.code || e?.name || 'galat';
    // ECONNREFUSED = Konsol mati, pesan pasti belum terkirim. Waktu habis = mungkin sudah terkirim.
    throw new GalatKirim('Konsol tidak terjangkau: ' + kode, kode === 'ECONNREFUSED');
  }
  let hasil = {};
  try { hasil = await r.json(); } catch {}
  if (!r.ok || hasil.ok !== true) {
    const pesan = String(hasil.error || ('Konsol HTTP ' + r.status));
    // "belum tersambung ke WhatsApp" dilempar Konsol SEBELUM mengirim (wa-konsol.mjs kirim()).
    throw new GalatKirim(pesan.slice(0, 200), /belum tersambung ke WhatsApp/i.test(pesan));
  }
  return hasil;
}

// ---------- konfigurasi lokal & kunci berkas ----------

export async function bacaKonfigurasiLokal() {
  const fileCfg = path.join(PENGHUBUNG, 'state', 'connection.json');
  const modul = path.join(PENGHUBUNG, 'secure-config.mjs');
  if (!fs.existsSync(fileCfg) || !fs.existsSync(modul)) throw new Error(`Konfigurasi penghubung tidak ditemukan di ${PENGHUBUNG}.`);
  const cfg = JSON.parse(fs.readFileSync(fileCfg, 'utf8'));
  if (!/^[a-z0-9]{20}$/.test(cfg.project || '')) throw new Error('Konfigurasi penghubung tidak memuat ref proyek Supabase yang sah.');
  const { unprotectSecret } = await import(pathToFileURL(modul).href);
  return { url: `https://${cfg.project}.supabase.co`, kunci: unprotectSecret(cfg.protectedKey) };
}

// Kunci berkas satu proses: 'wx' (eksklusif). Kalau sudah ada & belum basi (>10 menit), curi.
export function ambilKunciBerkas(dir, { basiMs = 10 * 60 * 1000 } = {}) {
  const p = path.join(dir, 'kunci.lock');
  try {
    fs.mkdirSync(dir, { recursive: true });
    const fd = fs.openSync(p, 'wx');
    fs.writeSync(fd, String(process.pid));
    return () => { try { fs.closeSync(fd); fs.unlinkSync(p); } catch {} };
  } catch (e) {
    if (e.code === 'EEXIST') {
      try { if (Date.now() - fs.statSync(p).mtimeMs > basiMs) { fs.unlinkSync(p); return ambilKunciBerkas(dir, { basiMs }); } } catch {}
      return null;
    }
    throw e;
  }
}

export function catatLog(dir, status, id, ket) {
  fs.mkdirSync(dir, { recursive: true });
  const baris = `${new Date().toISOString()} ${status} jadwal=${id}${ket ? ' ' + ket : ''}`;
  fs.appendFileSync(path.join(dir, 'kirim.log'), baris + '\n');
  return baris;
}

// ---------- tiruan (bawaan) ----------

function restTiruan() {
  return {
    async bacaJadwalDue() { return []; }, // tanpa data tiruan: tidak ada yang dikirim
    async klaim() { return false; },
    async tandaiTerkirim() {},
    async tandaiGagal() {},
  };
}

async function main() {
  const nyata = process.argv.includes('--nyata');
  const kering = process.argv.includes('--kering');
  const kunci = kering ? () => {} : ambilKunciBerkas(DATA_DIR);
  if (!kunci) { console.log('Proses pengirim lain sedang berjalan; putaran ini dilewati.'); return; }
  try {
    if (!nyata) {
      const hasil = await jalankan({ rest: restTiruan(), kirimPesan: async () => {}, izinGrup: [], catat: kering ? () => {} : (s, id, k) => catatLog(DATA_DIR, 'TIRUAN ' + s, id, k) });
      console.log('MODE TIRUAN (tidak mengirim apa pun). ' + ringkasanHasil(hasil));
      return;
    }
    const cfg = await bacaKonfigurasiLokal();
    // izin-grup.json tidak ikut git (berisi ID grup). Belum ada = daftar kosong = tidak mengirim.
    const izinGrup = bacaIzinGrup(fs.existsSync(IZIN) ? fs.readFileSync(IZIN, 'utf8') : '');
    if (kering) {
      // Kering: baca Supabase nyata, cetak ANGKA saja, TIDAK klaim/kirim/tandai.
      const due = await buatRest(cfg.url, cfg.kunci).bacaJadwalDue(Date.now());
      const diizinkan = due.filter((j) => izinGrup.includes(j.komunitas?.jid_grup || ''));
      console.log(`KERING --nyata: ${due.length} jadwal jatuh tempo, ${diizinkan.length} di antaranya grupnya diizinkan. Tidak mengirim apa pun.`);
      return;
    }
    const hasil = await jalankan({
      rest: buatRest(cfg.url, cfg.kunci),
      kirimPesan: (to, teks) => kirimKeKonsol(KONSOL, to, teks),
      izinGrup,
      catat: (s, id, k) => catatLog(DATA_DIR, s, id, k),
    });
    console.log(ringkasanHasil(hasil));
  } finally { kunci(); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error('GAGAL:', e.message); process.exit(1); });
}
