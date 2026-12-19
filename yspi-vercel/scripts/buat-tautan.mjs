// buat-tautan.mjs — buat token tautan pribadi trivia (Tahap 3, bagian D).
//
// Membuat token acak 32 byte (base64url) untuk SATU orang (--orang) atau seluruh anggota aktif
// SATU komunitas (--komunitas), menyimpan HANYA hash sha256-nya ke tautan_pribadi, dan menulis
// daftar tautan ke berkas di folder data lokal yang diabaikan git (BUKAN ke layar).
//
// Mode (pola isi-awal-orang.mjs):
//   (bawaan)                       data tiruan -> tulis daftar tautan ke berkas lokal, cetak ANGKA.
//   --nyata                        sumber nyata (Supabase) -> cetak ANGKA saja, TIDAK menulis.
//   --nyata --tulis                sumber nyata -> TULIS hash ke tautan_pribadi + tulis berkas.
//   --cabut <token>                isi dicabut_pada (wajib --nyata --tulis).
//
// Kunci Supabase lokal dibaca dari konfigurasi penghubung (state/connection.json + secure-config.mjs),
// pola yang sama dengan laporan-guru/pintu/inti.mjs. Kunci TIDAK PERNAH dicetak/disimpan di sini.
// Bearer hanya untuk kunci JWT lama (eyJ...); kunci sb_secret_ cukup lewat header apikey.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(DIR, 'data');
const PENGHUBUNG = process.env.LAPORAN_GURU_PENGHUBUNG || 'C:\\Users\\suluh\\Documents\\Codex\\2026-09-14\\co\\outputs\\yspi-supabase';
const BASE_URL = process.env.YSPI_WEB_URL || 'https://yspi-cerita-pencapaian.vercel.app';

// ---------- murni (dapat diuji tanpa I/O) ----------

export function parseArgs(args) {
  const nyata = args.includes('--nyata');
  const tulis = args.includes('--tulis');
  const ambil = (nama) => { const i = args.indexOf('--' + nama); return i >= 0 && i + 1 < args.length ? args[i + 1] : null; };
  const orang = ambil('orang');
  const komunitas = ambil('komunitas');
  const cabut = ambil('cabut');
  if (tulis && !nyata) throw new Error('--tulis hanya boleh bersama --nyata.');
  const target = [orang, komunitas, cabut].filter(Boolean);
  if (target.length !== 1) throw new Error('Pilih tepat satu target: --orang <id>, --komunitas <kode>, atau --cabut <token>.');
  return { nyata, tulis, orang, komunitas, cabut };
}

export const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
export const buatToken = (acak = () => crypto.randomBytes(32).toString('base64url')) => acak();

// Susun daftar tautan dari daftar orang_id. TIDAK menulis ke mana pun; murni.
export function susunTautan(orangIds, { baseUrl = BASE_URL, acak } = {}) {
  return (orangIds || []).map((orang_id) => {
    const token = buatToken(acak);
    return { orang_id, token, token_hash: hashToken(token), tautan: `${baseUrl}/t/${token}` };
  });
}

// Ringkasan ANGKA saja; tidak pernah memuat token/tautan/identitas.
export function formatRingkasan(daftar, mode) {
  const baris = [];
  baris.push(`Tautan pribadi trivia (mode: ${mode})`);
  baris.push(`  jumlah tautan dibuat : ${daftar.length}`);
  const kode = daftar.map((d) => d.orang_id).slice(0, 4).map((o) => String(o).slice(0, 8)).join(', ');
  baris.push(`  orang (cuplikan id)  : ${kode}${daftar.length > 4 ? ', …' : ''}`);
  return baris.join('\n');
}

