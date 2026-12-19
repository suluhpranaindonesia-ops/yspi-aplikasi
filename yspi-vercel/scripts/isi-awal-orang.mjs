// isi-awal-orang.mjs — isi awal tabel orang/komunitas dari data Pantau keaktifan (Tahap 2, bagian B).
//
// Sumber: keaktifan\data\anggota.json (grup -> kunci orang, sudah deduplikasi) +
//         keaktifan\setelan.json (kecualikanGrup = pengurus) +
//         wa.db read-only (alias/nomor untuk nama: kontak.nama -> pesan.pengirim).
// Logika kunci orang & nama DIIMPOR dari keaktifan\lib\ dan keaktifan\laporan-keaktifan.mjs,
// TIDAK disalin.
//
// Mode:
//   (bawaan)            data tiruan di scripts\uji-isi-awal\ -> cetak rencana, TIDAK menulis.
//   --nyata             sumber nyata -> cetak ANGKA saja (tanpa nama/nomor/@lid). TIDAK menulis.
//   --nyata --tulis     sumber nyata -> TULIS ke Supabase via REST (service role).
//                       Hanya Daniel. Kunci diambil dari env YSPI_SUPABASE_SECRET, tidak pernah
//                       dicetak/disimpan/ditulis ke log.
//
// Idempoten: upsert orang lewat alias_wa.jid. Satu orang di beberapa grup = satu orang,
// beberapa keanggotaan. Anggota grup kecualikanGrup = peran 'pengurus', bukan 'peserta'.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));

// Cari folder keaktifan (sibling beberapa tingkat di atas; tahan di worktree maupun setelah merge).
function cariKeaktifan() {
  let d = DIR;
  for (let i = 0; i < 6; i++) {
    const cand = path.join(d, 'keaktifan');
    if (fs.existsSync(cand)) return cand;
    d = path.dirname(d);
  }
  throw new Error('folder keaktifan tidak ditemukan dari ' + DIR);
}
const KEAKTIFAN = cariKeaktifan();
const keaktifanUrl = (p) => pathToFileURL(path.join(KEAKTIFAN, p)).href;
const { bacaSetelanKeaktifan } = await import(keaktifanUrl('lib/setelan-keaktifan.mjs'));
const { bacaAlias } = await import(keaktifanUrl('lib/kunci-orang.mjs'));
const { buatPenama } = await import(keaktifanUrl('laporan-keaktifan.mjs'));

const SUPABASE_URL = 'https://qpqpvktvezdqzdcpueve.supabase.co';
const DB_NYATA = 'C:/Users/suluh/wa-konsol/data/wa.db';

// 7 komunitas (mirror migrasi 010). jid_grup = grup WhatsApp tiap komunitas.
// Jaga SINKRON dengan sql\migrasi\010_orang_komunitas.sql.
const KOMUNITAS_NYATA = [
  { kode: 'cilacap', nama: 'Cilacap', jid_grup: '120363430131466385@g.us' },
  { kode: 'banyumas-purwokerto', nama: 'Banyumas & Purwokerto', jid_grup: '120363431668832568@g.us' },
  { kode: 'gabungan', nama: 'Grup Gabungan', jid_grup: '120363412006460573@g.us' },
  { kode: 'yogyakarta', nama: 'Yogyakarta', jid_grup: '120363433508439129@g.us' },
  { kode: 'riau', nama: 'Riau', jid_grup: '120363414830573876@g.us' },
  { kode: 'pouk-sambu', nama: 'POUK Sambu / Hamba Tuhan', jid_grup: '120363432755782686@g.us' },
  { kode: 'bimbel-paud', nama: 'Bimbel & PAUD', jid_grup: '120363414414541023@g.us' },
];

const arg = (args, nama) => {
  const pref = '--' + nama;
  for (const a of args) if (a === pref) return true;
  return false;
};

// Murni: parse argumen. --tulis hanya sah bersama --nyata.
export function parseArgs(args) {
  const nyata = arg(args, 'nyata');
  const tulis = arg(args, 'tulis');
  if (tulis && !nyata) throw new Error('--tulis hanya boleh bersama --nyata.');
  return { nyata, tulis };
}

