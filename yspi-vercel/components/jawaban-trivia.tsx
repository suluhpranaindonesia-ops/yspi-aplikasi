"use client";
// Jawaban trivia renungan (30 Nov 2026): guru membalas pesan trivia di grup atau chat pribadi Cila.
// Disimpan di yspi_reports jenis='trivia': impact = judul trivia + pertanyaan Renungkan, activity = jawaban guru.
import {Lightbulb} from 'lucide-react';

type Jawaban={id:string;name:string;school:string;region:string;date:string;activity:string;impact:string;status:string;created_at:string};

export function JawabanTrivia({items,loading,query,onOpen}:{items:Jawaban[];loading:boolean;query:string;onOpen:(r:any)=>void}){
 // Kelompokkan per trivia (baris pertama impact = judul). Trivia terbaru di atas.
 const grup=new Map<string,{judul:string;tanya:string;jawaban:Jawaban[]}>();
 for(const r of items){
  const [judul,...sisa]=String(r.impact||'').split('\n');
  const kunci=judul||'Trivia tanpa judul';
  if(!grup.has(kunci))grup.set(kunci,{judul:kunci,tanya:sisa.join(' ').replace(/^Renungkan:\s*/,''),jawaban:[]});
  grup.get(kunci)!.jawaban.push(r);
 }
 const penjawab=new Set(items.map(r=>r.name||r.id)).size;
 return <>
  <section className="panel compact jejak-intro"><div><h2>Jawaban <em>trivia renungan</em></h2><p className="muted">Guru cukup membalas (reply) pesan trivia dari Cila di grup atau chat pribadi, boleh diketik atau lewat voice note. Bisa juga diawali #trivia atau "Cila, jawaban trivia: ...". Nama dan sekolah diambil dari perkenalan guru.</p></div><div className="message-sample"><pre>{`${items.length} jawaban · ${penjawab} guru · ${grup.size} trivia`}</pre></div></section>
  {grup.size?[...grup.values()].map(g=><section className="panel" key={g.judul}>
   <div className="panel-heading"><div><h2>{g.judul}</h2>{g.tanya&&<p>{g.tanya}</p>}</div><small>{g.jawaban.length} jawaban</small></div>
   <div className="cards-grid">{g.jawaban.map(r=><button className="panel jejak-card" key={r.id} onClick={()=>onOpen(r)}><div className="jejak-body"><h2>{r.name||'Nama belum disebutkan'}</h2><small>{[r.school,r.region,r.date].filter(Boolean).join(' · ')||'—'}{r.status==='review'?' · belum dibaca':''}</small><p>{r.activity||'—'}</p></div></button>)}</div>
  </section>):<section className="panel"><div className="empty"><Lightbulb size={30}/><h3>{loading?'Memuat jawaban…':'Belum ada jawaban trivia'}</h3><p>{query?'Coba kata pencarian lain.':'Balasan guru atas pesan trivia akan tampil di sini.'}</p></div></section>}
 </>;
}
