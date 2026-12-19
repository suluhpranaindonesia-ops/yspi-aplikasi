-- Tahap 4. Jalankan sesudah 011. Pengirim dan klaim atomik tetap milik 011.
begin;

create table if not exists public.materi (
  id uuid primary key default gen_random_uuid(),
  kode text not null unique check (kode ~ '^[A-Za-z0-9_-]{1,60}$'),
  kelompok text not null check (kelompok in ('guru-pak','ht-pouk','bimbel-paud')),
  bab integer not null check (bab between 1 and 9999),
  judul text not null check (length(btrim(judul)) between 1 and 200),
  ringkas text not null default '' check (length(ringkas) <= 800),
  isi text not null default '' check (length(isi) <= 30000),
  tautan_berkas text check (length(tautan_berkas) <= 2048 and tautan_berkas ~ '^https://(drive|docs)\.google\.com/[^[:space:]]+$'),
  status text not null default 'draf' check (status in ('draf','terbit')),
  sumber_baris integer check (sumber_baris >= 2),
  dibuat timestamptz not null default now(),
  diubah timestamptz not null default now()
);

create table if not exists public.tugas (
  id uuid primary key default gen_random_uuid(),
  materi_id uuid not null references public.materi(id),
  urutan integer not null check (urutan > 0),
  pertanyaan text not null check (length(btrim(pertanyaan)) between 1 and 2000),
  aktif boolean not null default true
);
create unique index if not exists tugas_slot_aktif on public.tugas(materi_id, urutan) where aktif;
create index if not exists tugas_materi_idx on public.tugas(materi_id);

create table if not exists public.jawaban_tugas (
  id uuid primary key default gen_random_uuid(),
  tugas_id uuid not null references public.tugas(id),
  orang_id uuid not null references public.orang(id),
  jawaban text not null check (length(jawaban) between 1 and 2000 and jawaban ~ '[^[:space:]]'),
  dibuat timestamptz not null default now(),
  diubah timestamptz not null default now(),
  unique (tugas_id, orang_id)
);
-- Satu baris per orang, hanya waktu kiriman dalam jendela berjalan (termasuk revisi).
create table if not exists public.batas_jawaban_tugas (
  orang_id uuid primary key references public.orang(id) on delete cascade,
  waktu timestamptz[] not null default '{}'
);

alter table public.jadwal_kirim
  add column if not exists materi_id uuid references public.materi(id),
  alter column kartu_id drop not null,
  drop constraint if exists jadwal_tepat_satu;
alter table public.jadwal_kirim add constraint jadwal_tepat_satu check (num_nonnulls(kartu_id,materi_id)=1);
create unique index if not exists jadwal_materi_komunitas on public.jadwal_kirim(materi_id,komunitas_id);
-- Dua admin tidak bisa mengisi tanggal yang sama. Trivia tidak memakai slot ini.
create unique index if not exists jadwal_slot_materi on public.jadwal_kirim
  (komunitas_id, ((waktu at time zone 'Asia/Jakarta')::date)) where materi_id is not null;

alter table public.materi enable row level security;
alter table public.tugas enable row level security;
alter table public.jawaban_tugas enable row level security;
alter table public.batas_jawaban_tugas enable row level security;
revoke all on public.materi, public.tugas, public.jawaban_tugas, public.batas_jawaban_tugas
  from public, anon, authenticated, service_role;
grant select on public.materi, public.tugas, public.jawaban_tugas to authenticated;
grant select, insert, update on public.materi, public.tugas to service_role;
drop policy if exists materi_read on public.materi;
create policy materi_read on public.materi for select to authenticated using (public.yspi_010_adalah_pengurus());
drop policy if exists tugas_read on public.tugas;
create policy tugas_read on public.tugas for select to authenticated using (public.yspi_010_adalah_pengurus());
drop policy if exists jawaban_read on public.jawaban_tugas;
create policy jawaban_read on public.jawaban_tugas for select to authenticated using (public.yspi_010_adalah_pengurus());

