import assert from 'node:assert/strict';
// Pemeriksaan HTTP ke web & Supabase (CHECK_ORIGIN). Uji RLS lokal ada di sql/uji/*.mjs.
const origin=process.env.CHECK_ORIGIN||'http://localhost:5174';
const read=path=>fetch(origin+path,{signal:AbortSignal.timeout(15000)});
const page=await read('/');assert.equal(page.status,200);
assert.match(page.headers.get('content-security-policy')||'',/frame-ancestors 'none'/);
const cfg=await (await read('/api/auth-config')).json();
assert.equal(cfg.enabled,true);assert.equal(cfg.ready,true);
assert.ok(cfg.url==='https://qpqpvktvezdqzdcpueve.supabase.co','Proyek Supabase tidak sesuai');
assert.ok(cfg.key.startsWith('sb_publishable_'));
console.log('PASS page, security headers, new Supabase project');
for(const path of ['/api/reports','/api/growth','/api/auth/me','/api/jobs/11111111-1111-4111-8111-111111111111','/api/media/test','/api/programs','/api/komunitas','/api/materi','/api/perancang','/api/jadwal']){
 assert.equal((await read(path)).status,401,path);console.log('PASS anonymous denied',path);
}
assert.equal((await fetch(origin+'/api/reports',{headers:{Authorization:'Bearer invalid-token'}})).status,401);
assert.equal((await fetch(origin+'/api/reports',{method:'POST',headers:{Origin:'https://outside.example.invalid',Authorization:'Bearer invalid-token','Content-Type':'application/json'},body:'{}'})).status,403);
assert.equal((await fetch(origin+'/api/bridge/heartbeat',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,401);
for(const t of ['yspi_reports','yspi_members','yspi_media','yspi_growth_plans','yspi_growth_events','yspi_jobs','yspi_programs','materi','tugas','jawaban_tugas','batas_jawaban_tugas']){
 const r=await fetch(cfg.url+'/rest/v1/'+t+'?select=*&limit=0',{headers:{apikey:cfg.key},signal:AbortSignal.timeout(15000)});
 assert.ok([401,403].includes(r.status),t);console.log('PASS anonymous Supabase denied',t);
}
// Tabel baru migrasi 010: anonim harus ditolak. 404 = migrasi 010 belum dijalankan (bukan gagal).
for(const t of ['orang','alias_wa','komunitas','keanggotaan','tautan_pribadi']){
 const r=await fetch(cfg.url+'/rest/v1/'+t+'?select=*&limit=0',{headers:{apikey:cfg.key},signal:AbortSignal.timeout(15000)});
 if(r.status===404){console.log('BELUM ADA — migrasi 010 belum dijalankan:',t);continue;}
 assert.ok([401,403].includes(r.status),t);console.log('PASS anonymous Supabase denied',t);
}
// Tabel baru migrasi 011 (trivia): anonim harus ditolak. 404 = migrasi 011 belum dijalankan.
for(const t of ['trivia_kartu','jadwal_kirim']){
 const r=await fetch(cfg.url+'/rest/v1/'+t+'?select=*&limit=0',{headers:{apikey:cfg.key},signal:AbortSignal.timeout(15000)});
 if(r.status===404){console.log('BELUM ADA — migrasi 011 belum dijalankan:',t);continue;}
 assert.ok([401,403].includes(r.status),t);console.log('PASS anonymous Supabase denied',t);
}
{
 const r=await fetch(cfg.url+'/rest/v1/rpc/materi_tautan_lihat',{method:'POST',headers:{apikey:cfg.key,'Content-Type':'application/json'},body:JSON.stringify({p_token:crypto.randomUUID()+crypto.randomUUID()}),signal:AbortSignal.timeout(15000)});
 assert.equal(r.status,200);
 const d=await r.json();
 assert.ok(d.status==='tidak berlaku' && Array.isArray(d.materi) && !d.materi.length);
 console.log('PASS anonymous materi_tautan_lihat token acak -> "tidak berlaku"');
}
// Fungsi tautan pribadi: token acak harus mengembalikan "tidak berlaku" (tanpa membocorkan apa pun).
{
 const token=crypto.randomUUID()+crypto.randomUUID();
 const r=await fetch(cfg.url+'/rest/v1/rpc/trivia_tautan_lihat',{method:'POST',headers:{apikey:cfg.key,'Content-Type':'application/json'},body:JSON.stringify({p_token:token}),signal:AbortSignal.timeout(15000)});
 if(r.status===404||r.status===428){console.log('BELUM ADA — fungsi trivia_tautan_lihat belum ada (migrasi 011 belum dijalankan)');}
 else{
  assert.equal(r.status,200,'trivia_tautan_lihat harus bisa dipanggil anon');
  const d=await r.json();
  assert.equal(d.status,'tidak berlaku');
  console.log('PASS anonymous trivia_tautan_lihat token acak -> "tidak berlaku"');
 }
}
console.log('PASS invalid-token, cross-origin and old-bridge protection. No accounts or data changed.');

// Kasus paling berbahaya: pengguna yang SUDAH login tetapi BUKAN member. Karena klien memakai
// publishable key + JWT pengguna, orang seperti ini bisa memukul Supabase REST/Storage LANGSUNG,
// melewati gerbang yspi_members di API Next.js. RLS harus tetap menolaknya (bukan sekadar cek
// "authenticated"). Beri JWT akun non-member lewat env CHECK_NONMEMBER_JWT untuk menguji.
// Buat akunnya sendiri (jangan di sini) — skrip ini tidak pernah membuat/mengubah akun.
const jwt=process.env.CHECK_NONMEMBER_JWT;
if(!jwt){
 console.log('SKIP non-member test (set CHECK_NONMEMBER_JWT ke JWT akun login yang BUKAN pengurus untuk mengujinya)');
}else{
 const h={apikey:cfg.key,Authorization:'Bearer '+jwt};
 // Minta jumlah saja agar isi baris tetap tidak terbaca bila kebijakan salah.
 const cekJumlah=t=>fetch(cfg.url+'/rest/v1/'+t+'?select=*&limit=1',{
  method:'HEAD',headers:{...h,Prefer:'count=exact'},signal:AbortSignal.timeout(15000)
 });
 const amanJumlah=r=>[401,403].includes(r.status)||(r.ok&&/\/0$/.test(r.headers.get('content-range')||''));
 for(const t of ['yspi_reports','yspi_members','yspi_media','yspi_growth_plans','yspi_growth_events','yspi_jobs','yspi_programs','materi','tugas','jawaban_tugas','batas_jawaban_tugas']){
  const r=await cekJumlah(t);
  // Aman: ditolak (401/403) ATAU 200 dengan nol baris (RLS menyaring). Bocor: 200 dengan baris.
  const aman=amanJumlah(r);
  assert.ok(aman,`BOCOR: non-member bisa membaca ${t} (status ${r.status}). RLS harus membatasi ke member aktif, bukan sekadar authenticated.`);
  console.log('PASS non-member denied',t);
 }
 // Tabel baru migrasi 010: non-member juga harus ditolak; 404 = migrasi 010 belum dijalankan.
 for(const t of ['orang','alias_wa','komunitas','keanggotaan','tautan_pribadi']){
  const r=await cekJumlah(t);
  if(r.status===404){console.log('BELUM ADA — migrasi 010 belum dijalankan:',t);continue;}
  const aman=amanJumlah(r);
  assert.ok(aman,`BOCOR: non-member bisa membaca ${t} (status ${r.status}). RLS harus membatasi ke member aktif.`);
  console.log('PASS non-member denied',t);
 }
 // Tabel migrasi 011 (trivia): non-member juga harus ditolak; 404 = migrasi 011 belum dijalankan.
 for(const t of ['trivia_kartu','jadwal_kirim']){
  const r=await cekJumlah(t);
  if(r.status===404){console.log('BELUM ADA — migrasi 011 belum dijalankan:',t);continue;}
  const aman=amanJumlah(r);
  assert.ok(aman,`BOCOR: non-member bisa membaca ${t} (status ${r.status}). RLS harus membatasi ke member aktif.`);
  console.log('PASS non-member denied',t);
 }
 // Storage: daftar & unduh objek bucket media harus ditolak untuk non-member.
 const s=await fetch(cfg.url+'/storage/v1/object/list/yspi-media',{method:'POST',headers:{...h,'Content-Type':'application/json'},body:JSON.stringify({prefix:'',limit:1}),signal:AbortSignal.timeout(15000)});
 let amanS=[401,403].includes(s.status);
 if(s.status===200){const b=await s.json().catch(()=>null);amanS=Array.isArray(b)&&b.length===0;}
 assert.ok(amanS,`BOCOR: non-member bisa melihat objek Storage yspi-media (status ${s.status}).`);
 console.log('PASS non-member denied storage yspi-media');
 console.log('PASS non-member cannot reach Supabase data directly. No accounts or data changed.');
}
