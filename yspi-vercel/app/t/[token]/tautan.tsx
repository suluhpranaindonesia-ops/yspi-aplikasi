"use client";
// Halaman tautan pribadi /t/[token] — kartu renungan tanpa login. Memakai komponen & warna
// yang sudah ada di web ini (panel, badge, brand merah #b8222c). Tidak ada data pribadi lain.
import { useEffect, useState, useCallback } from 'react';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Lightbulb, Send, CheckCircle2, AlertCircle } from 'lucide-react';

type Kartu = {
  id: string; kode: string; judul: string; ayat_rujukan: string; ayat_teks: string;
  isi: string; renungkan: string; terkirim_pada: string; sudah_dijawab: boolean;
};
type HasilLihat = { status: 'berlaku' | 'tidak berlaku'; kartu: Kartu[] };

const CONFIG_TIDAK_SIAP = 'Renungan belum tersedia. Silakan coba lagi nanti.';

type Soal={id:string; pertanyaan:string; jawaban:string|null};
type Kelas={id:string; bab:number; judul:string; isi:string; tautan_berkas:string|null; soal:Soal[]};
type HasilKelas={status:string; label:string; materi:Kelas[]};

function Jawaban({soal,db,token,cabut}:{soal:Soal;db:SupabaseClient;token:string;cabut:()=>void}){
  const [lama,setLama]=useState(soal.jawaban);
  const [isi,setIsi]=useState(lama||'');
  const [edit,setEdit]=useState(lama===null);
  const [sibuk,setSibuk]=useState(false);
  const [galat,setGalat]=useState('');
  const [sukses,setSukses]=useState(false);
  const id='jawaban-'+soal.id;
  async function simpan(e:React.FormEvent){
    e.preventDefault();
    if(!isi.trim()||sibuk)return;
    setSibuk(true);setGalat('');
    try{
      const {data,error}=await db.rpc('materi_tautan_jawab',{p_token:token,p_tugas:soal.id,p_jawaban:isi.trim()});
      if(error)throw error;
      switch(data?.status){
        case 'tersimpan': setLama(isi.trim());setEdit(false);setSukses(true);break;
        case 'tidak berlaku': cabut();break;
        case 'terlalu banyak': setGalat('Terlalu banyak kiriman dalam satu jam. Coba lagi nanti.');break;
        case 'pertanyaan tidak berlaku': setGalat('Pertanyaan sudah berubah. Muat ulang halaman.');break;
        case 'jawaban tidak sah': setGalat('Isi jawaban dengan 1–2000 karakter.');break;
        default: throw Error();
      }
    }catch{setGalat('Jawaban belum bisa disimpan. Periksa sambungan lalu coba lagi.');}
    finally{setSibuk(false);}
  }
  return <form className="trivia-form kelas-soal" onSubmit={simpan}>
    {edit?<><label htmlFor={id}>{soal.pertanyaan}</label>
      <textarea id={id} rows={3} value={isi} disabled={sibuk} required
        aria-describedby={id+'-bantu'} onChange={e=>{setIsi(Array.from(e.target.value).slice(0,2000).join(''));setGalat('');}}/>
      <small id={id+'-bantu'} className="trivia-hitung">{Array.from(isi).length}/2000 karakter</small>
      {galat&&<p role="alert" className="trivia-pesan salah">{galat}</p>}
      <div className="trivia-form-aksi">
        {lama!==null&&<button className="secondary" type="button" disabled={sibuk} onClick={()=>{setEdit(false);setGalat('');}}>Batal</button>}
        <button className="primary" type="submit" disabled={!isi.trim()||sibuk}>{sibuk?'Menyimpan…':lama?'Simpan perubahan':'Simpan jawaban'}</button>
      </div></>:<>
      <strong>{soal.pertanyaan}</strong><p className="trivia-isi">{lama}</p>
      <div className="trivia-sudah" role="status"><CheckCircle2 size={18}/>{sukses?'Jawaban tersimpan':'Sudah dijawab'}</div>
      <div className="trivia-form-aksi"><button type="button" className="secondary" onClick={()=>{setIsi(lama||'');setEdit(true);setSukses(false);}}>Ubah jawaban</button></div>
    </>}
  </form>;
}

export function TriviaTautan({ token }: { token: string }) {
  return <Tautan key={token} token={token}/>;
}

