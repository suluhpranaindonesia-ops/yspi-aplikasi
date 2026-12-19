// sql/uji/011_uji_trivia.mjs — uji migrasi 011 (trivia) di Postgres tiruan (PGlite).
//
// Dipasang di folder uji terpisah (sql/uji, package.json sendiri). Menjalankan MIGRASI ASLI
// 010 lalu 011 (011 dua kali untuk membuktikan idempoten). Meniru skema auth Supabase
// (auth.users, auth.uid() dari current_setting) dan tabel public.yspi_members yang dirujuk
// fungsi bantu 010, plus extension pgcrypto (untuk digest sha256 token).
//
// Pakai:  node sql/uji/011_uji_trivia.mjs   (dari folder yspi-vercel worktree)
//
// Yang diuji (wajib Tahap 3):
//   1. anon ditolak di tabel trivia
//   2. non-member nol baris di tabel trivia
//   3. pengurus baca; non-admin tidak bisa menulis
//   4. token benar melihat kartu komunitasnya SAJA (dan 5 kartu sebelumnya)
//   5. token salah/kedaluwarsa/dicabut ditolak (status sama, tanpa beda alasan)
//   6. kartu yang belum terkirim ke komunitasnya ditolak
//   7. jawaban ke-11 dalam satu jam ditolak
//   8. baris yspi_reports berbentuk sama dengan processTrivia (activity/impact/status/jenis)
//   9. fungsi tidak membocorkan nama/nomor/jid/komunitas/id orang

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const MIGRASI_010 = path.join(DIR, '..', 'migrasi', '010_orang_komunitas.sql');
const MIGRASI_011 = path.join(DIR, '..', 'migrasi', '011_trivia.sql');

const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PENGURUS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NONMEMBER = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const KOM_A = '00000000-0000-4000-8000-000000000001'; // Cilacap
const KOM_B = '00000000-0000-4000-8000-000000000002'; // Banyumas & Purwokerto

const O_A = '22222222-2222-4222-8222-222222222222';
const O_B = '33333333-3333-4333-8333-333333333333';

const K1 = '11111111-1111-4111-8111-111111111111';
const K2 = '11111111-1111-4111-8111-222222222222';
const K3 = '11111111-1111-4111-8111-333333333333';
const K4 = '11111111-1111-4111-8111-444444444444';

const sha = (s) => createHash('sha256').update(s).digest('hex');

const db = new PGlite({ extensions: { pgcrypto } });
let lulus = 0, gagal = 0;
const cek = (nama, kondisi) => { if (kondisi) { lulus++; console.log('  ok', nama); } else { gagal++; console.log('  GAGAL', nama); } };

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
    return { ditolak: true, n: 0, galat: e.message };
  }
}

// Panggil fungsi (biasanya security definer) sebagai role tertentu; kembalikan hasil jsonb.
async function panggil(role, sql) {
  await db.exec('RESET ROLE');
  await db.exec(`SET ROLE ${role}`);
  await db.exec(`SET request.jwt.claim.sub = ''`);
  try {
    const r = await db.query(sql);
    const v = r.rows[0]?.[Object.keys(r.rows[0] || {})[0]];
    const teks = typeof v === 'string' ? v : JSON.stringify(v);
    return { ditolak: false, teks, json: typeof v === 'string' ? JSON.parse(v) : v };
  } catch (e) {
    return { ditolak: true, teks: '', json: null, galat: e.message };
  }
}

