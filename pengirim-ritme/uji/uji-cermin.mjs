import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cermin, indeks, parseCSV, tiruan } from '../cermin-materi.mjs';

const csv=readFileSync(new URL('./materi.csv',import.meta.url),'utf8');
const bank=new Map(['HILANG','UJI-03'].map(kode=>[kode,{kode,status:'terbit'}]));
const opsi={setelan:{url:'tiruan'},ambil:()=>csv,db:tiruan(bank)};
assert.deepEqual(await cermin({setelan:null,ambil:assert.fail}),{aktif:false});
assert.deepEqual(await cermin({setelan:{url:''},ambil:assert.fail}),{aktif:false});
console.log('PASS tanpa setelan atau URL tidak ada I/O');
const sebelum=structuredClone(bank);
const k=await cermin({...opsi,kering:true});
assert.deepEqual(k,{aktif:true,sah:3,rusak:[4],hilang:['HILANG'],ditulis:0});
assert.deepEqual(bank,sebelum);
console.log('PASS kering, baris Sheet 4 rusak, tidak menulis');
await cermin(opsi);
assert.equal(bank.get('HILANG').status,'draf');
assert.equal(bank.get('UJI-03').status,'terbit');
assert.deepEqual(bank.get('UJI-01').soal.map(q=>q.urutan),[1,3]);
assert.equal(bank.get('UJI-01').isi,'Contoh tiruan.\nBagian kedua.');
assert.equal(bank.get('UJI-04').soal.length,0);
await cermin({...opsi,ambil:()=>csv.replace('Mendengar','Menyimak')});
assert.equal(bank.size,5);
assert.equal(bank.get('UJI-01').judul,'Menyimak');
console.log('PASS upsert kode, slot 1/3, tanpa soal, hilang draf, rusak tetap utuh');
assert.deepEqual(parseCSV('\uFEFF"a,b","x""y"')[0],['a,b','x"y']);
assert.equal(indeks(csv.replace('judul','Judul Bab'),{judul:'Judul Bab'}).baris.length,3);
assert.throws(()=>indeks('html'));
assert.throws(()=>indeks(csv+'"'));
assert.deepEqual(indeks(csv.replace('UJI-02','UJI-01')).rusak,[2,3,4]);
const kosong=await cermin({...opsi,ambil:()=>csv.split('\n')[0],db:{simpan:assert.fail,terbit:assert.fail}});
assert.equal(kosong.ditulis,0);
for(const teks of ['Trivia','Renungkan','Tugas','PR','https://uji.invalid/t/abc','x'.repeat(201),'']){
  assert.ok(indeks(csv.replace('Mendengar',teks)).rusak.includes(2));
}
console.log('PASS CSV, pemetaan, duplikat, indeks kosong, teks grup dan panjang');
