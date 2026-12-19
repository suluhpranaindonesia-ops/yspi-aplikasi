"use client";
import { useEffect, useState } from 'react';
import { BookOpen, ChevronDown, RefreshCw } from 'lucide-react';
import { authenticatedFetch } from '@/lib/supabase-client';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';

export const profesi = {'guru-pak':'Guru PAK','ht-pouk':'HT POUK','bimbel-paud':'Bimbel & PAUD'};
export type Materi = {
  id:string; kode:string; kelompok:keyof typeof profesi; bab:number; judul:string; status:string;
};
type Ringkas = Materi & {pertanyaan:number; jawaban:number};
type Detail = {
  isi:string; tautan_berkas:string|null;
  tugas:{id:string; urutan:number; pertanyaan:string; aktif:boolean}[];
  jawaban:{tugas_id:string; jawaban:string; orang:{nama_tampil:string}|null}[];
};

// Satu permintaan per tampilan. Batalkan permintaan lama saat berpindah.
export function useBank<T>(url:string) {
  const [data,setData]=useState<T>();
  const [error,setError]=useState('');
  const [versi,setVersi]=useState(0);
  useEffect(()=>{
    const ctl=new AbortController();
    setError('');
    authenticatedFetch(url,{signal:ctl.signal}).then(async r=>{
      const hasil=await r.json();
      if(!r.ok)throw Error(hasil.error);
      if(!ctl.signal.aborted)setData(hasil);
    }).catch(()=>{if(!ctl.signal.aborted)setError('Data belum bisa dimuat. Periksa sambungan Anda.');});
    return ()=>ctl.abort();
  },[url,versi]);
  const muat=()=>{setData(undefined);setVersi(v=>v+1);};
  const pesan=error?<div className="error" role="alert">{error} <button className="secondary" onClick={muat}>Coba lagi</button></div>
    :!data?<p role="status">Memuat data…</p>:null;
  return {data,pesan,muat};
}

function IsiMateri({id}:{id:string}) {
  const {data,pesan}=useBank<Detail>('/api/materi/'+id);
  if(!data||pesan)return pesan;
  return <div className="trivia-lama-isi">
    <p className="trivia-isi">{data.isi||'Isi belum tersedia.'}</p>
    {data.tautan_berkas && /^https:\/\/(drive|docs)\.google\.com\//.test(data.tautan_berkas) &&
      <a href={data.tautan_berkas} target="_blank" rel="noreferrer">Buka berkas materi</a>}
    {!data.tugas.some(t=>t.aktif)&&<p>Tanpa pertanyaan aktif.</p>}
    {[...data.tugas].sort((a,b)=>Number(b.aktif)-Number(a.aktif)||a.urutan-b.urutan).map(t=>{
      const daftar=data.jawaban.filter(j=>j.tugas_id===t.id);
      return <div key={t.id} className="bank-soal">
        <h4>{!t.aktif&&<span className="badge">Arsip</span>} {t.urutan}. {t.pertanyaan}</h4>
        {daftar.length===0&&<p>Belum ada jawaban.</p>}
        {daftar.map((j,i)=><blockquote key={i}><strong>{j.orang?.nama_tampil||'Peserta'}</strong><p className="trivia-isi">{j.jawaban}</p></blockquote>)}
      </div>;
    })}
  </div>;
}

export function BankMateri(){
  const {data,pesan,muat}=useBank<{materi:Ringkas[]}>('/api/materi');
  const [filter,setFilter]=useState('');
  const [buka,setBuka]=useState('');
  return <div className="jadwal-space lms">
    <div className="bank-alat">
      <label>Kelompok
        <NativeSelect value={filter} onChange={e=>{setFilter(e.target.value);setBuka('');}}>
          <NativeSelectOption value="">Semua kelompok</NativeSelectOption>
          {Object.entries(profesi).map(([k,v])=><NativeSelectOption key={k} value={k}>{v}</NativeSelectOption>)}
        </NativeSelect>
      </label>
      <button className="secondary" onClick={()=>{setBuka('');muat();}}><RefreshCw size={16}/>Perbarui</button>
    </div>
    {pesan || (data && !data.materi.length ? <div className="panel empty"><BookOpen/><h2>Belum ada materi</h2></div> :
      Object.entries(profesi).map(([k,nama])=>{
        if(filter&&filter!==k)return null;
        const daftar=data?.materi.filter(m=>m.kelompok===k)||[];
        return <section key={k} className="jadwal-grup">
          <h2>{nama}</h2>
          {!daftar.length&&<p>Belum ada materi untuk kelompok ini.</p>}
          {daftar.map(m=><article key={m.id} className="panel">
            <h3><button className="bank-baris" aria-expanded={buka===m.id} aria-controls={'bab-'+m.id} onClick={()=>setBuka(buka===m.id?'':m.id)}>
              <span><strong>Bab {m.bab} · {m.judul}</strong><small>{m.kode} · {m.pertanyaan} pertanyaan aktif · {m.jawaban} jawaban termasuk arsip</small></span>
              <span className={'badge '+(m.status==='terbit'?'green':'amber')}>{m.status==='terbit'?'Terbit':'Draf'}</span>
              <ChevronDown size={18} aria-hidden/>
            </button></h3>
            <div id={'bab-'+m.id} hidden={buka!==m.id}>{buka===m.id&&<IsiMateri id={m.id}/>}</div>
          </article>)}
        </section>;
      }))}
  </div>;
}