function Tautan({token}:{token:string}){
  const [db,setDb]=useState<SupabaseClient>();
  const [kelas,setKelas]=useState<HasilKelas>();
  const [gagalKelas,setGagalKelas]=useState(false);
  const [keadaan, setKeadaan] = useState<'memuat' | 'tidak-berlaku' | 'kosong' | 'siap' | 'galat'>('memuat');
  const [kartu, setKartu] = useState<Kartu[]>([]);
  const [jawaban, setJawaban] = useState('');
  const [mengirim, setMengirim] = useState(false);
  const [pesan, setPesan] = useState('');
  const [salah, setSalah] = useState(false);

  const muat = useCallback(async (signal:AbortSignal) => {
    setKeadaan('memuat'); setPesan(''); setSalah(false); setGagalKelas(false);
    try {
      const cfg = await fetch('/api/auth-config', { cache:'no-store',signal }).then(r=>r.json());
      if(!cfg.enabled||!cfg.ready||!cfg.url||!cfg.key)throw Error();
      const client=createClient(cfg.url,cfg.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
      const [renungan,bahan]=await Promise.all([
        client.rpc('trivia_tautan_lihat',{p_token:token}).abortSignal(signal),
        client.rpc('materi_tautan_lihat',{p_token:token}).abortSignal(signal)
      ]);
      if(signal.aborted)return;
      const hasil=renungan.data as HasilLihat;
      if(hasil?.status==='tidak berlaku'||bahan.data?.status==='tidak berlaku'){setKeadaan('tidak-berlaku');return;}
      setDb(client);
      if(bahan.error||!Array.isArray(bahan.data?.materi))setGagalKelas(true);
      else setKelas(bahan.data);
      if(renungan.error||!Array.isArray(hasil?.kartu)){
        setKeadaan('galat');setPesan(CONFIG_TIDAK_SIAP);return;
      }
      setKartu(hasil.kartu);setKeadaan(hasil.kartu.length?'siap':'kosong');
    } catch {
      if(signal.aborted)return;
      setKeadaan('galat');setGagalKelas(true);setPesan('Periksa sambungan lalu coba lagi.');
    }
  },[token]);

  useEffect(()=>{const ctl=new AbortController();void muat(ctl.signal);return ()=>ctl.abort();},[muat]);

  async function kirim(e: React.FormEvent) {
    e.preventDefault();
    const isi = jawaban.trim();
    if (!isi || isi.length > 2000 || mengirim) return;
    const terakhir = kartu[0];
    if (!terakhir) return;
    setMengirim(true); setPesan(''); setSalah(false);
    try {
      if(!db)throw Error();
      const { data, error } = await db.rpc('trivia_tautan_jawab', { p_token: token, p_kartu: terakhir.id, p_jawaban: isi });
      if (error) throw error;
      const s = (data as { status?: string })?.status;
      if (s === 'terkirim') { setPesan('Jawaban tersimpan. Terima kasih.'); setSalah(false); setJawaban(''); setKartu([{...terakhir,sudah_dijawab:true},...kartu.slice(1)]); }
      else if (s === 'terlalu banyak') { setPesan('Terlalu banyak kiriman dalam sejam terakhir. Coba lagi nanti.'); setSalah(true); }
      else if (s === 'jawaban tidak sah') { setPesan('Jawaban harus 1–2000 huruf.'); setSalah(true); }
      else if (s === 'kartu tidak berlaku') { setPesan('Kartu ini tidak lagi bisa dijawab.'); setSalah(true); }
      else if(s==='tidak berlaku')setKeadaan('tidak-berlaku');
      else {setPesan('Coba lagi nanti.');setSalah(true);}
    } catch {
      setPesan('Jawaban belum tersimpan. Coba lagi.'); setSalah(true);
    } finally { setMengirim(false); }
  }

  const terakhir = kartu[0];
  const sebelumnya = kartu.slice(1);

  return (
    <main className="trivia-shell" lang="id">
      <header className="trivia-kepala">
        <img src="/logo-yspi.png" alt="Yayasan Suluh Prana Indonesia" className="trivia-logo" />
        <span className="workspace-label">RENUNGAN DAN KELAS YSPI</span>
      </header>
      <nav aria-label="Tautan pribadi"><a href="#renungan">Renungan</a><a href="#kelas">Kelas saya</a></nav>
      <div id="renungan" className="trivia-daftar" aria-live="polite">

      {keadaan === 'memuat' && (
        <section className="panel trivia-panel"><div className="empty"><Lightbulb size={30} /><h3>Memuat renungan…</h3></div></section>
      )}

      {keadaan === 'tidak-berlaku' && (
        <section className="panel trivia-panel"><div className="empty"><AlertCircle size={30} /><h3>Tautan ini tidak berlaku</h3><p>Minta tautan pribadi yang baru dari pengurus YSPI.</p></div></section>
      )}

      {keadaan === 'galat' && (
        <section className="panel trivia-panel"><div className="empty"><AlertCircle size={30} /><h3>{pesan}</h3><button className="secondary" onClick={()=>window.location.reload()}>Muat ulang halaman</button></div></section>
      )}

      {keadaan === 'kosong' && (
        <section className="panel trivia-panel"><div className="empty"><Lightbulb size={30} /><h3>Belum ada renungan</h3><p>Kartu renungan akan tampil di sini setelah dikirim ke komunitas Anda.</p></div></section>
      )}

      {keadaan === 'siap' && terakhir && (
        <>
          <section className="panel trivia-kartu" aria-label="Renungan hari ini">
            <div className="trivia-jenis">Renungan terbaru</div>
            <h1>{terakhir.judul}</h1>
            {terakhir.ayat_rujukan && (
              <p className="trivia-ayat">
                <span className="trivia-ayat-rujukan">{terakhir.ayat_rujukan} (TB 1974)</span>
                {terakhir.ayat_teks && <span className="trivia-ayat-teks">{terakhir.ayat_teks}</span>}
              </p>
            )}
            {terakhir.isi && <p className="trivia-isi">{terakhir.isi}</p>}
            {terakhir.renungkan && <p className="trivia-renungkan"><strong>Renungkan:</strong> {terakhir.renungkan}</p>}

            {terakhir.sudah_dijawab ? (
              <div className="trivia-sudah" role="status"><CheckCircle2 size={18} /> Jawaban Anda sudah tercatat.</div>
            ) : (
              <form className="trivia-form" onSubmit={kirim}>
                <label htmlFor="trivia-jawaban">Jawaban Anda</label>
                <textarea id="trivia-jawaban" rows={4} maxLength={2000} placeholder="Tulis jawaban Anda di sini…"
                  value={jawaban} onChange={(e) => setJawaban(e.target.value)} aria-describedby="trivia-bantuan" />
                <small id="trivia-bantuan" className="trivia-hitung">{jawaban.length}/2000 huruf</small>
                <div className="trivia-form-aksi">
                  <button className="primary" type="submit" disabled={!jawaban.trim() || mengirim}><Send size={16} />{mengirim ? 'Menyimpan…' : 'Kirim jawaban'}</button>
                </div>
                {pesan && <p className={salah ? 'trivia-pesan salah' : 'trivia-pesan'} role="status">{pesan}</p>}
              </form>
            )}
          </section>

          {sebelumnya.length > 0 && (
            <section className="trivia-lama" aria-label="Renungan sebelumnya">
              <h2>Renungan sebelumnya</h2>
              <div className="trivia-daftar">
                {sebelumnya.map((k) => (
                  <details className="panel trivia-lama-item" key={k.id}>
                    <summary>
                      <span>{k.judul}</span>
                      {k.sudah_dijawab ? <span className="badge green">Dijawab</span> : <span className="badge">Belum dijawab</span>}
                    </summary>
                    <div className="trivia-lama-isi">
                      {k.ayat_rujukan && <p className="trivia-ayat"><span className="trivia-ayat-rujukan">{k.ayat_rujukan} (TB 1974)</span>{k.ayat_teks && <span className="trivia-ayat-teks">{k.ayat_teks}</span>}</p>}
                      {k.isi && <p className="trivia-isi">{k.isi}</p>}
                      {k.renungkan && <p className="trivia-renungkan"><strong>Renungkan:</strong> {k.renungkan}</p>}
                    </div>
                  </details>
                ))}
              </div>
            </section>
          )}
        </>
      )}
      </div>
      {keadaan!=='memuat'&&keadaan!=='tidak-berlaku'&&<section className="kelas" id="kelas">
        <h2>Kelas saya</h2>
        {gagalKelas?<div role="alert" className="panel trivia-kartu">
          <p>Materi belum bisa dimuat.</p><button className="secondary" onClick={()=>window.location.reload()}>Coba lagi</button>
        </div>:kelas&&db&&(kelas.materi.length===0?
          <p className="panel trivia-panel">Belum ada materi. Bab akan muncul setelah dikirim ke komunitas Anda.</p>:
          kelas.materi.map(m=><article key={m.id} className="panel trivia-kartu">
            <div className="trivia-jenis">Bab {m.bab}</div>
            <h3>{m.judul}</h3>
            <p className="trivia-isi">{m.isi}</p>
            {m.tautan_berkas&&/^https:\/\/(drive|docs)\.google\.com\//.test(m.tautan_berkas)&&
              <a href={m.tautan_berkas} target="_blank" rel="noreferrer">Buka berkas materi</a>}
            {m.soal.length>0&&<h4>{kelas.label}</h4>}
            {m.soal.map(q=><Jawaban key={q.id} soal={q} db={db} token={token} cabut={()=>setKeadaan('tidak-berlaku')}/>)}
          </article>))}
      </section>}
      <footer>Yayasan Suluh Prana Indonesia</footer>
    </main>
  );
}
