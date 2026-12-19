// Cermin satu arah. Tidak punya jalur ke Konsol atau pengirim WhatsApp.
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bacaKonfigurasiLokal, teksGrupAman } from './kirim.mjs';

const lokal = new URL('./cermin-materi.json',import.meta.url);
const contoh = new URL('./cermin-materi.contoh.json',import.meta.url);
const baca = url => JSON.parse(readFileSync(url,'utf8').replace(/^\uFEFF/,''));
const standar = baca(contoh).kolom;

// Satu record = satu baris Sheet, juga bila sel mengandung baris baru.
export function parseCSV(teks) {
  const rows = [];
  let row = [], isi = '', kutip = false, tutup = false;
  const csv = teks.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  for (let i=0; i<=csv.length; i++) {
    const c = csv[i] ?? '\n';
    if (kutip) {
      if (c !== '"') isi += c;
      else if (csv[i+1] === '"') { isi += '"'; i++; }
      else { kutip = false; tutup = true; }
    } else if (c === ',' || c === '\n') {
      row.push(isi.trim()); isi = ''; tutup = false;
      if (c === '\n') { rows.push(row); row = []; }
    } else if (tutup || (c === '"' && isi)) throw Error('CSV');
    else if (c === '"') kutip = true;
    else isi += c;
  }
  if (kutip) throw Error('CSV');
  return rows;
}

function valid(r) {
  const panjang = (s,min,max) => [...s].length >= min && [...s].length <= max;
  return /^[a-z0-9_-]{1,60}$/i.test(r.kode) && ['guru-pak','ht-pouk','bimbel-paud'].includes(r.kelompok)
    && /^[1-9]\d{0,3}$/.test(r.bab) && panjang(r.judul,1,200) && panjang(r.ringkas,0,800)
    && panjang(r.isi,0,30000) && ['terbit','draf'].includes(r.status)
    && (!r.tautan_berkas || (r.tautan_berkas.length<=2048 && /^https:\/\/(drive|docs)\.google\.com\/\S+$/.test(r.tautan_berkas)))
    && r.soal.every(q => panjang(q.pertanyaan,1,2000))
    && teksGrupAman(r.judul + '\n' + r.ringkas)
    && !/\b(tugas|pr)\b/iu.test([r.isi,...r.soal.map(q=>q.pertanyaan)].join('\n'))
    && !/\/t\//i.test(r.isi) && !JSON.stringify(r).includes('\\u0000');
}

export function indeks(csv,kolom={}) {
  const [header,...rows] = parseCSV(csv);
  const nama = {...standar,...kolom};
  const keys = Object.keys(standar);
  const posisi = keys.map(k=>header.indexOf(nama[k]));
  if (new Set(posisi).size !== keys.length || keys.some((k,i)=>posisi[i]<0 || header.lastIndexOf(nama[k])!==posisi[i])) throw Error('Kolom');
  const ada = new Set(), ganda = new Set(), validRows = [], rusak = [];
  rows.forEach((row,i)=>{
    if (!row.some(Boolean)) return;
    const r = Object.fromEntries(keys.map((k,j)=>[k,row[posisi[j]] || '']));
    if (ada.has(r.kode)) ganda.add(r.kode);
    if (r.kode) ada.add(r.kode);
    r.sumber_baris = i+2;
    r.status ||= 'draf';
    r.soal = [];
    for(let urutan=1;urutan<=5;urutan++){
      const k='pertanyaan_'+urutan;
      if (r[k]) r.soal.push({urutan,pertanyaan:r[k]});
      delete r[k];
    }
    if (row.length!==header.length || !valid(r)) { rusak.push(i+2); return; }
    validRows.push({...r,bab:Number(r.bab),tautan_berkas:r.tautan_berkas||null});
  });
  const baris=validRows.filter(r=>{
    if (!ganda.has(r.kode)) return true;
    rusak.push(r.sumber_baris);
    return false;
  });
  return {baris,ada:[...ada],rusak:rusak.sort((a,b)=>a-b)};
}

export async function cermin({setelan,ambil,db,kering=false}) {
  if (!setelan?.url) return {aktif:false};
  const {baris,ada,rusak}=indeks(await ambil(setelan.url),setelan.kolom);
  if (!baris.length) return {aktif:true,sah:0,rusak,hilang:[],ditulis:0};
  const kode=new Set(ada);
  const hilang=(await db.terbit()).filter(k=>!kode.has(k));
  if (!kering) await db.simpan(baris,ada);
  return {aktif:true,sah:baris.length,rusak,hilang,ditulis:kering?0:baris.length};
}

export function tiruan(bank=new Map()) {
  return {
    async terbit(){ return [...bank.values()].filter(m=>m.status==='terbit').map(m=>m.kode); },
    async simpan(baris,ada){
      for(const m of baris) bank.set(m.kode,m);
      for(const m of bank.values()) if(!ada.includes(m.kode))m.status='draf';
    }
  };
}

function supabase({url,kunci}) {
  const headers={apikey:kunci,...(kunci.startsWith('eyJ')?{Authorization:'Bearer '+kunci}:{}),'Content-Type':'application/json'};
  async function rest(path,init={}) {
    const r=await fetch(url+'/rest/v1/'+path,{headers,redirect:'error',signal:AbortSignal.timeout(45000),...init});
    if(!r.ok)throw Error('REST '+r.status);
    return r.json();
  }
  return {
    async terbit(){
      const kode=[];
      for(;;){
        const rows=await rest('materi?select=kode&status=eq.terbit&order=kode&limit=500&offset='+kode.length);
        kode.push(...rows.map(r=>r.kode));
        if(rows.length<500)return kode;
      }
    },
    async simpan(p_baris,p_ada){
      await rest('rpc/materi_cermin',{method:'POST',body:JSON.stringify({p_baris,p_ada})});
    }
  };
}

async function ambilCSV(link) {
  const u=new URL(link);
  if(u.origin!=='https://docs.google.com' || !u.pathname.startsWith('/spreadsheets/') ||
     u.searchParams.get('output')!=='csv' || u.username || u.password)throw Error('URL');
  const r=await fetch(u,{signal:AbortSignal.timeout(30000)});
  if(!r.ok || /text\/html/i.test(r.headers.get('content-type')))throw Error('CSV');
  return r.text();
}

async function main(){
  const nyata=process.argv.includes('--nyata'), kering=process.argv.includes('--kering');
  const setelan=nyata ? (existsSync(lokal)?baca(lokal):null) : {...baca(contoh),url:'tiruan'};
  if(!setelan?.url) { console.log('aktif=0 ditulis=0'); return; }
  const hasil=await cermin({setelan,kering,db:nyata?supabase(await bacaKonfigurasiLokal()):tiruan(),
    ambil:nyata?ambilCSV:()=>readFileSync(new URL('./uji/materi.csv',import.meta.url),'utf8')});
  console.log('nyata=%d kering=%d sah=%d rusak=%d hilang=%d ditulis=%d',+nyata,+kering,hasil.sah,hasil.rusak.length,hasil.hilang.length,hasil.ditulis);
  for(const n of hasil.rusak)console.log('baris=%d',n);
  for(const kode of hasil.hilang)console.log('draf=%s',kode);
  if(!hasil.sah)process.exitCode=1;
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  // Hanya kode galat pendek buatan skrip ini (tanpa isi sheet atau kunci).
  main().catch(e=>{
    const sebab=/^(URL|CSV|Kolom|REST \d{3})$/.test(e?.message)?e.message:(e?.name||'galat');
    console.error('gagal=1 sebab=%s',sebab);process.exitCode=1;
  });
}