// Klien REST Supabase (service role). Hanya dipakai mode --nyata (--tulis). Kunci tidak pernah dicetak.
export function buatKlienRest(dasar, kunci) {
  const H = { apikey: kunci, ...(String(kunci).startsWith('eyJ') ? { Authorization: 'Bearer ' + kunci } : {}), 'Content-Type': 'application/json' };
  const periksa = async (r) => {
    if (!r.ok) throw new Error('Supabase HTTP ' + r.status + ': ' + String(await r.text()).slice(0, 200));
    return r;
  };
  return {
    async komunitasIdByKode(kode) {
      const r = await periksa(await fetch(`${dasar}/rest/v1/komunitas?kode=eq.${encodeURIComponent(kode)}&select=id`, { headers: H }));
      const data = await r.json();
      return Array.isArray(data) && data.length ? data[0].id : null;
    },
    async anggotaKomunitas(komunitasId) {
      const r = await periksa(await fetch(`${dasar}/rest/v1/keanggotaan?komunitas_id=eq.${komunitasId}&aktif=eq.true&select=orang_id`, { headers: H }));
      const data = await r.json();
      return (Array.isArray(data) ? data : []).map((k) => k.orang_id);
    },
    async buatTautan(rows) {
      if (!rows.length) return 0;
      await periksa(await fetch(`${dasar}/rest/v1/tautan_pribadi`, {
        method: 'POST', headers: { ...H, Prefer: 'return=minimal' },
        body: JSON.stringify(rows.map((r) => ({ orang_id: r.orang_id, token_hash: r.token_hash }))),
      }));
      return rows.length;
    },
    async cabut(hash) {
      const r = await periksa(await fetch(`${dasar}/rest/v1/tautan_pribadi?token_hash=eq.${encodeURIComponent(hash)}&select=id`, {
        method: 'PATCH', headers: { ...H, Prefer: 'return=representation' },
        body: JSON.stringify({ dicabut_pada: new Date().toISOString() }),
      }));
      const data = await r.json();
      return Array.isArray(data) ? data.length : 0;
    },
  };
}

// Baca kunci Supabase lokal (pola inti.mjs). Kunci tidak pernah dikembalikan ke layar di luar
// pemakaian header fetch; fungsi ini hanya dipanggil mode --nyata.
export async function bacaKonfigurasiLokal() {
  const fileCfg = path.join(PENGHUBUNG, 'state', 'connection.json');
  const modul = path.join(PENGHUBUNG, 'secure-config.mjs');
  if (!fs.existsSync(fileCfg) || !fs.existsSync(modul)) {
    throw new Error(`Konfigurasi penghubung tidak ditemukan di ${PENGHUBUNG}. Atur LAPORAN_GURU_PENGHUBUNG.`);
  }
  const cfg = JSON.parse(fs.readFileSync(fileCfg, 'utf8'));
  if (!/^[a-z0-9]{20}$/.test(cfg.project || '')) throw new Error('Konfigurasi penghubung tidak memuat ref proyek Supabase yang sah.');
  const { unprotectSecret } = await import(pathToFileURL(modul).href);
  return { url: `https://${cfg.project}.supabase.co`, kunci: unprotectSecret(cfg.protectedKey) };
}

function tulisBerkas(daftar, mode) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const nama = `tautan-${mode}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  const jalur = path.join(DATA_DIR, nama);
  fs.writeFileSync(jalur, JSON.stringify({ dibuat: new Date().toISOString(), mode, tautan: daftar }, null, 2));
  return jalur;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));

  // --- cabut ---
  if (a.cabut) {
    if (!a.nyata || !a.tulis) throw new Error('--cabut butuh --nyata --tulis (dijalankan Daniel/Claude).');
    const { url, kunci } = await bacaKonfigurasiLokal();
    const rest = buatKlienRest(url, kunci);
    const n = await rest.cabut(hashToken(a.cabut));
    console.log(n ? `TERTULIS — ${n} tautan dicabut.` : 'Tautan tidak ditemukan atau sudah dicabut.');
    return;
  }

  // --- target orang/komunitas ---
  if (!a.nyata) {
    // Tiruan: 1 orang untuk --orang, 3 anggota untuk --komunitas.
    const orangIds = a.orang ? [a.orang] : ['tiruan-orang-1', 'tiruan-orang-2', 'tiruan-orang-3'];
    const daftar = susunTautan(orangIds);
    const jalur = tulisBerkas(daftar, 'tiruan');
    console.log(formatRingkasan(daftar, 'tiruan'));
    console.log('BERKAS TIRUAN: ' + jalur);
    return;
  }

  const { url, kunci } = await bacaKonfigurasiLokal();
  const rest = buatKlienRest(url, kunci);

  let orangIds;
  if (a.orang) {
    orangIds = [a.orang];
  } else {
    const komunitasId = await rest.komunitasIdByKode(a.komunitas);
    if (!komunitasId) throw new Error('Komunitas tidak ditemukan: ' + a.komunitas);
    orangIds = await rest.anggotaKomunitas(komunitasId);
  }

  const daftar = susunTautan(orangIds);

  if (!a.tulis) {
    console.log(formatRingkasan(daftar, 'nyata (angka saja)'));
    return;
  }

  await rest.buatTautan(daftar);
  const jalur = tulisBerkas(daftar, 'nyata');
  console.log(formatRingkasan(daftar, 'nyata (tertulis)'));
  console.log('BERKAS TAUTAN: ' + jalur);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error('GAGAL:', e.message); process.exit(1); });
}
