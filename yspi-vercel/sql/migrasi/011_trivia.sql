-- 011_trivia.sql — kartu trivia renungan & jadwal kirim (Tahap 3).
-- Apply after 010. Additive only: tabel BARU + fungsi security definer + perluasan izin
-- nilai kolom source (satu daftar jenis bertambah). Tabel lama TIDAK diubah, kecuali
-- menambah 'web' pada batasan source di yspi_reports.
--
-- Tabel:
--   trivia_kartu   — satu kartu renungan: judul, ayat (TB 1974, ditulis apa adanya), isi,
--                    dan pertanyaan Renungkan. status 'draf'/'terbit'.
--   jadwal_kirim   — kiriman kartu ke SATU komunitas pada satu waktu. Baris baru selalu
--                    'ditahan' sampai disetujui pengurus. unique(kartu_id, komunitas_id).
--   trivia_jawaban — jejak jawaban lewat web TANPA isi jawaban (orang_id + kartu_id + waktu),
--                    untuk tanda "sudah dijawab" dan batas 10 kiriman/jam per orang.
--
-- Fungsi security definer (dipanggil halaman tautan pribadi /t/[token], anon via REST):
--   trivia_tautan_lihat(p_token)   — kartu terkirim (terakhir + 5 sebelumnya) + sudah_dijawab.
--   trivia_tautan_jawab(p_token, p_kartu, p_jawaban) — validasi sama, simpan ke yspi_reports
--                    jenis='trivia' berbentuk SAMA seperti processTrivia penghubung 8773.
-- Keduanya TIDAK mengembalikan nama/nomor/jid/komunitas/id orang; token salah/kedaluwarsa/
-- dicabut mengembalikan status 'tidak berlaku' tanpa membedakan alasannya.
--
-- CATATAN search_path: fungsi memakai 'pg_catalog, extensions, public' (bukan '' seperti 010)
-- karena fungsi hash digest() dari pgcrypto berada di schema berbeda di PGlite (public) dan
-- Supabase produksi (extensions). pg_catalog di depan supaya fungsi bawaan tidak bisa
-- dibayangi objek di public (perbaikan Claude); semua tabel tetap ditulis public.<nama>.
--
-- Idempoten: create table/extension if not exists + drop policy if exists + create or replace.

begin;

create extension if not exists pgcrypto;

-- ---------- tabel ----------
create table if not exists public.trivia_kartu (
  id uuid primary key default gen_random_uuid(),
  kode text not null unique check (length(kode) between 1 and 60),
  judul text not null check (length(judul) between 1 and 200),
  ayat_rujukan text not null default '' check (length(ayat_rujukan) <= 200),
  ayat_teks text not null default '' check (length(ayat_teks) <= 2000),
  isi text not null default '' check (length(isi) <= 8000),
  renungkan text not null default '' check (length(renungkan) <= 2000),
  status text not null default 'draf' check (status in ('draf','terbit')),
  dibuat timestamptz not null default now(),
  diubah timestamptz not null default now()
);

create table if not exists public.jadwal_kirim (
  id uuid primary key default gen_random_uuid(),
  kartu_id uuid not null references public.trivia_kartu(id) on delete cascade,
  komunitas_id uuid not null references public.komunitas(id) on delete cascade,
  waktu timestamptz not null,
  status text not null default 'ditahan' check (status in ('ditahan','terjadwal','mengirim','terkirim','gagal')),
  dicoba integer not null default 0 check (dicoba between 0 and 100),
  terkirim_pada timestamptz,
  galat text not null default '' check (length(galat) <= 300),
  dibuat timestamptz not null default now(),
  unique (kartu_id, komunitas_id)
);
create index if not exists jadwal_kirim_status_idx on public.jadwal_kirim(status, waktu);
create index if not exists jadwal_kirim_komunitas_idx on public.jadwal_kirim(komunitas_id);

create table if not exists public.trivia_jawaban (
  id uuid primary key default gen_random_uuid(),
  orang_id uuid not null references public.orang(id) on delete cascade,
  kartu_id uuid not null references public.trivia_kartu(id) on delete cascade,
  dibuat timestamptz not null default now()
);
create index if not exists trivia_jawaban_orang_kartu_idx on public.trivia_jawaban(orang_id, kartu_id);
create index if not exists trivia_jawaban_orang_baru_idx on public.trivia_jawaban(orang_id, dibuat desc);

-- Perluas izin nilai kolom source: 'web' = jawaban dari halaman tautan pribadi (bukan WhatsApp).
do $$
declare c text;
begin
  for c in select con.conname from pg_constraint con
    join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any(con.conkey)
    where con.conrelid = 'public.yspi_reports'::regclass and con.contype = 'c' and att.attname = 'source'
  loop execute format('alter table public.yspi_reports drop constraint %I', c); end loop;
end $$;
alter table public.yspi_reports add constraint yspi_reports_source_check
  check (source in ('manual','whatsapp','test','web'));

