// isi-awal-orang.test.mjs — uji skrip isi-awal-orang.mjs (Tahap 2, bagian B) memakai
// Supabase/REST TIRUAN (objek dalam memori, bukan server) dan data tiruan.
//
// Pakai:  node scripts/isi-awal-orang.test.mjs   (dari folder yspi-vercel worktree)
//
// Yang diuji (wajib Tahap 2):
//   1. idempoten: dua kali tulis tidak membuat orang ganda (upsert lewat alias_wa.jid)
//   2. anggota kecualikanGrup = 'pengurus', bukan 'peserta'
//   3. kunci orang tidak pernah tercetak (formatRencana hanya angka/kode)
//   4. --tulis tanpa --nyata ditolak
//   5. --tulis tanpa YSPI_SUPABASE_SECRET ditolak

import assert from 'node:assert/strict';
import { susunRencana, formatRencana, parseArgs, tulisKeSupabase, validasiTulis, namaAsli, buatKlienRest } from './isi-awal-orang.mjs';
import { KOMUNITAS_TIRUAN, ANGGOTA_TIRUAN, SETELAN_TIRUAN, LID1, NUM4, LID2, LID3, LID9 } from './uji-isi-awal/tiruan.mjs';

let lulus = 0, gagal = 0;
const cek = (nama, kondisi) => { if (kondisi) { lulus++; console.log('  ok', nama); } else { gagal++; console.log('  GAGAL', nama); } };

// Rest tiruan: meniru upsert Supabase (alias_wa keyed, keanggotaan composite PK).
function buatRestTiruan() {
  const idByKode = new Map(KOMUNITAS_TIRUAN.map((k) => [k.kode, 'id-' + k.kode]));
  const alias = new Map(); // jid -> orang_id
  const orang = new Map(); // orang_id -> nama
  const keanggotaan = new Set(); // `${orang_id}|${komunitas_id}|${peran}`
  let urut = 0;
  return {
    async komunitasIdByKode() { return new Map(idByKode); },
    async cariAlias(jid) { return alias.has(jid) ? { orang_id: alias.get(jid) } : null; },
    async buatOrang(nama) { const id = 'o' + (++urut); orang.set(id, nama); return id; },
    async buatAlias(jid, orangId) { alias.set(jid, orangId); },
    async upsertKeanggotaan(rows) { for (const r of rows) keanggotaan.add(`${r.orang_id}|${r.komunitas_id}|${r.peran}`); return rows.length; },
    state() { return { orang: orang.size, alias: alias.size, keanggotaan: keanggotaan.size }; },
  };
}

const namaTiruan = (k) => 'Orang ' + String(k).slice(0, 8);
const rencana = susunRencana({
  komunitas: KOMUNITAS_TIRUAN,
  anggota: ANGGOTA_TIRUAN,
  kecualikanGrup: SETELAN_TIRUAN.keaktifan.kecualikanGrup,
  nama: namaTiruan,
});

// Rencana benar.
cek('rencana: 5 orang, 5 alias', rencana.jumlahOrang === 5 && rencana.jumlahAlias === 5);
cek('rencana: 6 keanggotaan', rencana.keanggotaan.length === 6);
cek('rencana: 2 orang ganda (LID1 & NUM4 di 2 komunitas)', rencana.ganda === 2);

// 2: pengurus bukan peserta; satu orang di beberapa grup = beberapa keanggotaan.
{
  const k = (key) => rencana.keanggotaan.filter((g) => g.kunci === key);
  cek('LID1 (anggota kecualikanGrup) semua peran = pengurus', k(LID1).length === 2 && k(LID1).every((g) => g.peran === 'pengurus'));
  cek('NUM4 (bukan pengurus) semua peran = peserta', k(NUM4).length === 2 && k(NUM4).every((g) => g.peran === 'peserta'));
  cek('LID2 & LID3 = peserta', k(LID2).length === 1 && k(LID2)[0].peran === 'peserta' && k(LID3).length === 1 && k(LID3)[0].peran === 'peserta');
  cek('LID9 (hanya kecualikanGrup) = orang tanpa keanggotaan', k(LID9).length === 0 && rencana.orang.some((o) => o.kunci === LID9));
}

