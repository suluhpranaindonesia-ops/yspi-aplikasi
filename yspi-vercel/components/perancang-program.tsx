"use client";
import { useState } from 'react';
import { CalendarPlus, RefreshCw } from 'lucide-react';
import { authenticatedFetch } from '@/lib/supabase-client';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { profesi, useBank, type Materi } from './bank-materi';

type Program = {
  komunitas:{id:string; kode:string; nama:string; kelompok:Materi['kelompok']}[];
  materi:Materi[];
  jadwal:{materi_id:string; komunitas_id:string; waktu:string; status:string}[];
  jam:string;
};
type Pilihan = {materi_id:string; jam:string};
const hariMs=86400000;
const wib=(ms:number)=>new Date(ms+7*3600000).toISOString();
const tanggal=(ms:number)=>new Date(ms).toISOString().slice(0,10);
function awalPekan(tgl:string){
  const d=new Date(tgl+'T00:00Z');
  return tanggal(+d-((d.getUTCDay()+6)%7)*hariMs);
}
const namaHari=['Senin','Rabu','Jumat'];
const judul=(m:Materi)=>'Bab '+m.bab+' · '+m.judul+' ('+m.kode+')';

export function PerancangProgram({role,kode}:{role:string;kode:string}){
  const {data,pesan,muat}=useBank<Program>('/api/perancang');
  const [kom,setKom]=useState('');
  const [senin,setSenin]=useState(()=>awalPekan(wib(Date.now()).slice(0,10)));
  const [pilih,setPilih]=useState<Record<number,Pilihan>>({});
  const [sibuk,setSibuk]=useState(false);
  const [galat,setGalat]=useState('');
  const [info,setInfo]=useState('');
  if(!data||pesan)return pesan;
  const grup=data.komunitas.find(k=>k.id===kom) || data.komunitas.find(k=>k.kode===kode) || data.komunitas[0];
  if(!grup)return <p role="status">Belum ada komunitas aktif.</p>;
  const admin=role==='admin';
  const bank=data.materi.filter(m=>m.kelompok===grup.kelompok&&m.status==='terbit');
  const riwayat=data.jadwal.filter(j=>j.komunitas_id===grup.id);
  const slot=Object.entries(pilih).filter(([,p])=>p.materi_id).map(([h,p])=>({...p,hari:Number(h)}));
  const reset=()=>{setPilih({});setGalat('');setInfo('');};
  async function terbitkan(e:React.FormEvent){
    e.preventDefault();
    if(sibuk||!slot.length||!admin)return;
    setSibuk(true);setGalat('');setInfo('');
    try{
      const r=await authenticatedFetch('/api/perancang',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({komunitas_id:grup.id,senin,slot})});
      const hasil=await r.json();
      if(!r.ok){setGalat(hasil.error||'Jadwal belum tersimpan.');return;}
      setInfo(hasil.jumlah+' jadwal ditahan. Setujui di Jadwal kirim sebelum waktu pengiriman.');
      setPilih({});muat();
    }catch{setGalat('Status belum diketahui. Perbarui jadwal sebelum mencoba lagi.');}
    finally{setSibuk(false);}
  }
  return <form className="jadwal-space lms" onSubmit={terbitkan}>
    <div className="bank-alat">
      <label>Komunitas program
        <NativeSelect disabled={sibuk} value={grup.id} onChange={e=>{reset();setKom(e.target.value);}}>
          {data.komunitas.map(k=><NativeSelectOption key={k.id} value={k.id}>{k.nama}</NativeSelectOption>)}
        </NativeSelect>
      </label>
      <label>Awal pekan (Senin)
        <input type="date" required value={senin} disabled={sibuk} onChange={e=>{if(e.target.value){reset();setSenin(awalPekan(e.target.value));}}}/>
      </label>
      <button type="button" className="secondary" disabled={sibuk} onClick={()=>{reset();muat();}}><RefreshCw size={16}/>Perbarui</button>
    </div>
    <section className="panel pekan">
      <div className="panel-heading"><div><h2>{grup.nama} · {profesi[grup.kelompok]}</h2>
        <p>{admin?'Pilih materi untuk satu atau beberapa hari. Jadwal menunggu persetujuan admin.':'Hanya admin yang dapat menyusun dan menyetujui jadwal.'}</p>
        {!bank.length&&<p>Belum ada materi terbit untuk kelompok ini.</p>}
      </div></div>
      {namaHari.map((nama,i)=>{
        const hari=i*2, tgl=tanggal(Date.parse(senin)+hari*hariMs);
        const ada=riwayat.find(j=>wib(Date.parse(j.waktu)).startsWith(tgl));
        const m=data.materi.find(x=>x.id===ada?.materi_id);
        const p=pilih[hari]||{materi_id:'',jam:data.jam};
        const ubah=(nilai:Partial<Pilihan>)=>{setPilih({...pilih,[hari]:{...p,...nilai}});setGalat('');setInfo('');};
        const lewat=tgl<wib(Date.now()).slice(0,10);
        return <div className="pekan-hari" key={hari}>
          <h3>{nama}<small>{new Date(tgl).toLocaleDateString('id-ID',{timeZone:'Asia/Jakarta',day:'numeric',month:'short',year:'numeric'})}</small></h3>
          {ada?<><div>{m?judul(m):'Materi tidak tersedia'} <span className="badge">{ada.status}</span></div><strong>{wib(Date.parse(ada.waktu)).slice(11,16)} WIB</strong></>
          :!admin||lewat?<span>Belum dijadwalkan{lewat?' · tanggal sudah lewat':''}</span>
          :<>
            <label>Materi {nama}
              <NativeSelect value={p.materi_id} disabled={sibuk||!bank.length} onChange={e=>ubah({materi_id:e.target.value})}>
                <NativeSelectOption value="">Tanpa kiriman</NativeSelectOption>
                {bank.map(x=>{
                  const lalu=riwayat.some(j=>j.materi_id===x.id);
                  const dipilih=slot.some(s=>s.hari!==hari&&s.materi_id===x.id);
                  return <NativeSelectOption key={x.id} value={x.id} disabled={lalu||dipilih}>{judul(x)}{lalu?' · Sudah dijadwalkan':dipilih?' · Sudah dipilih':''}</NativeSelectOption>;
                })}
              </NativeSelect>
            </label>
            <label>Jam {nama} (WIB)<input type="time" disabled={sibuk} required={!!p.materi_id} value={p.jam} onChange={e=>ubah({jam:e.target.value})}/></label>
          </>}
        </div>;
      })}
    </section>
    {galat&&<p className="error" role="alert">{galat}</p>}
    {info&&<p className="trivia-sudah" role="status">{info}</p>}
    {admin&&<div className="jadwal-baris-aksi"><button className="primary" disabled={sibuk||!slot.length}><CalendarPlus size={16}/>{sibuk?'Menyimpan…':'Terbitkan'}</button></div>}
  </form>;
}