-- ---------- RLS ----------
alter table public.trivia_kartu    enable row level security;
alter table public.jadwal_kirim    enable row level security;
alter table public.trivia_jawaban  enable row level security;

revoke all on public.trivia_kartu, public.jadwal_kirim, public.trivia_jawaban from public, anon, authenticated;
grant select on public.trivia_kartu, public.jadwal_kirim to authenticated;
grant insert, update, delete on public.trivia_kartu, public.jadwal_kirim to authenticated;
grant all on public.trivia_kartu, public.jadwal_kirim, public.trivia_jawaban to service_role;

-- trivia_kartu: pengurus aktif membaca; admin menulis.
drop policy if exists trivia_kartu_read on public.trivia_kartu;
create policy trivia_kartu_read on public.trivia_kartu for select to authenticated
  using (public.yspi_010_adalah_pengurus());
drop policy if exists trivia_kartu_insert on public.trivia_kartu;
create policy trivia_kartu_insert on public.trivia_kartu for insert to authenticated
  with check (public.yspi_010_adalah_admin());
drop policy if exists trivia_kartu_update on public.trivia_kartu;
create policy trivia_kartu_update on public.trivia_kartu for update to authenticated
  using (public.yspi_010_adalah_admin()) with check (public.yspi_010_adalah_admin());
drop policy if exists trivia_kartu_delete on public.trivia_kartu;
create policy trivia_kartu_delete on public.trivia_kartu for delete to authenticated
  using (public.yspi_010_adalah_admin());

-- jadwal_kirim: pengurus aktif membaca; admin menulis.
drop policy if exists jadwal_kirim_read on public.jadwal_kirim;
create policy jadwal_kirim_read on public.jadwal_kirim for select to authenticated
  using (public.yspi_010_adalah_pengurus());
drop policy if exists jadwal_kirim_insert on public.jadwal_kirim;
create policy jadwal_kirim_insert on public.jadwal_kirim for insert to authenticated
  with check (public.yspi_010_adalah_admin());
drop policy if exists jadwal_kirim_update on public.jadwal_kirim;
create policy jadwal_kirim_update on public.jadwal_kirim for update to authenticated
  using (public.yspi_010_adalah_admin()) with check (public.yspi_010_adalah_admin());
drop policy if exists jadwal_kirim_delete on public.jadwal_kirim;
create policy jadwal_kirim_delete on public.jadwal_kirim for delete to authenticated
  using (public.yspi_010_adalah_admin());

-- trivia_jawaban: TANPA policy = nol baris untuk authenticated mana pun (RLS default deny).
-- Hanya service role dan fungsi security definer di bawah yang memakainya.

-- ---------- fungsi security definer ----------
-- Lihat kartu untuk satu token tautan pribadi. Hanya kartu yang sudah terkirim ke komunitas
-- tempat orang itu anggota aktif: kartu terakhir + sampai 5 sebelumnya, dan tanda sudah_dijawab.
create or replace function public.trivia_tautan_lihat(p_token text)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, extensions, public as $$
declare
  v_orang uuid;
begin
  select t.orang_id into v_orang
  from public.tautan_pribadi t
  where t.token_hash = encode(digest(p_token, 'sha256'), 'hex')
    and t.dicabut_pada is null
    and t.kedaluwarsa > now();

  if v_orang is null then
    return jsonb_build_object('status', 'tidak berlaku', 'kartu', '[]'::jsonb);
  end if;

  return jsonb_build_object('status', 'berlaku', 'kartu', (
    select coalesce(jsonb_agg(y.baris order by y.terkirim_pada desc), '[]'::jsonb)
    from (
      select dedup.baris, dedup.terkirim_pada
      from (
        select distinct on (kk.id)
          jsonb_build_object(
            'id', kk.id,
            'kode', kk.kode,
            'judul', kk.judul,
            'ayat_rujukan', kk.ayat_rujukan,
            'ayat_teks', kk.ayat_teks,
            'isi', kk.isi,
            'renungkan', kk.renungkan,
            'terkirim_pada', j.terkirim_pada,
            'sudah_dijawab', exists(select 1 from public.trivia_jawaban jw
                                    where jw.orang_id = v_orang and jw.kartu_id = kk.id)
          ) as baris,
          j.terkirim_pada as terkirim_pada
        from public.jadwal_kirim j
        join public.trivia_kartu kk on kk.id = j.kartu_id
        where j.status = 'terkirim'
          and j.terkirim_pada is not null
          and kk.status = 'terbit'
          and j.komunitas_id in (
            select k.komunitas_id from public.keanggotaan k
            where k.orang_id = v_orang and k.aktif
          )
        order by kk.id, j.terkirim_pada desc
      ) dedup
      order by dedup.terkirim_pada desc
      limit 6
    ) y
  ));
end;
$$;
revoke all on function public.trivia_tautan_lihat(text) from public;
grant execute on function public.trivia_tautan_lihat(text) to anon, authenticated;