// Murni: susun rencana tanpa I/O apa pun.
// komunitas      : [{kode, nama, jid_grup}] (7 baris)
// anggota        : { grup: { jid: [kunciOrang, ...] } }
// kecualikanGrup : [jid, ...]  (anggotanya = pengurus)
// nama           : (kunciOrang) => namaTampil
export function susunRencana({ komunitas, anggota, kecualikanGrup, nama }) {
  const pengurus = new Set();
  for (const gid of (kecualikanGrup || [])) {
    for (const k of (anggota?.grup?.[gid] || [])) pengurus.add(k);
  }

  const orang = new Map(); // kunci -> { kunci, nama, komunitas:Set<kode> }
  const keanggotaanMap = new Map(); // `kunci|kode|peran` -> row (dedup)
  const keanggotaan = [];

  for (const k of komunitas) {
    if (!k.jid_grup) continue;
    const keys = anggota?.grup?.[k.jid_grup] || [];
    for (const key of keys) {
      if (!orang.has(key)) orang.set(key, { kunci: key, nama: nama(key), komunitas: new Set() });
      orang.get(key).komunitas.add(k.kode);
      const peran = pengurus.has(key) ? 'pengurus' : 'peserta';
      const id = `${key}|${k.kode}|${peran}`;
      if (!keanggotaanMap.has(id)) {
        keanggotaanMap.set(id, { kunci: key, kode: k.kode, peran });
        keanggotaan.push({ kunci: key, kode: k.kode, peran });
      }
    }
  }
  // Pengurus yang hanya ada di kecualikanGrup (tanpa komunitas) tetap dicatat sebagai orang.
  for (const key of pengurus) {
    if (!orang.has(key)) orang.set(key, { kunci: key, nama: nama(key), komunitas: new Set() });
  }

  const daftar = [...orang.values()];
  const ganda = daftar.filter((o) => o.komunitas.size > 1).length;
  const perKomunitas = new Map();
  const perPeran = new Map();
  for (const g of keanggotaan) {
    perKomunitas.set(g.kode, (perKomunitas.get(g.kode) || 0) + 1);
    perPeran.set(g.peran, (perPeran.get(g.peran) || 0) + 1);
  }

  return {
    orang: daftar,
    keanggotaan,
    jumlahOrang: daftar.length,
    jumlahAlias: daftar.length, // satu alias_wa per orang (jid = kunci orang)
    ganda,
    perKomunitas: Object.fromEntries([...perKomunitas].sort()),
    perPeran: Object.fromEntries(perPeran),
  };
}

// Murni: format rencana jadi teks ANGKA (tidak pernah memuat kunci/nama/nomor).
export function formatRencana(rencana, mode) {
  const baris = [];
  baris.push(`Rencana isi awal orang & komunitas (mode: ${mode})`);
  baris.push(`  orang                     : ${rencana.jumlahOrang}`);
  baris.push(`  alias_wa                  : ${rencana.jumlahAlias}`);
  baris.push(`  keanggotaan               : ${rencana.keanggotaan.length}`);
  baris.push(`  orang ganda (>1 komunitas): ${rencana.ganda}`);
  baris.push('  per komunitas (kode):');
  for (const [kode, n] of Object.entries(rencana.perKomunitas)) baris.push(`    ${kode}: ${n}`);
  baris.push('  per peran:');
  for (const [peran, n] of Object.entries(rencana.perPeran)) baris.push(`    ${peran}: ${n}`);
  return baris.join('\n');
}