await (async () => {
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
    -- Tiru default privileges Supabase: fungsi baru di public langsung dapat EXECUTE untuk
    -- anon/authenticated/service_role (bukan lewat PUBLIC). Tanpa ini uji meloloskan
    -- trivia_klaim_kirim yang bisa dipanggil anon (temuan migrasi produksi 19 Des).
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    create table public.yspi_members (
      user_id uuid primary key,
      role text not null check (role in ('admin','pengurus')),
      active boolean not null default true,
      created_at timestamptz not null default now()
    );
    -- yspi_reports minimal (hasil migrasi 001 + 006 + 009) supaya 011 bisa memperluas
    -- batasan source dan fungsi trivia_tautan_jawab bisa menyimpan jawaban.
    create table public.yspi_reports (
      id text primary key check(length(id)<=150),
      name text not null default '' check(length(name)<=200),
      phone text not null default '' check(length(phone)<=80),
      school text not null default '' check(length(school)<=300),
      region text not null default '' check(length(region)<=200),
      date date,
      sessions integer,
      students integer,
      activity text not null default '' check(length(activity)<=12000),
      impact text not null default '' check(length(impact)<=12000),
      challenge text not null default '' check(length(challenge)<=12000),
      funds_received numeric,
      funds_used numeric,
      funds_note text not null default '' check(length(funds_note)<=12000),
      raw text not null default '' check(length(raw)<=16000),
      source text not null default 'manual' check(source in ('manual','whatsapp','test')),
      status text not null default 'review' check(status in ('review','approved')),
      issue_status text not null default 'open' check(issue_status in ('open','progress','resolved')),
      model text not null default '' check(length(model)<=100),
      created_by uuid,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now(),
      jenis text not null default 'cerita' check(jenis in ('cerita','jejak','trivia'))
    );
  `);

  const mig010 = fs.readFileSync(MIGRASI_010, 'utf8');
  const mig011 = fs.readFileSync(MIGRASI_011, 'utf8');

  await db.exec(mig010);
  await db.exec(mig011);

  // Isi data uji (sebagai superuser = setara service role).
  await db.exec(`
    insert into auth.users (id, email) values
      ('${ADMIN}', 'admin@uji.local'),
      ('${PENGURUS}', 'pengurus@uji.local'),
      ('${NONMEMBER}', 'nonmember@uji.local');
    insert into public.yspi_members (user_id, role, active) values
      ('${ADMIN}', 'admin', true),
      ('${PENGURUS}', 'pengurus', true);
    insert into public.orang (id, nama_tampil, user_id) values
      ('${O_A}', 'Guru A', null),
      ('${O_B}', 'Guru B', null);
    insert into public.keanggotaan (orang_id, komunitas_id, peran, sumber, aktif) values
      ('${O_A}', '${KOM_A}', 'peserta', 'uji', true),
      ('${O_B}', '${KOM_B}', 'peserta', 'uji', true);
    insert into public.alias_wa (jid, orang_id) values
      ('6281200000001@s.whatsapp.net', '${O_A}'),
      ('6281200000002@s.whatsapp.net', '${O_B}');
    insert into public.tautan_pribadi (id, orang_id, token_hash, kedaluwarsa, dicabut_pada) values
      ('99999999-9999-4999-8999-999999999991', '${O_A}', '${sha('token-a-ok')}', now() + interval '1 day', null),
      ('99999999-9999-4999-8999-999999999992', '${O_A}', '${sha('token-a-expired')}', now() - interval '1 hour', null),
      ('99999999-9999-4999-8999-999999999993', '${O_A}', '${sha('token-a-revoked')}', now() + interval '1 day', now()),
      ('99999999-9999-4999-8999-999999999994', '${O_B}', '${sha('token-b-ok')}', now() + interval '1 day', null);
    insert into public.trivia_kartu (id, kode, judul, ayat_rujukan, ayat_teks, isi, renungkan, status) values
      ('${K1}', 'k1', 'Judul Satu', 'Filipi 2:7-8', 'melainkan telah mengosongkan diri-Nya sendiri', 'Isi kartu satu.', 'Pertanyaan satu?', 'terbit'),
      ('${K2}', 'k2', 'Judul Dua', 'Yohanes 3:16', 'Karena begitu besar kasih Allah akan dunia ini', 'Isi kartu dua.', 'Pertanyaan dua?', 'terbit'),
      ('${K3}', 'k3', 'Judul Tiga', 'Roma 8:28', 'Kita tahu sekarang, bahwa Allah turut bekerja', 'Isi kartu tiga.', 'Pertanyaan tiga?', 'draf'),
      ('${K4}', 'k4', 'Judul Empat', 'Mazmur 23:1', 'TUHAN adalah gembalaku, takkan kekurangan aku', 'Isi kartu empat.', 'Pertanyaan empat?', 'terbit');
    insert into public.jadwal_kirim (kartu_id, komunitas_id, waktu, status, terkirim_pada) values
      ('${K1}', '${KOM_A}', now() - interval '1 hour', 'terkirim', now() - interval '1 hour'),
      ('${K2}', '${KOM_A}', now() - interval '2 hour', 'terkirim', now() - interval '2 hour'),
      ('${K1}', '${KOM_B}', now() - interval '30 minutes', 'terkirim', now() - interval '30 minutes'),
      ('${K3}', '${KOM_A}', now() + interval '1 day', 'terjadwal', null),
      ('${K4}', '${KOM_B}', now() - interval '3 hour', 'terkirim', now() - interval '3 hour');
  `);

  const KARTU = 'select count(*)::int as n from public.trivia_kartu';
  const JADWAL = 'select count(*)::int as n from public.jadwal_kirim';

  // 1. anon ditolak di tabel trivia.
  {
    const a = await baca('anon', null, KARTU);
    cek('anon: trivia_kartu ditolak (0 atau galat)', a.ditolak || a.n === 0);
    const b = await baca('anon', null, JADWAL);
    cek('anon: jadwal_kirim ditolak (0 atau galat)', b.ditolak || b.n === 0);
  }

  // 2. non-member nol baris.
  {
    const a = await baca('authenticated', NONMEMBER, KARTU);
    cek('non-member: trivia_kartu nol baris', a.ditolak || a.n === 0);
    const b = await baca('authenticated', NONMEMBER, JADWAL);
    cek('non-member: jadwal_kirim nol baris', b.ditolak || b.n === 0);
  }

  // 3. pengurus membaca; non-admin tidak bisa menulis.
  {
    const a = await baca('authenticated', PENGURUS, KARTU);
    cek('pengurus: membaca 4 kartu', !a.ditolak && a.n === 4);
    const b = await baca('authenticated', PENGURUS, JADWAL);
    cek('pengurus: membaca 5 jadwal', !b.ditolak && b.n === 5);

    const ins = await baca('authenticated', PENGURUS, `insert into public.trivia_kartu (kode, judul) values ('z','Z') returning id`);
    cek('pengurus (non-admin): insert kartu ditolak', ins.ditolak);
    // UPDATE yang diblokir RLS tidak melempar galat, tetapi mengubah NOL baris (pakai RETURNING).
    const upd = await baca('authenticated', PENGURUS, `update public.jadwal_kirim set status='terjadwal' where kartu_id='${K1}' returning id`);
    cek('pengurus (non-admin): update jadwal nol baris (ditolak RLS)', !upd.ditolak && upd.n === 0);
    const updAdmin = await baca('authenticated', ADMIN, `update public.jadwal_kirim set status='terjadwal' where kartu_id='${K1}' returning id`);
    cek('admin: update jadwal mengubah 2 baris', !updAdmin.ditolak && updAdmin.n === 2);
    // Kembalikan supaya uji berikutnya (token melihat kartu terkirim) tidak terganggu.
    await baca('authenticated', ADMIN, `update public.jadwal_kirim set status='terkirim' where kartu_id='${K1}'`);

    const insAdmin = await baca('authenticated', ADMIN, `insert into public.trivia_kartu (kode, judul) values ('a','A') returning id`);
    cek('admin: insert kartu diizinkan', !insAdmin.ditolak);
  }

  // 4. token benar melihat kartu komunitasnya SAJA.
  {
    const r = await panggil('anon', `select public.trivia_tautan_lihat('token-a-ok') as hasil`);
    cek('token benar: fungsi tidak ditolak untuk anon', !r.ditolak);
    const j = r.json;
    cek('token benar: status berlaku', j?.status === 'berlaku');
    const kartu = j?.kartu || [];
    cek('token benar: tepat 2 kartu (K1 terbaru, K2 sebelumnya)', kartu.length === 2 && kartu[0]?.id === K1 && kartu[1]?.id === K2);
    cek('token benar: kartu 1 belum dijawab', kartu[0]?.sudah_dijawab === false && kartu[1]?.sudah_dijawab === false);

    // Tidak bocor: nama, nomor, jid, nama komunitas, id orang, token_hash.
    for (const buruk of ['Guru A', '6281200000001', '@s.whatsapp.net', 'Cilacap', O_A, sha('token-a-ok')]) {
      cek('token benar: tidak memuat "' + buruk.slice(0, 22) + '…"', !r.teks.includes(buruk));
    }
  }

  // 5. token salah/kedaluwarsa/dicabut ditolak (status sama).
  {
    for (const t of ['token-salah', 'token-a-expired', 'token-a-revoked']) {
      const r = await panggil('anon', `select public.trivia_tautan_lihat('${t}') as hasil`);
      cek(`token '${t}': status "tidak berlaku" + kartu kosong`, !r.ditolak && r.json?.status === 'tidak berlaku' && (r.json?.kartu || []).length === 0);
    }
    // Sama untuk jawab.
    const r = await panggil('anon', `select public.trivia_tautan_jawab('token-salah', '${K1}', 'jawaban') as hasil`);
    cek('token salah: jawab ditolak "tidak berlaku"', !r.ditolak && r.json?.status === 'tidak berlaku');
  }

  // 6. kartu yang belum terkirim ke komunitasnya ditolak; kartu di komunitas lain ditolak.
  {
    const r3 = await panggil('anon', `select public.trivia_tautan_jawab('token-a-ok', '${K3}', 'jawaban ke kartu draf') as hasil`);
    cek('kartu belum terkirim (terjadwal) ditolak', !r3.ditolak && r3.json?.status === 'kartu tidak berlaku');
    const r4 = await panggil('anon', `select public.trivia_tautan_jawab('token-a-ok', '${K4}', 'jawaban ke kartu komunitas lain') as hasil`);
    cek('kartu terkirim ke komunitas LAIN ditolak', !r4.ditolak && r4.json?.status === 'kartu tidak berlaku');
    const rJawabKosong = await panggil('anon', `select public.trivia_tautan_jawab('token-a-ok', '${K1}', '') as hasil`);
    cek('jawaban kosong ditolak', !rJawabKosong.ditolak && rJawabKosong.json?.status === 'jawaban tidak sah');
  }

  // 8. jawaban berhasil tersimpan berbentuk SAMA seperti processTrivia.
  {
    const r = await panggil('anon', `select public.trivia_tautan_jawab('token-a-ok', '${K2}', 'Jawaban uji dari web') as hasil`);
    cek('jawaban sah: status terkirim', !r.ditolak && r.json?.status === 'terkirim');

    await db.exec('RESET ROLE');
    const baris = await db.query(`select * from public.yspi_reports where id = 'trivia-web:${O_A}:${K2}'`);
    const x = baris.rows[0];
    cek('yspi_reports: baris web tersimpan', !!x);
    cek('yspi_reports: activity = jawaban', x?.activity === 'Jawaban uji dari web');
    cek('yspi_reports: impact = judul + "Renungkan: ..."', x?.impact === 'Judul Dua\nRenungkan: Pertanyaan dua?');
    cek('yspi_reports: status review + jenis trivia + source web', x?.status === 'review' && x?.jenis === 'trivia' && x?.source === 'web');
    cek('yspi_reports: name = nama orang (bukan kosong)', x?.name === 'Guru A');
    cek('yspi_reports: model = trivia-web', x?.model === 'trivia-web');
  }

  // Sudah dijawab: kartu 2 kini bertanda sudah_dijawab.
  {
    const r = await panggil('anon', `select public.trivia_tautan_lihat('token-a-ok') as hasil`);
    const kartu = r.json?.kartu || [];
    cek('setelah jawab: kartu 2 sudah_dijawab, kartu 1 belum', kartu.find((k) => k.id === K2)?.sudah_dijawab === true && kartu.find((k) => k.id === K1)?.sudah_dijawab === false);
  }

  // 7. jawaban ke-11 dalam satu jam ditolak.
  {
    await db.exec('RESET ROLE');
    // Sudah ada 1 jejak (K2). Tambah 9 lagi supaya total 10 dalam sejam.
    for (let i = 0; i < 9; i++) {
      await db.exec(`insert into public.trivia_jawaban (orang_id, kartu_id, dibuat) values ('${O_A}', '${K1}', now())`);
    }
    const r = await panggil('anon', `select public.trivia_tautan_jawab('token-a-ok', '${K1}', 'kiriman ke-11') as hasil`);
    cek('jawaban ke-11 dalam sejam ditolak "terlalu banyak"', !r.ditolak && r.json?.status === 'terlalu banyak');
  }

  // 5b. idempoten: migrasi 011 kedua kali tanpa galat.
  {
    await db.exec('RESET ROLE');
    let ok = true, pesan = '';
    try { await db.exec(mig011); } catch (e) { ok = false; pesan = e.message; try { await db.exec('rollback'); } catch {} }
    cek('migrasi 011 kedua kali tanpa galat (idempoten)', ok);
    if (!ok) console.log('    galat:', pesan);
    const a = await baca('authenticated', PENGURUS, KARTU);
    cek('setelah migrasi kedua: kartu tetap 4 (+1 dari admin) = 5', !a.ditolak && a.n === 5);
  }

  // Perbaikan Claude: kartu yang sudah terkirim lalu ditarik ke 'draf' tidak tampil lagi.
  {
    await db.exec('RESET ROLE');
    await db.exec(`update public.trivia_kartu set status = 'draf' where id = '${K1}'`);
    const r = await panggil('anon', `select public.trivia_tautan_lihat('token-a-ok') as hasil`);
    const ids = (r.json?.kartu || []).map((k) => k.id);
    cek('kartu ditarik ke draf: tidak tampil di halaman tautan', !r.ditolak && !ids.includes(K1) && ids.includes(K2));
    await db.exec('RESET ROLE');
    await db.exec(`update public.trivia_kartu set status = 'terbit' where id = '${K1}'`);
  }
  // Perbaikan Claude: urutan search_path fungsi dimulai pg_catalog.
  {
    await db.exec('RESET ROLE');
    const r = await db.query(`select proname, array_to_string(proconfig, ',') as cfg from pg_proc where proname in ('trivia_tautan_lihat','trivia_tautan_jawab','trivia_klaim_kirim')`);
    cek('search_path fungsi trivia dimulai pg_catalog', r.rows.length === 3 && r.rows.every((x) => /search_path=pg_catalog, ?extensions, ?public/.test(x.cfg)));
  }

  // Perbaikan Claude: hanya service_role yang boleh memanggil trivia_klaim_kirim.
  {
    await db.exec('RESET ROLE');
    const r = await db.query(`select has_function_privilege('anon', 'public.trivia_klaim_kirim(uuid)', 'EXECUTE') as a, has_function_privilege('authenticated', 'public.trivia_klaim_kirim(uuid)', 'EXECUTE') as u, has_function_privilege('service_role', 'public.trivia_klaim_kirim(uuid)', 'EXECUTE') as s`);
    const x = r.rows[0];
    cek('trivia_klaim_kirim: anon & authenticated ditolak, service_role boleh', x.a === false && x.u === false && x.s === true);
    const a = await panggil('anon', `select public.trivia_klaim_kirim('${K1}') as hasil`);
    cek('trivia_klaim_kirim dipanggil anon: ditolak', a.ditolak);
  }

  console.log(`\n${gagal === 0 ? 'PASS' : 'FAIL'} — ${lulus} pemeriksaan trivia lolos, ${gagal} gagal.`);
  await db.close();
  if (gagal > 0) process.exit(1);
})();