-- Simpan jawaban trivia dari halaman web, berbentuk SAMA seperti processTrivia (penghubung 8773):
--   activity = jawaban; impact = judul + "Renungkan: ..."; status = 'review'; source = 'web';
--   jenis = 'trivia'; model = 'trivia-web' (penghubung memakai 'trivia-wa').
-- Batas 10 kiriman/jam per orang; jejak disimpan tanpa isi jawaban di trivia_jawaban.
create or replace function public.trivia_tautan_jawab(p_token text, p_kartu uuid, p_jawaban text)
returns jsonb language plpgsql volatile security definer
set search_path = pg_catalog, extensions, public as $$
declare
  v_orang uuid;
  v_kartu record;
  v_jumlah int;
  v_report_id text;
  v_nama text := '';
begin
  select t.orang_id into v_orang
  from public.tautan_pribadi t
  where t.token_hash = encode(digest(p_token, 'sha256'), 'hex')
    and t.dicabut_pada is null
    and t.kedaluwarsa > now();
  if v_orang is null then
    return jsonb_build_object('status', 'tidak berlaku');
  end if;

  if p_jawaban is null or length(p_jawaban) < 1 or length(p_jawaban) > 2000 then
    return jsonb_build_object('status', 'jawaban tidak sah');
  end if;

  -- Kartu harus sudah terkirim ke komunitas orang itu, dan kartunya masih 'terbit'.
  select kk.id, kk.judul, kk.ayat_teks, kk.isi, kk.renungkan
  into v_kartu
  from public.jadwal_kirim j
  join public.trivia_kartu kk on kk.id = j.kartu_id
  where j.kartu_id = p_kartu
    and j.status = 'terkirim'
    and kk.status = 'terbit'
    and j.komunitas_id in (
      select k.komunitas_id from public.keanggotaan k
      where k.orang_id = v_orang and k.aktif
    )
  limit 1;
  if v_kartu.id is null then
    return jsonb_build_object('status', 'kartu tidak berlaku');
  end if;

  select count(*) into v_jumlah
  from public.trivia_jawaban
  where orang_id = v_orang and dibuat > now() - interval '1 hour';
  if v_jumlah >= 10 then
    return jsonb_build_object('status', 'terlalu banyak');
  end if;

  select coalesce(o.nama_tampil, '') into v_nama from public.orang o where o.id = v_orang;

  v_report_id := 'trivia-web:' || v_orang::text || ':' || p_kartu::text;

  insert into public.yspi_reports
    (id, name, phone, school, region, date, activity, impact, challenge, raw, source, status, model, created_at, updated_at, jenis)
  values (
    v_report_id,
    v_nama,
    '', '', '',
    (now() at time zone 'Asia/Jakarta')::date,
    p_jawaban,
    case when coalesce(v_kartu.renungkan, '') = '' then v_kartu.judul
         else v_kartu.judul || E'\nRenungkan: ' || v_kartu.renungkan end,
    '',
    left((p_jawaban || E'\n\n--- trivia yang dijawab ---\n' || v_kartu.judul
          || E'\n' || coalesce(v_kartu.ayat_teks, '')
          || E'\n' || coalesce(v_kartu.isi, '')
          || E'\nRenungkan: ' || coalesce(v_kartu.renungkan, '')), 16000),
    'web', 'review', 'trivia-web', now(), now(), 'trivia'
  )
  on conflict (id) do update
    set activity = excluded.activity, raw = excluded.raw, updated_at = now();

  insert into public.trivia_jawaban (orang_id, kartu_id) values (v_orang, p_kartu);

  return jsonb_build_object('status', 'terkirim');
end;
$$;
revoke all on function public.trivia_tautan_jawab(text, uuid, text) from public;
grant execute on function public.trivia_tautan_jawab(text, uuid, text) to anon, authenticated;

-- Klaim kiriman secara ATOMIK untuk pengirim ritme (service_role): 'terjadwal' atau 'gagal'
-- (dicoba<3) → 'mengirim' + dicoba+1, dalam SATU pernyataan supaya dua proses tidak mengirim
-- dua kali. Mengembalikan true bila baris ini yang memenangkan klaim.
create or replace function public.trivia_klaim_kirim(p_id uuid)
returns boolean language sql volatile security definer
set search_path = pg_catalog, extensions, public as $$
  with u as (
    update public.jadwal_kirim
    set status = 'mengirim', dicoba = dicoba + 1
    where id = p_id and (status = 'terjadwal' or (status = 'gagal' and dicoba < 3))
    returning id
  ) select exists(select 1 from u);
$$;
-- Supabase memberi EXECUTE langsung ke anon & authenticated untuk fungsi baru di public
-- (default privileges), jadi mencabut dari public saja TIDAK cukup (ditemukan Claude saat
-- migrasi produksi 19 Des 2026; produksi sudah dicabut dengan perintah yang sama).
revoke all on function public.trivia_klaim_kirim(uuid) from public, anon, authenticated;
grant execute on function public.trivia_klaim_kirim(uuid) to service_role;

commit;
