-- 010_orang_komunitas.sql — fondasi orang & komunitas (Tahap 2, kerangka satu web).
-- Apply after 009. Additive only: tabel BARU, tabel lama TIDAK diubah.
--
-- Tujuan: satu "orang" yang sama (muncul di beberapa grup WhatsApp) menjadi satu baris,
-- anggota grup komunitas menjadi "peserta", anggota grup pengecualian (YSPI team) menjadi
-- "pengurus", dan komunitas jadi acuan penyaring region di web.
--
-- Tabel:
--   komunitas      — 7 baris tetap (Cilacap, Banyumas & Purwokerto, Grup Gabungan, Yogyakarta,
--                    Riau, POUK Sambu / Hamba Tuhan, Bimbel & PAUD).
--   orang          — identitas orang; user_id null sampai orang itu login (Tahap 3).
--   alias_wa       — kunci orang dari Tahap 1 (@lid atau jid nomor). DATA PRIBADI.
--   keanggotaan    — pasangan orang-komunitas-peran.
--   tautan_pribadi — token_hash untuk tautan masuk tanpa email (dipakai Tahap 3; token asli
--                    TIDAK PERNAH disimpan).
--
-- RLS (gaya migrasi 003/008):
--   - anon                          : tidak bisa apa-apa.
--   - authenticated non-member/non-PIC: nol baris di semua tabel.
--   - yspi_members aktif (admin/pengurus): baca komunitas/orang/keanggotaan.
--   - PIC (orang.user_id = auth.uid(), keanggotaan peran 'pic' di komunitas X):
--     hanya melihat komunitas X dan orang/keanggotaan di komunitas X.
--   - alias_wa & tautan_pribadi    : TIDAK terbaca dari klien (hanya service role).
--   - tulis                          : hanya service role (skrip isi awal) atau admin.
--
-- Idempoten: create table if not exists + drop policy if exists + insert on conflict (kode)
-- do nothing. Boleh dijalankan dua kali tanpa galat.

begin;

-- ---------- tabel ----------
create table if not exists public.komunitas (
  id uuid primary key default gen_random_uuid(),
  kode text not null unique check (length(kode) between 1 and 60),
  nama text not null check (length(nama) between 1 and 200),
  kelompok text not null check (kelompok in ('guru-pak','ht-pouk','bimbel-paud')),
  jid_grup text unique,
  pola_wilayah text[] not null default '{}',
  aktif boolean not null default true,
  urutan integer not null default 0
);

create table if not exists public.orang (
  id uuid primary key default gen_random_uuid(),
  nama_tampil text not null default '' check (length(nama_tampil) <= 200),
  user_id uuid unique references auth.users(id),
  dibuat timestamptz not null default now(),
  diubah timestamptz not null default now()
);
create index if not exists orang_user_idx on public.orang(user_id);

create table if not exists public.alias_wa (
  jid text primary key,
  orang_id uuid not null references public.orang(id) on delete cascade
);
create index if not exists alias_wa_orang_idx on public.alias_wa(orang_id);

create table if not exists public.keanggotaan (
  orang_id uuid not null references public.orang(id) on delete cascade,
  komunitas_id uuid not null references public.komunitas(id) on delete cascade,
  peran text not null check (peran in ('peserta','pic','pembimbing','pengurus')),
  sumber text not null default '',
  aktif boolean not null default true,
  dibuat timestamptz not null default now(),
  primary key (orang_id, komunitas_id, peran)
);
create index if not exists keanggotaan_komunitas_idx on public.keanggotaan(komunitas_id);

create table if not exists public.tautan_pribadi (
  id uuid primary key default gen_random_uuid(),
  orang_id uuid not null references public.orang(id) on delete cascade,
  token_hash text not null unique,
  dibuat timestamptz not null default now(),
  kedaluwarsa timestamptz not null default (now() + interval '30 days'),
  dicabut_pada timestamptz
);
create index if not exists tautan_pribadi_orang_idx on public.tautan_pribadi(orang_id);

-- ---------- fungsi bantu (security definer, anti-rekursi) ----------
-- Dibuat SETELAH tabel di atas karena yspi_010_pic_komunitas() merujuk keanggotaan/orang.
create or replace function public.yspi_010_adalah_pengurus()
  returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.yspi_members m where m.user_id = auth.uid() and m.active);
$$;
revoke all on function public.yspi_010_adalah_pengurus() from public;
grant execute on function public.yspi_010_adalah_pengurus() to authenticated;

create or replace function public.yspi_010_adalah_admin()
  returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.yspi_members m where m.user_id = auth.uid() and m.active and m.role = 'admin');
$$;
revoke all on function public.yspi_010_adalah_admin() from public;
grant execute on function public.yspi_010_adalah_admin() to authenticated;

-- Id komunitas tempat user ini PIC aktif. Kosong [] bila bukan PIC.
create or replace function public.yspi_010_pic_komunitas()
  returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(k.komunitas_id), '{}'::uuid[])
  from public.keanggotaan k
  join public.orang o on o.id = k.orang_id
  where o.user_id = auth.uid() and k.peran = 'pic' and k.aktif;
$$;
revoke all on function public.yspi_010_pic_komunitas() from public;
grant execute on function public.yspi_010_pic_komunitas() to authenticated;

-- ---------- RLS ----------
alter table public.komunitas     enable row level security;
alter table public.orang         enable row level security;
alter table public.alias_wa      enable row level security;
alter table public.keanggotaan   enable row level security;
alter table public.tautan_pribadi enable row level security;

revoke all on public.komunitas, public.orang, public.alias_wa, public.keanggotaan, public.tautan_pribadi
  from public, anon, authenticated;