// 1: idempoten.
{
  const rest = buatRestTiruan();
  const r1 = await tulisKeSupabase(rencana, rest);
  cek('tulis pertama: 5 orang baru, 5 alias, 6 keanggotaan', r1.dibuatOrang === 5 && r1.dibuatAlias === 5 && r1.keanggotaan === 6);
  const r2 = await tulisKeSupabase(rencana, rest);
  cek('tulis kedua: TIDAK membuat orang ganda', r2.dibuatOrang === 0 && r2.dibuatAlias === 0 && r2.dipakaiOrang === 5);
  const s = rest.state();
  cek('total tetap 5 orang, 5 alias, 6 keanggotaan', s.orang === 5 && s.alias === 5 && s.keanggotaan === 6);
}

// 3: kunci tidak pernah tercetak.
{
  const teks = formatRencana(rencana, 'tiruan');
  for (const k of [LID1, NUM4, LID2, LID3, LID9]) cek('formatRencana tidak memuat kunci ' + k.slice(0, 12) + '…', !teks.includes(k));
  cek('formatRencana tidak memuat pola @lid/@s.whatsapp.net', !/@lid|s\.whatsapp\.net/.test(teks));
}

// 4: --tulis tanpa --nyata ditolak.
cek('parseArgs: --tulis tanpa --nyata ditolak', (() => { try { parseArgs(['--tulis']); return false; } catch { return true; } })());
cek('parseArgs: --nyata --tulis diterima', (() => { const p = parseArgs(['--nyata', '--tulis']); return p.nyata && p.tulis; })());

// 5: --tulis tanpa YSPI_SUPABASE_SECRET ditolak.
cek('validasiTulis: tulis tanpa secret ditolak', (() => { try { validasiTulis({ tulis: true, secret: undefined }); return false; } catch { return true; } })());
cek('validasiTulis: tulis dengan secret diterima', (() => { validasiTulis({ tulis: true, secret: 'rahasia-uji' }); return true; })());

// Perbaikan Claude (18 Des): nama tersamar tidak disimpan; Bearer hanya untuk kunci JWT lama.
{
  const n = namaAsli((k) => ({ a: 'Bu Sari', b: '6281…90', c: 'tanpa nama', d: '' })[k]);
  cek('namaAsli: nama asli tetap', n('a') === 'Bu Sari');
  cek('namaAsli: nomor tersamar jadi kosong', n('b') === '');
  cek('namaAsli: "tanpa nama" jadi kosong', n('c') === '' && n('d') === '');
}
{
  const asli = globalThis.fetch; const header = [];
  globalThis.fetch = async (url, o) => { header.push(o?.headers || {}); return new Response('[]', { status: 200 }); };
  try {
    await buatKlienRest('http://tiruan.invalid', 'sb_secret_tiruan').komunitasIdByKode();
    await buatKlienRest('http://tiruan.invalid', 'eyJtiruan').komunitasIdByKode();
  } finally { globalThis.fetch = asli; }
  cek('kunci sb_secret_: hanya apikey, tanpa Authorization', header[0].apikey === 'sb_secret_tiruan' && !('Authorization' in header[0]));
  cek('kunci JWT lama: apikey + Bearer', header[1].Authorization === 'Bearer eyJtiruan');
}

{
  // PostgREST return=representation mengembalikan array; id harus diambil dari baris pertama.
  const asli = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify([{ id: 'uuid-tiruan', nama_tampil: '' }]), { status: 201 });
  let id; try { id = await buatKlienRest('http://tiruan.invalid', 'sb_secret_tiruan').buatOrang(''); } finally { globalThis.fetch = asli; }
  cek('buatOrang: id diambil dari array PostgREST', id === 'uuid-tiruan');
}

console.log(`\n${gagal === 0 ? 'PASS' : 'FAIL'} — ${lulus} pemeriksaan isi-awal-orang lolos, ${gagal} gagal.`);
if (gagal > 0) process.exit(1);
