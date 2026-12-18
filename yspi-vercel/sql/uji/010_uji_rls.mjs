// sql/uji/010_uji_rls.mjs — uji RLS migrasi 010 di Postgres tiruan (PGlite).
//
// Dipasang di folder uji terpisah (sql/uji, package.json sendiri), BUKAN dependensi web.
// Meniru skema auth Supabase (auth.users, auth.uid() dari current_setting) dan tabel
// public.yspi_members yang dirujuk fungsi bantu migrasi. Menjalankan MIGRASI ASLI
// (../migrasi/010_orang_komunitas.sql) dua kali untuk membuktikan idempoten.
//
// Pakai:  node sql/uji/010_uji_rls.mjs   (dari folder yspi-vercel worktree)
//
// Yang diuji (wajib Tahap 2):
//   1. anon ditolak
//   2. non-member nol baris di semua tabel
//   3. pengurus membaca komunitas/orang/keanggotaan, TAPI TIDAK alias_wa/tautan_pribadi
//   4. PIC A tidak melihat komunitas B
//   5. migrasi idempoten (dua kali tanpa galat)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const MIGRASI = path.join(DIR, '..', 'migrasi', '010_orang_komunitas.sql');

const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PENGURUS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PIC_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const NONMEMBER = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const KOM_A = '00000000-0000-4000-8000-000000000001'; // Cilacap
const KOM_B = '00000000-0000-4000-8000-000000000002'; // Banyumas & Purwokerto

const O_PIC = '11111111-1111-4111-8111-111111111111';
const O_A = '22222222-2222-4222-8222-222222222222';
const O_B = '33333333-3333-4333-8333-333333333333';

const db = new PGlite();
let lulus = 0, gagal = 0;
const cek = (nama, kondisi) => { if (kondisi) { lulus++; console.log('  ok', nama); } else { gagal++; console.log('  GAGAL', nama); } };

// set role + sub; baca jumlah baris satu pernyataan SELECT count.
async function baca(role, sub, sql) {
  await db.exec('RESET ROLE');
  await db.exec(`SET ROLE ${role}`);
  if (sub) await db.exec(`SET request.jwt.claim.sub = '${sub}'`);
  else await db.exec(`SET request.jwt.claim.sub = ''`);
  try {
    const r = await db.query(sql);
    const n = r.rows[0]?.n != null ? Number(r.rows[0].n) : r.rows.length;
    return { ditolak: false, n };
  } catch (e) {
    // "permission denied" atau galat RLS = ditolak (sama seperti anon 401/403 di REST).
    return { ditolak: true, n: 0, galat: e.message };
  }
}