// Klien REST Supabase (service role). Hanya dipakai mode --nyata --tulis (Daniel).
export function buatKlienRest(dasar, kunci) {
  // Bearer hanya untuk kunci JWT lama (eyJ...). Kunci baru sb_secret_ cukup lewat apikey,
  // sama seperti laporan-guru\pintu\inti.mjs dan penghubung yspi-supabase.
  const H = { apikey: kunci, ...(String(kunci).startsWith('eyJ') ? { Authorization: 'Bearer ' + kunci } : {}), 'Content-Type': 'application/json' };
  const periksa = async (r) => {
    if (!r.ok) throw new Error('Supabase HTTP ' + r.status + ': ' + String(await r.text()).slice(0, 200));
    return r;
  };
  return {
    async komunitasIdByKode() {
      const r = await periksa(await fetch(`${dasar}/rest/v1/komunitas?select=id,kode`, { headers: H }));
      const data = await r.json();
      return new Map((Array.isArray(data) ? data : []).map((k) => [k.kode, k.id]));
    },
    async cariAlias(jid) {
      const r = await periksa(await fetch(`${dasar}/rest/v1/alias_wa?jid=eq.${encodeURIComponent(jid)}&select=orang_id`, { headers: H }));
      const data = await r.json();
      return Array.isArray(data) && data.length ? data[0] : null;
    },
    async buatOrang(nama) {
      const r = await periksa(await fetch(`${dasar}/rest/v1/orang`, {
        method: 'POST', headers: { ...H, Prefer: 'return=representation' }, body: JSON.stringify({ nama_tampil: nama }),
      }));
      // PostgREST dengan return=representation selalu mengembalikan ARRAY baris.
      const data = await r.json();
      const baris = Array.isArray(data) ? data[0] : data;
      if (!baris?.id) throw new Error('Supabase tidak mengembalikan id orang baru.');
      return baris.id;
    },
    async buatAlias(jid, orangId) {
      await periksa(await fetch(`${dasar}/rest/v1/alias_wa`, {
        method: 'POST', headers: { ...H, Prefer: 'return=minimal' }, body: JSON.stringify({ jid, orang_id: orangId }),
      }));
    },
    async upsertKeanggotaan(rows) {
      if (!rows.length) return 0;
      await periksa(await fetch(`${dasar}/rest/v1/keanggotaan`, {
        method: 'POST', headers: { ...H, Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify(rows),
      }));
      return rows.length;
    },
  };
}

// Tulis rencana ke Supabase lewat klien rest. Idempoten: upsert orang lewat alias_wa.jid.
export async function tulisKeSupabase(rencana, rest) {
  const idByKode = await rest.komunitasIdByKode();
  const idByKunci = new Map();
  let dibuatOrang = 0, dibuatAlias = 0, dipakaiOrang = 0;
  for (const o of rencana.orang) {
    const ada = await rest.cariAlias(o.kunci);
    if (ada && ada.orang_id) { idByKunci.set(o.kunci, ada.orang_id); dipakaiOrang++; }
    else {
      const id = await rest.buatOrang(o.nama);
      await rest.buatAlias(o.kunci, id);
      idByKunci.set(o.kunci, id);
      dibuatOrang++; dibuatAlias++;
    }
  }
  const rows = rencana.keanggotaan
    .map((g) => ({ orang_id: idByKunci.get(g.kunci), komunitas_id: idByKode.get(g.kode), peran: g.peran, sumber: 'keaktifan', aktif: true }))
    .filter((r) => r.orang_id && r.komunitas_id);
  await rest.upsertKeanggotaan(rows);
  return { dibuatOrang, dibuatAlias, dipakaiOrang, keanggotaan: rows.length };
}

async function muatSumberNyata() {
  const setelan = bacaSetelanKeaktifan(path.join(KEAKTIFAN, 'setelan.json'));
  const anggota = JSON.parse(fs.readFileSync(path.join(KEAKTIFAN, 'data', 'anggota.json'), 'utf8'));
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(DB_NYATA, { readOnly: true });
  const { keLid, keNomor } = bacaAlias(db);
  const nama = namaAsli(buatPenama({ db, keLid, keNomor }));
  return { komunitas: KOMUNITAS_NYATA, anggota, kecualikanGrup: setelan.kecualikanGrup, nama, db };
}

async function muatSumberTiruan() {
  const tiruan = await import('./uji-isi-awal/tiruan.mjs');
  const db = tiruan.buatDbTiruan();
  const { keLid, keNomor } = bacaAlias(db);
  const nama = namaAsli(buatPenama({ db, keLid, keNomor }));
  return {
    komunitas: tiruan.KOMUNITAS_TIRUAN,
    anggota: tiruan.ANGGOTA_TIRUAN,
    kecualikanGrup: tiruan.SETELAN_TIRUAN.keaktifan.kecualikanGrup,
    nama,
    db,
  };
}

// Penama laporan keaktifan jatuh ke nomor tersamar ("6281…90") atau "tanpa nama" bila kontak
// tidak punya nama. Itu cocok untuk laporan di layar, bukan untuk disimpan sebagai nama orang:
// simpan kosong, supaya pengurus mengisinya nanti dan sisa nomor tidak masuk Supabase.
export function namaAsli(penama) {
  return (key) => {
    const n = String(penama(key) || '').trim();
    return !n || n === 'tanpa nama' || /^\d{2,4}…\d{0,2}$/.test(n) ? '' : n;
  };
}

// Murni: validasi kombinasi --tulis. Kunci wajib ada bila menulis; kunci tidak pernah dicetak.
export function validasiTulis({ tulis, secret }) {
  if (tulis && !secret) {
    throw new Error('--tulis butuh variabel lingkungan YSPI_SUPABASE_SECRET (diisi Daniel). Kunci tidak pernah dicetak.');
  }
}

async function main() {
  const { nyata, tulis } = parseArgs(process.argv.slice(2));
  validasiTulis({ tulis, secret: process.env.YSPI_SUPABASE_SECRET });
  const src = nyata ? await muatSumberNyata() : await muatSumberTiruan();
  const rencana = susunRencana({ komunitas: src.komunitas, anggota: src.anggota, kecualikanGrup: src.kecualikanGrup, nama: src.nama });

  if (tulis) {
    const kunci = process.env.YSPI_SUPABASE_SECRET;
    const rest = buatKlienRest(SUPABASE_URL, kunci);
    const hasil = await tulisKeSupabase(rencana, rest);
    console.log('TERTULIS — orang baru: ' + hasil.dibuatOrang + ' | alias baru: ' + hasil.dibuatAlias + ' | orang dipakai ulang: ' + hasil.dipakaiOrang + ' | keanggotaan: ' + hasil.keanggotaan);
    return;
  }

  console.log(formatRencana(rencana, nyata ? 'nyata (angka saja)' : 'tiruan'));
  src.db?.close?.();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => { console.error('GAGAL:', e.message); process.exit(1); });
}
