-- Apply after 008. Jawaban trivia renungan (30 Nov 2026): guru membalas pesan trivia di grup
-- atau chat pribadi Cila; jawabannya disimpan di tabel cerita yang sama dengan jenis 'trivia'
-- (activity = jawaban guru, impact = judul trivia + pertanyaan Renungkan). Additive only:
-- baris lama tidak berubah, hanya daftar jenis yang diizinkan bertambah.
begin;
do $$
declare c text;
begin
  for c in select con.conname from pg_constraint con
    join pg_attribute att on att.attrelid=con.conrelid and att.attnum=any(con.conkey)
    where con.conrelid='public.yspi_reports'::regclass and con.contype='c' and att.attname='jenis'
  loop execute format('alter table public.yspi_reports drop constraint %I', c); end loop;
end $$;
alter table public.yspi_reports add constraint yspi_reports_jenis_check check(jenis in ('cerita','jejak','trivia'));
commit;
