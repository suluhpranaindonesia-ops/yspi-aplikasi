// buat-tautan.test.mjs — uji skrip buat-tautan.mjs (Tahap 3, bagian D) memakai REST TIRUAN
// (objek dalam memori, bukan server) dan acak tiruan (deterministik).
//
// Pakai:  node scripts/buat-tautan.test.mjs   (dari folder yspi-vercel worktree)
//
// Yang diuji:
//   1. parseArgs: --tulis tanpa --nyata ditolak; tepat satu target; --nyata --tulis diterima
//   2. hashToken deterministik (sha256 hex)
//   3. susunTautan: token base64url + hash sha256(token) + tautan berakhiran /t/<token>
//   4. formatRingkasan tidak membocorkan token/tautan/identitas
//   5. buatKlienRest: header apikey (dan Bearer hanya untuk kunci JWT lama); PATCH cabut; POST tautan

import assert from 'node:assert/strict';
import { parseArgs, hashToken, susunTautan, formatRingkasan, buatKlienRest } from './buat-tautan.mjs';

let lulus = 0, gagal = 0;
const cek = (nama, kondisi) => { if (kondisi) { lulus++; console.log('  ok', nama); } else { gagal++; console.log('  GAGAL', nama); } };

// 1. parseArgs.
cek('parseArgs: --tulis tanpa --nyata ditolak', (() => { try { parseArgs(['--orang', 'x', '--tulis']); return false; } catch { return true; } })());
cek('parseArgs: tanpa target ditolak', (() => { try { parseArgs(['--nyata']); return false; } catch { return true; } })());
cek('parseArgs: dua target ditolak', (() => { try { parseArgs(['--orang', 'x', '--komunitas', 'y']); return false; } catch { return true; } })());
cek('parseArgs: --nyata --tulis --orang diterima', (() => { const p = parseArgs(['--nyata', '--tulis', '--orang', 'o1']); return p.nyata && p.tulis && p.orang === 'o1'; })());
cek('parseArgs: --cabut diambil', (() => { const p = parseArgs(['--nyata', '--tulis', '--cabut', 'tok']); return p.cabut === 'tok'; })());

// 2. hashToken deterministik.
cek('hashToken: sha256 hex benar', hashToken('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');

// 3. susunTautan dengan acak tiruan.
{
  const daftar = susunTautan(['orang-1', 'orang-2'], { baseUrl: 'https://uji.invalid', acak: () => 'token-tetap-abc' });
  cek('susunTautan: 2 tautan', daftar.length === 2);
  cek('susunTautan: token dari acak', daftar[0].token === 'token-tetap-abc' && daftar[1].token === 'token-tetap-abc');
  cek('susunTautan: hash = sha256(token)', daftar[0].token_hash === hashToken('token-tetap-abc'));
  cek('susunTautan: tautan berakhiran /t/<token>', daftar[0].tautan === 'https://uji.invalid/t/token-tetap-abc');
}

// 4. formatRingkasan tidak bocor.
{
  const daftar = [{ orang_id: 'rahasia-orang-9999', token: 'rahasia-token-xyz', token_hash: 'h', tautan: 'https://uji.invalid/t/rahasia-token-xyz' }];
  const teks = formatRingkasan(daftar, 'tiruan');
  cek('formatRingkasan: tidak memuat token', !teks.includes('rahasia-token-xyz'));
  cek('formatRingkasan: tidak memuat tautan penuh', !teks.includes('https://uji.invalid'));
  cek('formatRingkasan: tidak memuat orang_id penuh', !teks.includes('rahasia-orang-9999'));
  cek('formatRingkasan: memuat jumlah', teks.includes('jumlah tautan dibuat : 1'));
}

// 5. buatKlienRest: header & metode.
{
  const asli = globalThis.fetch;
  const log = [];
  globalThis.fetch = async (url, o) => { log.push({ url, o }); return new Response('[]', { status: 200 }); };
  try {
    await buatKlienRest('http://tiruan.invalid', 'sb_secret_tiruan').komunitasIdByKode('x');
    await buatKlienRest('http://tiruan.invalid', 'eyJtiruan').komunitasIdByKode('x');
  } finally { globalThis.fetch = asli; }
  cek('klien: kunci sb_secret_ hanya apikey', log[0].o.headers.apikey === 'sb_secret_tiruan' && !('Authorization' in log[0].o.headers));
  cek('klien: kunci JWT lama + Bearer', log[1].o.headers.Authorization === 'Bearer eyJtiruan');
}
{
  const asli = globalThis.fetch;
  const log = [];
  globalThis.fetch = async (url, o) => { log.push({ url, o }); return new Response(JSON.stringify([{ id: 'x' }]), { status: 200 }); };
  try {
    const rest = buatKlienRest('http://tiruan.invalid', 'sb_secret_tiruan');
    await rest.buatTautan([{ orang_id: 'o1', token_hash: 'h1' }]);
    await rest.cabut('h1');
  } finally { globalThis.fetch = asli; }
  cek('klien: buatTautan memakai POST', log[0].o.method === 'POST');
  cek('klien: buatTautan tanpa token asli (hanya hash)', JSON.parse(log[0].o.body)[0].token_hash === 'h1' && !('token' in JSON.parse(log[0].o.body)[0]));
  cek('klien: cabut memakai PATCH dengan dicabut_pada', log[1].o.method === 'PATCH' && JSON.parse(log[1].o.body).dicabut_pada != null);
}

console.log(`\n${gagal === 0 ? 'PASS' : 'FAIL'} — ${lulus} pemeriksaan buat-tautan lolos, ${gagal} gagal.`);
if (gagal > 0) process.exit(1);
