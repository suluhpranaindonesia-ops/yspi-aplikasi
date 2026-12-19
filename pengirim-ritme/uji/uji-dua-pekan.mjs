import assert from 'node:assert/strict';
import { buatRest, jalankan, susunPesanMateri, GalatKirim } from '../kirim.mjs';
const { pesanTrivia, isiTrivia, hasTriviaTag } = await import('file:///C:/Users/suluh/Documents/Codex/2026-09-14/co/outputs/yspi-supabase/aturan.mjs');
const jam=3600000, awal=Date.parse('2027-01-04T07:00:00+07:00');
const komunitas={jid_grup:'uji@g.us',kode:'uji',aktif:true,kelompok:'guru-pak'};
function slot(i,hari=0){
  return {id:'m'+i,komunitas,materi_id:'bab'+i,status:'terjadwal',dicoba:0,waktu:new Date(awal+hari*24*jam).toISOString(),
    materi:{bab:i,judul:'Contoh '+i,ringkas:'Bahan uji',kelompok:'guru-pak',status:'terbit',tugas:[{aktif:i%2===1}]}};
}
// Uji juga adapter REST asli. Semua fetch dicegat, tidak ada layanan luar.
function simulasi(rows){
  const pesan=[],log=[];
  let kini=awal;
  globalThis.fetch=async (url,init)=>{
    const u=new URL(url);
    assert.equal(u.host,'tiruan.invalid');
    const p=u.searchParams;
    if(u.pathname.endsWith('/materi_setelan'))return Response.json({label:'Latihan'});
    if(u.pathname.endsWith('/trivia_klaim_kirim')){
      const j=rows.find(r=>r.id===JSON.parse(init.body).p_id);
      if(!['terjadwal','gagal'].includes(j.status)||j.dicoba>=3)return Response.json(false);
      j.status='mengirim';j.dicoba++;
      return Response.json(true);
    }
    assert.ok(u.pathname.endsWith('/jadwal_kirim'));
    if(init.method==='PATCH'){
      Object.assign(rows.find(r=>'eq.'+r.id===p.get('id')),JSON.parse(init.body));
      return new Response(null,{status:204});
    }
    assert.match(p.get('select'),/materi:materi.*tugas\(aktif\)/);
    assert.equal(Date.parse(p.get('waktu').slice(4)),kini);
    return Response.json(rows.filter(j=>Date.parse(j.waktu)<=kini && ['terjadwal','gagal'].includes(j.status)));
  };
  const rest=buatRest('https://tiruan.invalid','uji');
  return {pesan,log,putar(ms,kirimPesan=async(to,teks)=>pesan.push({to,teks,ms:kini})){
    kini=ms;
    return jalankan({rest,izinGrup:[komunitas.jid_grup],sekarang:()=>kini,kirimPesan,catat:(s,id,k)=>log.push([s,id,k])});
  }};
}
const asli=globalThis.fetch;
try{
  const rows=[0,2,4,7,9,11].map((d,i)=>slot(i+1,d));
  rows.push({...slot(7),status:'ditahan'}, {...slot(8),materi:{...slot(8).materi,status:'draf'}},
    {...slot(9),komunitas:{...komunitas,kelompok:'ht-pouk'}},
    {id:'t',kartu_id:'uji',kartu:{judul:'Contoh',status:'terbit',renungkan:'Contoh?'},komunitas,waktu:rows[2].waktu,status:'terjadwal',dicoba:0});
  const sim=simulasi(rows);
  for(let i=0;i<14*24*12;i++)await sim.putar(awal+i*300000);
  const materi=sim.pesan.filter(p=>!pesanTrivia(p.teks));
  assert.equal(sim.pesan.length,7);
  assert.deepEqual(materi.map(p=>p.ms),rows.slice(0,6).map(r=>Date.parse(r.waktu)));
  assert.equal(sim.pesan.filter(p=>p.ms===materi[2].ms).length,2);
  assert.ok(rows.slice(6,9).every(r=>r.dicoba===0));
  for(const [i,p] of materi.entries()){
    assert.equal(p.to,komunitas.jid_grup);
    assert.match(p.teks,/^\*Materi Pembinaan YSPI\*/);
    assert.ok(p.teks.includes('Bab '+(i+1)+': Contoh'));
    assert.equal(p.teks.includes('Latihan'),i%2===0);
    assert.doesNotMatch(p.teks,/trivia|renungkan|\b(tugas|pr)\b|https?:|\/t\//i);
    // isiTrivia membersihkan jawaban, bukan pengenal kartu.
    assert.equal(isiTrivia(p.teks),p.teks);
    assert.equal(pesanTrivia(isiTrivia(p.teks)),false);
    assert.equal(hasTriviaTag(p.teks),false);
  }
  console.log('PASS 14 hari, 4032 putaran, 6 materi tepat waktu + 1 trivia bersamaan, tanpa duplikat');
  console.log('PASS ditahan, draf, beda kelompok, label bersyarat, pesanTrivia(isiTrivia(teks)) false');
  for(const kata of ['trivia','RENUNGKAN','PR','tugas','https://uji.invalid/t/abc']){
    assert.throws(()=>susunPesanMateri({...slot(2).materi,ringkas:kata}));
  }
  const telat=simulasi([slot(2)]);
  await telat.putar(awal+10*jam);
  assert.equal(telat.pesan.length,1);
  assert.match(telat.log[0][2],/terlambat 600 menit/);
  const j=slot(2), basi=simulasi([j]);
  await basi.putar(awal+25*jam);await basi.putar(awal+26*jam);
  assert.deepEqual([basi.pesan.length,j.status,j.galat,j.dicoba],[0,'gagal','kedaluwarsa',3]);
  console.log('PASS 10 jam menyusul + catatan, 25 jam kedaluwarsa final');
  for(const ulang of [true,false]){
    const r=slot(1),s=simulasi([r]);
    await s.putar(awal,async()=>{throw new GalatKirim('uji',ulang)});
    await s.putar(awal+jam);await s.putar(awal+2*jam);
    assert.equal(s.pesan.length,ulang?1:0);
    assert.equal(r.dicoba,ulang?2:3);
  }
  console.log('PASS galat pasti boleh diulang, galat tak pasti final');
}finally{globalThis.fetch=asli;}