-- Perketat INSERT klien. Service role tetap dapat memuat riwayat.
drop policy if exists jadwal_kirim_insert on public.jadwal_kirim;
create policy jadwal_kirim_insert on public.jadwal_kirim for insert to authenticated with check (
  public.yspi_010_adalah_admin() and status='ditahan' and dicoba=0 and terkirim_pada is null
  and (materi_id is null or (
    extract(isodow from waktu at time zone 'Asia/Jakarta') in (1,3,5)
    and exists (select from public.materi m join public.komunitas k on k.kelompok=m.kelompok
      where m.id=materi_id and m.status='terbit' and k.id=komunitas_id and k.aktif)
  ))
);
-- Klien hanya boleh membalik persetujuan jadwal yang belum diklaim.
revoke update on public.jadwal_kirim from authenticated;
grant update(status) on public.jadwal_kirim to authenticated;
drop policy if exists jadwal_kirim_update on public.jadwal_kirim;
create policy jadwal_kirim_update on public.jadwal_kirim for update to authenticated
  using (public.yspi_010_adalah_admin() and status in ('ditahan','terjadwal'))
  with check (public.yspi_010_adalah_admin() and status in ('ditahan','terjadwal') and
   (status='ditahan' or materi_id is null or exists (
     select from public.materi m join public.komunitas k on k.kelompok=m.kelompok
     where m.id=materi_id and m.status='terbit' and k.id=komunitas_id and k.aktif)));

-- Satu tempat untuk label peserta dan jam bawaan WIB. Tanpa data peserta.
create or replace function public.materi_setelan() returns jsonb language sql stable
set search_path = pg_catalog, extensions, public as $$
  select jsonb_build_object('label','Latihan','jam','07:00');
$$;
revoke all on function public.materi_setelan() from public, anon, authenticated, service_role;
grant execute on function public.materi_setelan() to authenticated, service_role;

-- Satu transaksi untuk satu indeks. Cermin mengikutsertakan kode baris rusak dalam
-- p_ada agar salah ketik pada kolom lain tidak menarik materi yang masih ada.
create or replace function public.materi_cermin(p_baris jsonb, p_ada text[])
returns integer language plpgsql volatile security invoker
set search_path = pg_catalog, extensions, public as $$
declare
  r record;
  mid uuid;
  n integer;
begin
  if p_baris is null or jsonb_array_length(p_baris)=0 or coalesce(cardinality(p_ada),0)=0 then
    raise exception 'Indeks kosong';
  end if;
  lock table public.materi in share row exclusive mode;
  for r in select * from jsonb_to_recordset(p_baris) as x(kode text, kelompok text, bab integer,
      judul text, ringkas text, isi text, tautan_berkas text, status text, sumber_baris integer, soal jsonb)
  loop
    if not (r.kode=any(p_ada)) then raise exception 'Indeks tidak konsisten'; end if;
    insert into public.materi(kode,kelompok,bab,judul,ringkas,isi,tautan_berkas,status,sumber_baris)
      values(r.kode,r.kelompok,r.bab,r.judul,r.ringkas,r.isi,r.tautan_berkas,r.status,r.sumber_baris)
      on conflict(kode) do update set kelompok=excluded.kelompok, bab=excluded.bab, judul=excluded.judul,
        ringkas=excluded.ringkas, isi=excluded.isi, tautan_berkas=excluded.tautan_berkas,
        status=excluded.status, sumber_baris=excluded.sumber_baris, diubah=now()
      returning id into mid;
    -- Pertanyaan diganti/dihapus: arsipkan bersama jawaban lama, jangan pindah konteks jawaban.
    update public.tugas t set aktif=false where t.materi_id=mid and t.aktif and not exists (
      select from jsonb_to_recordset(r.soal) as q(urutan integer,pertanyaan text)
      where q.urutan=t.urutan and q.pertanyaan=t.pertanyaan);
    insert into public.tugas(materi_id,urutan,pertanyaan)
      select mid,q.urutan,q.pertanyaan from jsonb_to_recordset(r.soal) as q(urutan integer,pertanyaan text)
      on conflict(materi_id,urutan) where aktif do nothing;
  end loop;
  update public.materi set status='draf',diubah=now() where status='terbit' and not (kode=any(p_ada));
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.materi_cermin(jsonb,text[]) from public, anon, authenticated, service_role;
grant execute on function public.materi_cermin(jsonb,text[]) to service_role;