await (async () => {
  // --- tiruan auth & yspi_members (dibuat SEBELUM migrasi, seperti di Supabase) ---
  await db.exec(`
    create schema if not exists auth;
    create table auth.users (id uuid primary key, email text);
    create or replace function auth.uid() returns uuid
      language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create table public.yspi_members (
      user_id uuid primary key,
      role text not null check (role in ('admin','pengurus')),
      active boolean not null default true,
      created_at timestamptz not null default now()
    );
  `);

  const migrasi = fs.readFileSync(MIGRASI, 'utf8');

  // --- jalankan migrasi pertama kali ---
  await db.exec(migrasi);

  // --- isi data uji (dijalankan sebagai superuser = setara service role) ---
  await db.exec(`
    insert into auth.users (id, email) values
      ('${ADMIN}', 'admin@uji.local'),
      ('${PENGURUS}', 'pengurus@uji.local'),
      ('${PIC_A}', 'pic@uji.local'),
      ('${NONMEMBER}', 'nonmember@uji.local');
    insert into public.yspi_members (user_id, role, active) values
      ('${ADMIN}', 'admin', true),
      ('${PENGURUS}', 'pengurus', true);
    insert into public.orang (id, nama_tampil, user_id) values
      ('${O_PIC}', 'PIC A', '${PIC_A}'),
      ('${O_A}', 'Peserta A', null),
      ('${O_B}', 'Peserta B', null);
    insert into public.keanggotaan (orang_id, komunitas_id, peran, sumber, aktif) values
      ('${O_PIC}', '${KOM_A}', 'pic', 'uji', true),
      ('${O_A}', '${KOM_A}', 'peserta', 'uji', true),
      ('${O_B}', '${KOM_B}', 'peserta', 'uji', true);
    insert into public.alias_wa (jid, orang_id) values
      ('6281200000001@s.whatsapp.net', '${O_A}'),
      ('1010000000000002@lid', '${O_B}');
    insert into public.tautan_pribadi (id, orang_id, token_hash) values
      ('99999999-9999-4999-8999-999999999999', '${O_A}', 'abc123');
  `);

  const KOM = 'select count(*)::int as n from public.komunitas';
  const ORANG = 'select count(*)::int as n from public.orang';
  const ANGGOTA = 'select count(*)::int as n from public.keanggotaan';
  const ALIAS = 'select count(*)::int as n from public.alias_wa';
  const TAUTAN = 'select count(*)::int as n from public.tautan_pribadi';

  // 1. anon ditolak (nol baris ATAU permission denied).
  {
    const a = await baca('anon', null, KOM);
    cek('anon: komunitas ditolak (0 atau galat)', a.ditolak || a.n === 0);
    const b = await baca('anon', null, ALIAS);
    cek('anon: alias_wa ditolak', b.ditolak || b.n === 0);
  }

  // 2. non-member nol baris di semua tabel.
  {
    const daftar = [[KOM, 'komunitas'], [ORANG, 'orang'], [ANGGOTA, 'keanggotaan'], [ALIAS, 'alias_wa'], [TAUTAN, 'tautan_pribadi']];
    for (const [sql, nama] of daftar) {
      const r = await baca('authenticated', NONMEMBER, sql);
      cek(`non-member: ${nama} nol baris`, r.ditolak || r.n === 0);
    }
  }

  // 3. pengurus (bukan admin) membaca komunitas/orang/keanggotaan; BUKAN alias_wa/tautan_pribadi.
  {
    const k = await baca('authenticated', PENGURUS, KOM);
    cek('pengurus: membaca 7 komunitas', !k.ditolak && k.n === 7);
    const o = await baca('authenticated', PENGURUS, ORANG);
    cek('pengurus: membaca 3 orang', !o.ditolak && o.n === 3);
    const g = await baca('authenticated', PENGURUS, ANGGOTA);
    cek('pengurus: membaca 3 keanggotaan', !g.ditolak && g.n === 3);
    const al = await baca('authenticated', PENGURUS, ALIAS);
    cek('pengurus: alias_wa TIDAK terbaca', al.ditolak || al.n === 0);
    const tp = await baca('authenticated', PENGURUS, TAUTAN);
    cek('pengurus: tautan_pribadi TIDAK terbaca', tp.ditolak || tp.n === 0);
  }

  // 3b. admin sama dengan pengurus untuk baca.
  {
    const k = await baca('authenticated', ADMIN, KOM);
    cek('admin: membaca 7 komunitas', !k.ditolak && k.n === 7);
    const al = await baca('authenticated', ADMIN, ALIAS);
    cek('admin: alias_wa TIDAK terbaca', al.ditolak || al.n === 0);
    const tp = await baca('authenticated', ADMIN, TAUTAN);
    cek('admin: tautan_pribadi TIDAK terbaca', tp.ditolak || tp.n === 0);
  }

  // 4. PIC A hanya melihat komunitas A; tidak melihat komunitas B.
  {
    const k = await baca('authenticated', PIC_A, KOM);
    cek('PIC A: melihat tepat 1 komunitas', !k.ditolak && k.n === 1);
    const kB = await baca('authenticated', PIC_A, `select count(*)::int as n from public.komunitas where id = '${KOM_B}'`);
    cek('PIC A: TIDAK melihat komunitas B', kB.ditolak || kB.n === 0);
    const o = await baca('authenticated', PIC_A, ORANG);
    cek('PIC A: melihat 2 orang di komunitas A (pic + peserta)', !o.ditolak && o.n === 2);
    const g = await baca('authenticated', PIC_A, ANGGOTA);
    cek('PIC A: melihat 2 keanggotaan di komunitas A', !g.ditolak && g.n === 2);
  }

  // 4b. service role (bypassrls) bisa membaca alias_wa & tautan_pribadi.
  {
    const al = await baca('service_role', null, ALIAS);
    cek('service_role: membaca alias_wa (2 baris)', !al.ditolak && al.n === 2);
    const tp = await baca('service_role', null, TAUTAN);
    cek('service_role: membaca tautan_pribadi (1 baris)', !tp.ditolak && tp.n === 1);
  }

  // 5. migrasi idempoten: jalankan kedua kali tanpa galat.
  {
    await db.exec('RESET ROLE'); // kembali jadi superuser (postgres) supaya punya hak CREATE
    let ok = true, pesan = '';
    try { await db.exec(migrasi); } catch (e) { ok = false; pesan = e.message; try { await db.exec('rollback'); } catch {} }
    cek('migrasi kedua kali tanpa galat (idempoten)', ok);
    if (!ok) console.log('    galat:', pesan);
    const k = await baca('authenticated', PENGURUS, KOM);
    cek('setelah migrasi kedua kali: komunitas tetap 7', !k.ditolak && k.n === 7);
  }

  console.log(`\n${gagal === 0 ? 'PASS' : 'FAIL'} — ${lulus} pemeriksaan lolos, ${gagal} gagal.`);
  await db.close();
  if (gagal > 0) process.exit(1);
})();
