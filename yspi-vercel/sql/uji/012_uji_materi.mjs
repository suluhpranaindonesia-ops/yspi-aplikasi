import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const db = new PGlite({ extensions: { pgcrypto } });
const sql = name => readFileSync(new URL('../migrasi/' + name + '.sql', import.meta.url), 'utf8');
const exec = s => db.exec(s);
const nilai = async (s, params=[]) => Object.values((await db.query(s, params)).rows[0])[0];
const tolak = (s,code='42501') => assert.rejects(db.query(s), e=>e.code===code);
const peran = (role,sub='') => exec(`reset role;set role ${role};set request.jwt.claim.sub='${sub}'`);
const admin=crypto.randomUUID(), pengurus=crypto.randomUUID(), luar=crypto.randomUUID();
try {
  await exec(`
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    create table public.yspi_members(user_id uuid primary key, role text, active bool default true);
    insert into public.yspi_members(user_id,role) values ('${admin}','admin'),('${pengurus}','pengurus');
    create table public.yspi_reports(id text primary key,source text check(source in ('manual','whatsapp','test')));
  `);
  await exec(sql('010_orang_komunitas'));
  await exec(sql('011_trivia'));
  const [a,b,h] = await Promise.all(['A','B','C'].map((kode,i)=>nilai(`insert into komunitas(kode,nama,kelompok) values('${kode}','Uji ${kode}','${i===2?'ht-pouk':'guru-pak'}') returning id`)));
  const kartu=await nilai("insert into trivia_kartu(kode,judul) values('T','Uji') returning id");
  await exec(`insert into jadwal_kirim(kartu_id,komunitas_id,waktu) values('${kartu}','${a}',now())`);
  await exec(sql('012_materi'));
  await exec(sql('012_materi'));
  assert.equal(await nilai('select kartu_id from jadwal_kirim'),kartu);
  console.log('PASS 010, 011, 012 dua kali, jadwal trivia lama utuh');
  for(const [fn,roles] of Object.entries({
    'materi_tautan_lihat(text)':['anon','authenticated'],
    'materi_tautan_jawab(text,uuid,text)':['anon','authenticated'],
    'materi_setelan()':['authenticated','service_role'],
    'materi_cermin(jsonb,text[])':['service_role'],
    'trivia_klaim_kirim(uuid)':['service_role']
  })){
    for(const r of ['anon','authenticated','service_role']){
      assert.equal(await nilai(`select has_function_privilege('${r}','public.${fn}','execute')`),roles.includes(r));
    }
    console.log('PASS EXECUTE',fn,roles.join('+'));
  }
  const o=await nilai('insert into orang default values returning id');
  const o2=await nilai('insert into orang default values returning id');
  await exec(`
    insert into keanggotaan(orang_id,komunitas_id,peran,aktif)
      values('${o}','${a}','peserta',true),('${o}','${b}','peserta',false),('${o2}','${a}','peserta',true);
    insert into tautan_pribadi(orang_id,token_hash,kedaluwarsa,dicabut_pada)
      select case when t='dua' then '${o2}' else '${o}' end::uuid,encode(digest(t,'sha256'),'hex'),
        now()+case when t='lama' then interval '-1 day' else interval '1 day' end,
        case when t='cabut' then now() end from unnest(array['satu','dua','lama','cabut','lain']) t;
  `);
  const indeks=Array.from({length:6},(_,i)=>({kode:'B'+i,kelompok:'guru-pak',bab:i+1,judul:'Bab uji',ringkas:'',isi:'Teks uji',status:i===1?'draf':'terbit',sumber_baris:i+2,soal:[{urutan:1,pertanyaan:'Contoh?'}]}));
  const cermin=rows=>nilai('select materi_cermin($1,$2)',[JSON.stringify(rows),rows.map(x=>x.kode)]);
  await peran('service_role');
  await cermin(indeks);
  await cermin(indeks);
  const rusak=structuredClone(indeks);
  rusak[0].judul='Tidak boleh tertulis';
  rusak[1].bab=-1;
  await assert.rejects(cermin(rusak),e=>e.code==='23514');
  assert.equal(await nilai("select judul from materi where kode='B0'"),'Bab uji');
  console.log('PASS satu baris gagal, transaksi cermin dibatalkan seluruhnya');
  const rows=(await db.query('select m.id,t.id as q from materi m join tugas t on t.materi_id=m.id order by m.bab')).rows;
  assert.equal(rows.length,6);
  const [m,d,l,u,v,w]=rows;
  const buat=(id,k,waktu,kartuId='null')=>`insert into jadwal_kirim(materi_id,komunitas_id,waktu,kartu_id) values(${id?"'"+id+"'":'null'},'${k}','${waktu} 07:00+07',${kartuId})`;
  await tolak(buat(null,a,'2027-01-04'),'23514');
  await tolak(buat(m.id,a,'2027-01-04',"'"+kartu+"'"),'23514');
  await exec([buat(m.id,a,'2027-01-04'),buat(d.id,a,'2027-01-06'),buat(l.id,b,'2027-01-04')].join(';'));
  await exec("update jadwal_kirim set status='terkirim',terkirim_pada=now() where materi_id is not null");
  await tolak(buat(m.id,a,'2027-01-08'),'23505');
  await tolak(buat(v.id,a,'2027-01-04'),'23505');
  console.log('PASS tepat satu, unik materi/komunitas dan slot WIB');
  await peran('authenticated',admin);
  await tolak(buat(v.id,h,'2027-01-08'));
  await tolak(buat(d.id,b,'2027-01-08'));
  await tolak(buat(u.id,a,'2027-01-08').replace('waktu,','status,waktu,').replace('2027','terjadwal\',\'2027'));
  assert.equal(await nilai(buat(u.id,a,'2027-01-08')+' returning status'),'ditahan');
  assert.equal(await nilai("update jadwal_kirim set status='terjadwal' where materi_id='"+u.id+"' returning status"),'terjadwal');
  await tolak("update jadwal_kirim set status='terkirim' where materi_id='"+u.id+"'");
  assert.equal(await nilai("update jadwal_kirim set status='ditahan' where materi_id='"+u.id+"' returning status"),'ditahan');
  console.log('PASS admin, kelompok, draf, persetujuan terpisah');
  await peran('service_role');
  const jid=await nilai("update jadwal_kirim set status='terjadwal' where materi_id='"+u.id+"' returning id");
  assert.equal(await nilai('select trivia_klaim_kirim($1)',[jid]),true);
  assert.equal(await nilai('select trivia_klaim_kirim($1)',[jid]),false);
  console.log('PASS klaim materi menang sekali melalui fungsi 011');
  const lihat=(t='satu')=>nilai('select materi_tautan_lihat($1)',[t]);
  const jawab=async (q=m.q,isi='uji',t='satu')=>(await nilai('select materi_tautan_jawab($1,$2,$3)',[t,q,isi])).status;
  await peran('anon');
  for(const t of ['salah','lama','cabut']){
    assert.deepEqual(await lihat(t),{status:'tidak berlaku',materi:[]});
    assert.equal(await jawab(m.q,'uji',t),'tidak berlaku');
  }
  const hasil=await lihat();
  assert.deepEqual(hasil.materi,[{id:m.id,bab:1,judul:'Bab uji',isi:'Teks uji',tautan_berkas:null,soal:[{id:m.q,pertanyaan:'Contoh?',jawaban:null}]}]);
  for(const x of [d,l,u])assert.equal(await jawab(x.q),'pertanyaan tidak berlaku');
  for(const s of ['',null,'   ','x'.repeat(2001)])assert.equal(await jawab(m.q,s),'jawaban tidak sah');
  console.log('PASS token, tanpa identitas, anggota aktif, isolasi, draf, belum terkirim, validasi');
  assert.equal(await jawab(m.q,'x'.repeat(2000)),'tersimpan');
  for(let i=2;i<=20;i++)assert.equal(await jawab(m.q,String(i)),'tersimpan');
  assert.equal(await jawab(m.q,'21','lain'),'terlalu banyak');
  assert.equal((await lihat()).materi[0].soal[0].jawaban,'20');
  assert.equal((await lihat('dua')).materi[0].soal[0].jawaban,null);
  const tabel=['materi','tugas','jawaban_tugas'];
  for(const t of [...tabel,'batas_jawaban_tugas'])await tolak('select * from '+t);
  await peran('authenticated',luar);
  for(const t of tabel)assert.equal(await nilai('select count(*)::int from '+t),0);
  await peran('authenticated',pengurus);
  for(const t of tabel)assert.ok(await nilai('select count(*)::int from '+t)>0);
  assert.equal(await nilai('select count(*)::int from jawaban_tugas'),1);
  await tolak(buat(v.id,a,'2027-01-11'));
  assert.equal((await db.query("update jadwal_kirim set status='terjadwal'")).affectedRows,0);
  await peran('authenticated',admin);
  for(const t of tabel){
    await tolak('update '+t+' set id=id');
    await tolak('insert into '+t+' default values');
    await tolak('delete from '+t);
  }
  await tolak('select * from batas_jawaban_tugas');
  console.log('PASS anon, non-member, pengurus baca saja, admin dilarang menulis bank/jawaban');
  await exec("reset role;update batas_jawaban_tugas set waktu=array[now()-interval '61 minutes']");
  assert.equal(await jawab(),'tersimpan');
  assert.equal(await nilai('select count(*)::int from yspi_reports'),0);
  console.log('PASS upsert, hanya jawaban sendiri, 20/jam lintas tautan, jendela bergeser, laporan tetap kosong');
  indeks[0].soal[0].pertanyaan='Baru?';
  await peran('service_role');
  assert.equal(await cermin(indeks.slice(0,5)),1);
  assert.equal(await nilai("select status from materi where kode='B5'"),'draf');
  await peran('anon');
  assert.equal(await jawab(),'pertanyaan tidak berlaku');
  assert.equal((await lihat()).materi[0].soal[0].jawaban,null);
  console.log('PASS cermin atomik, arsip pertanyaan lama, hilang jadi draf');
  await exec(`reset role;
    with tambahan as (insert into materi(kode,kelompok,bab,judul,status)
      select 'X'||i,'guru-pak',i,'Uji','terbit' from generate_series(10,32) i returning id,bab)
    insert into jadwal_kirim(materi_id,komunitas_id,waktu,status,terkirim_pada)
      select id,'${a}',date '2028-01-01'+bab,'terkirim',now()+bab*interval '1 day' from tambahan;`);
  assert.deepEqual((await lihat()).materi.map(x=>x.bab),Array.from({length:20},(_,i)=>32-i));
  console.log('PASS 20 terbaru, urutan menurun, tanpa pertanyaan');
} finally { await db.close(); }