-- Baca: pengurus aktif & PIC (via policy). Tulis: admin (via policy). alias_wa & tautan_pribadi
-- tidak diberi GRANT apa pun ke authenticated — hanya service role.
grant select on public.komunitas, public.orang, public.keanggotaan to authenticated;
grant insert, update, delete on public.komunitas, public.orang, public.keanggotaan to authenticated;
grant all on public.komunitas, public.orang, public.alias_wa, public.keanggotaan, public.tautan_pribadi to service_role;

-- komunitas: pengurus aktif melihat semua; PIC hanya komunitasnya.
drop policy if exists komunitas_read on public.komunitas;
create policy komunitas_read on public.komunitas for select to authenticated
  using (public.yspi_010_adalah_pengurus() or id = any(public.yspi_010_pic_komunitas()));

drop policy if exists komunitas_insert on public.komunitas;
create policy komunitas_insert on public.komunitas for insert to authenticated
  with check (public.yspi_010_adalah_admin());
drop policy if exists komunitas_update on public.komunitas;
create policy komunitas_update on public.komunitas for update to authenticated
  using (public.yspi_010_adalah_admin()) with check (public.yspi_010_adalah_admin());
drop policy if exists komunitas_delete on public.komunitas;
create policy komunitas_delete on public.komunitas for delete to authenticated
  using (public.yspi_010_adalah_admin());

-- orang: pengurus aktif melihat semua; PIC hanya orang di komunitasnya.
drop policy if exists orang_read on public.orang;
create policy orang_read on public.orang for select to authenticated
  using (
    public.yspi_010_adalah_pengurus()
    or id in (select k.orang_id from public.keanggotaan k
              where k.komunitas_id = any(public.yspi_010_pic_komunitas()) and k.aktif)
  );

drop policy if exists orang_insert on public.orang;
create policy orang_insert on public.orang for insert to authenticated
  with check (public.yspi_010_adalah_admin());
drop policy if exists orang_update on public.orang;
create policy orang_update on public.orang for update to authenticated
  using (public.yspi_010_adalah_admin()) with check (public.yspi_010_adalah_admin());
drop policy if exists orang_delete on public.orang;
create policy orang_delete on public.orang for delete to authenticated
  using (public.yspi_010_adalah_admin());

-- keanggotaan: pengurus aktif melihat semua; PIC hanya keanggotaan di komunitasnya.
drop policy if exists keanggotaan_read on public.keanggotaan;
create policy keanggotaan_read on public.keanggotaan for select to authenticated
  using (
    public.yspi_010_adalah_pengurus()
    or komunitas_id = any(public.yspi_010_pic_komunitas())
  );

drop policy if exists keanggotaan_insert on public.keanggotaan;
create policy keanggotaan_insert on public.keanggotaan for insert to authenticated
  with check (public.yspi_010_adalah_admin());
drop policy if exists keanggotaan_update on public.keanggotaan;
create policy keanggotaan_update on public.keanggotaan for update to authenticated
  using (public.yspi_010_adalah_admin()) with check (public.yspi_010_adalah_admin());
drop policy if exists keanggotaan_delete on public.keanggotaan;
create policy keanggotaan_delete on public.keanggotaan for delete to authenticated
  using (public.yspi_010_adalah_admin());

-- alias_wa & tautan_pribadi: TANPA policy = nol baris untuk authenticated mana pun (RLS
-- default deny). Hanya service role (yang MELEWATI RLS) yang bisa membaca/menulis.

-- ---------- isi 7 komunitas (idempoten) ----------
-- jid_grup diambil dari keaktifan\setelan.json (Pantau keaktifan). Grup Gabungan =
-- "Grup Gabungan Guru Pendidikan Agama Kristen" (per keputusan; di data-wa\grup.json jid yang
-- sama tertulis "Grup Gabungan Guru PAK Cilacap, Banyumas Dan Purwokerto").
-- pola_wilayah = perkiraan awal untuk mencocokkan kolom region laporan (tanpa peka huruf besar);
-- Daniel boleh menyesuaikannya setelah melihat nilai region sungguhan.
insert into public.komunitas (id, kode, nama, kelompok, jid_grup, pola_wilayah, aktif, urutan) values
 ('00000000-0000-4000-8000-000000000001', 'cilacap',            'Cilacap',                 'guru-pak',   '120363430131466385@g.us', array['cilacap'],                    true, 1),
 ('00000000-0000-4000-8000-000000000002', 'banyumas-purwokerto','Banyumas & Purwokerto',   'guru-pak',   '120363431668832568@g.us', array['banyumas','purwokerto'],     true, 2),
 ('00000000-0000-4000-8000-000000000003', 'gabungan',           'Grup Gabungan',           'guru-pak',   '120363412006460573@g.us', array['cilacap','banyumas','purwokerto'], true, 3),
 ('00000000-0000-4000-8000-000000000004', 'yogyakarta',         'Yogyakarta',              'guru-pak',   '120363433508439129@g.us', array['yogyakarta','jogja'],         true, 4),
 ('00000000-0000-4000-8000-000000000005', 'riau',               'Riau',                    'guru-pak',   '120363414830573876@g.us', array['riau'],                       true, 5),
 ('00000000-0000-4000-8000-000000000006', 'pouk-sambu',         'POUK Sambu / Hamba Tuhan','ht-pouk',    '120363432755782686@g.us', array['pouk','sambu','hamba tuhan'],  true, 6),
 ('00000000-0000-4000-8000-000000000007', 'bimbel-paud',        'Bimbel & PAUD',           'bimbel-paud','120363414414541023@g.us', array['bimbel','paud'],             true, 7)
on conflict (kode) do nothing;

commit;