create or replace function public.materi_tautan_lihat(p_token text)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, extensions, public as $$
declare v_orang uuid;
begin
  select orang_id into v_orang from public.tautan_pribadi
    where token_hash=encode(digest(p_token,'sha256'),'hex') and dicabut_pada is null and kedaluwarsa>now();
  if v_orang is null then
    return jsonb_build_object('status','tidak berlaku','materi','[]'::jsonb);
  end if;
  return jsonb_build_object('status','berlaku','label',public.materi_setelan()->>'label','materi',(
    with terbaru as (
      select m.id, max(j.terkirim_pada) as dikirim
      from public.jadwal_kirim j
      join public.keanggotaan a on a.komunitas_id=j.komunitas_id and a.orang_id=v_orang and a.aktif
      join public.komunitas k on k.id=j.komunitas_id
      join public.materi m on m.id=j.materi_id and m.kelompok=k.kelompok and m.status='terbit'
      where j.status='terkirim' and j.terkirim_pada is not null
      group by m.id order by dikirim desc,m.id limit 20
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',m.id,'bab',m.bab,'judul',m.judul,'isi',m.isi,'tautan_berkas',m.tautan_berkas,
      'soal',(select coalesce(jsonb_agg(jsonb_build_object(
         'id',t.id,'pertanyaan',t.pertanyaan,'jawaban',j.jawaban) order by t.urutan),'[]'::jsonb)
         from public.tugas t left join public.jawaban_tugas j on j.tugas_id=t.id and j.orang_id=v_orang
         where t.materi_id=m.id and t.aktif)
    ) order by b.dikirim desc,m.id),'[]'::jsonb)
    from terbaru b join public.materi m on m.id=b.id
  ));
end;
$$;
revoke all on function public.materi_tautan_lihat(text) from public, anon, authenticated, service_role;
grant execute on function public.materi_tautan_lihat(text) to anon, authenticated;

create or replace function public.materi_tautan_jawab(p_token text,p_tugas uuid,p_jawaban text)
returns jsonb language plpgsql volatile security definer
set search_path = pg_catalog, extensions, public as $$
declare v_orang uuid; jejak timestamptz[];
begin
  select orang_id into v_orang from public.tautan_pribadi
    where token_hash=encode(digest(p_token,'sha256'),'hex') and dicabut_pada is null and kedaluwarsa>now();
  if v_orang is null then return jsonb_build_object('status','tidak berlaku'); end if;
  if p_jawaban is null or length(p_jawaban) not between 1 and 2000 or p_jawaban !~ '[^[:space:]]' then
    return jsonb_build_object('status','jawaban tidak sah');
  end if;
  if not exists (
    select from public.tugas t
    join public.materi m on m.id=t.materi_id and m.status='terbit'
    join public.jadwal_kirim j on j.materi_id=m.id and j.status='terkirim' and j.terkirim_pada is not null
    join public.komunitas k on k.id=j.komunitas_id and k.kelompok=m.kelompok
    join public.keanggotaan a on a.komunitas_id=k.id and a.orang_id=v_orang and a.aktif
    where t.id=p_tugas and t.aktif
  ) then return jsonb_build_object('status','pertanyaan tidak berlaku'); end if;

  insert into public.batas_jawaban_tugas(orang_id) values(v_orang) on conflict do nothing;
  select waktu into jejak from public.batas_jawaban_tugas where orang_id=v_orang for update;
  jejak := array(select x from unnest(jejak) x where x > now()-interval '1 hour');
  if cardinality(jejak)>=20 then return jsonb_build_object('status','terlalu banyak'); end if;
  update public.batas_jawaban_tugas set waktu=array_append(jejak,now()) where orang_id=v_orang;
  insert into public.jawaban_tugas(tugas_id,orang_id,jawaban) values(p_tugas,v_orang,p_jawaban)
    on conflict(tugas_id,orang_id) do update set jawaban=excluded.jawaban,diubah=now();
  return jsonb_build_object('status','tersimpan');
end;
$$;
revoke all on function public.materi_tautan_jawab(text,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.materi_tautan_jawab(text,uuid,text) to anon, authenticated;

commit;
